import {DatabaseSync} from "node:sqlite";
import {randomBytes,randomUUID,createHash,scryptSync,timingSafeEqual} from "node:crypto";
import path from "node:path";
import os from "node:os";
import {storageMode,listAllUsers,type StoredUser} from "@/server/house-store";
import type {UserAccessAssignment} from "@/server/access-assignments";

export type UserIdentity=Pick<StoredUser,"id"|"userCode"|"displayName"|"role"|"active">;
export const userIdentitySnapshot=(users:StoredUser[]):UserIdentity[]=>users.map(({id,userCode,displayName,role,active})=>({id,userCode,displayName,role,active})).sort((a,b)=>a.id.localeCompare(b.id));
export type UserCommand={mode:"CREATE"|"UPDATE"|"BOOTSTRAP";actorId:string|null;actorName:string;expectedUsers:UserIdentity[];expectedAccessRevision:number;expectedToolsRevision:number;user:StoredUser;assignment:UserAccessAssignment;pin?:string};
export class UserCommandConflict extends Error{readonly status=409;}
const hash=(value:string)=>createHash("sha256").update(value).digest("hex");
function password(pin:string){if(!/^\d{4}$/.test(pin))throw new Error("PIN must contain exactly four digits.");const salt=randomBytes(16).toString("hex");return{salt,digest:scryptSync(pin,salt,32).toString("hex")};}
async function rpc<T>(name:string,args:Record<string,unknown>):Promise<T>{
 // storageMode enforces configured hosted storage and preview boundaries first.
 if(storageMode()!=="supabase")throw new Error("Managed user commands require managed storage.");
 const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim().replace(/\/$/,""),key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();
 const response=await fetch(`${url}/rest/v1/rpc/${name}`,{method:"POST",cache:"no-store",headers:{apikey:key,...(key.startsWith("sb_secret_")?{}:{Authorization:`Bearer ${key}`}),"content-type":"application/json"},body:JSON.stringify(args)});
 if(!response.ok)throw new Error(`Account transaction unavailable (${response.status}). No success is assumed.`);
 return response.json() as Promise<T>;
}
function localDatabase(){const db=new DatabaseSync(process.env.HOUSEOS_DB_PATH?.trim()||path.join(os.homedir(),".houseos","houseos.sqlite"));db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");return db;}
function rollback(db:DatabaseSync){try{db.exec("ROLLBACK");}catch{}}
export async function commitUserCommand(command:UserCommand){
 const pin=command.pin===undefined?null:password(command.pin),at=new Date().toISOString();
 if(command.mode!=="UPDATE"&&!pin)throw new Error("New accounts require a PIN.");
 const {pin:omitted,...safe}=command;void omitted;
 if(storageMode()==="supabase"){
  const result=await rpc<{ok:boolean;error?:string}>("houseos_commit_user_command",{p_command:{...safe,pinSalt:pin?.salt||null,pinHash:pin?.digest||null,eventId:randomUUID(),at}});
  if(!result.ok)throw new UserCommandConflict(result.error||"Accounts or permissions changed. Refresh before retrying.");
  return command.user;
 }
 // Ensure schema initialization through the ordinary adapter before opening a
 // separate connection. All checks and writes below are synchronous in one txn.
 await listAllUsers();const db=localDatabase();db.exec("BEGIN IMMEDIATE");
 try{
  const rows=db.prepare("SELECT id,user_code AS userCode,display_name AS displayName,role,active FROM users ORDER BY id").all() as unknown as UserIdentity[];
  const current=rows.map(row=>({...row,active:Boolean(row.active)}));
  const access=db.prepare("SELECT * FROM shared_documents WHERE scope='access'").get() as {revision:number;state_json:string}|undefined;
  const toolsRevision=Number((db.prepare("SELECT revision FROM shared_documents WHERE scope='tools'").get() as {revision:number}|undefined)?.revision||0);
  if(toolsRevision!==command.expectedToolsRevision||JSON.stringify(current)!==JSON.stringify(command.expectedUsers)||Number(access?.revision||0)!==command.expectedAccessRevision)throw new UserCommandConflict("Accounts or permissions changed. Refresh before retrying.");
  if(command.mode==="BOOTSTRAP"?current.length>0:!current.some(row=>row.id===command.actorId&&row.active))throw new UserCommandConflict("Initial setup or acting account is no longer valid.");
  const user=command.user;
  if(command.mode==="UPDATE"){
   if(!current.some(row=>row.id===user.id))throw new UserCommandConflict("Target account disappeared.");
   db.prepare("UPDATE users SET display_name=?,role=?,active=? WHERE id=?").run(user.displayName,user.role,user.active?1:0,user.id);
   if(pin)db.prepare("UPDATE users SET pin_salt=?,pin_hash=? WHERE id=?").run(pin.salt,pin.digest,user.id);
   db.prepare("DELETE FROM sessions WHERE user_id=?").run(user.id);
  }else db.prepare("INSERT INTO users(id,user_code,display_name,role,pin_salt,pin_hash,active,created_at) VALUES(?,?,?,?,?,?,?,?)").run(user.id,user.userCode,user.displayName,user.role,pin!.salt,pin!.digest,user.active?1:0,user.createdAt);
  const before=access?JSON.parse(access.state_json):{},state={...before,assignments:{...(before.assignments||{}),[user.id]:command.assignment}},revision=command.expectedAccessRevision+1;
  db.prepare("INSERT INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES('access',?,?,?,?) ON CONFLICT(scope) DO UPDATE SET revision=excluded.revision,state_json=excluded.state_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by").run(revision,JSON.stringify(state),at,command.actorName);
  db.prepare("INSERT INTO houseos_operational_events(id,occurred_at,property_id,event_type,source,entity_type,entity_id,actor,payload_json) VALUES(?,?,'8335835769864192',?,'HOUSE_OS','USER',?,?,?)").run(randomUUID(),at,`USER_${command.mode}`,user.id,command.actorName,JSON.stringify({actorUserId:command.actorId,targetUserId:user.id,accessRevision:revision,sessionsRevoked:command.mode==="UPDATE",pinChanged:Boolean(pin)}));
  db.exec("COMMIT");return user;
 }catch(error){rollback(db);throw error;}finally{db.close();}
}

/** Authentication and session creation must agree on the same credential
 * version. A concurrent reset cannot resurrect a session using the old PIN. */
export async function authenticateSession(userCode:string,pin:string){
 if(!/^\d{2}$/.test(userCode)||userCode==="00"||!/^\d{4}$/.test(pin))return null;
 const token=randomBytes(32).toString("base64url"),expiresAt=new Date(Date.now()+7*24*60*60*1000),sessionId=randomUUID();
 if(storageMode()==="supabase"){
  const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim().replace(/\/$/,""),key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();
  const response=await fetch(`${url}/rest/v1/houseos_users?select=*&user_code=eq.${encodeURIComponent(userCode)}&active=eq.true&limit=1`,{cache:"no-store",headers:{apikey:key,...(key.startsWith("sb_secret_")?{}:{Authorization:`Bearer ${key}`})}});
  if(!response.ok)throw new Error("Authentication storage unavailable.");
  const [row]=await response.json() as Array<{id:string;user_code:string;display_name:string;role:string;active:boolean;created_at:string;pin_salt:string;pin_hash:string}>;
  if(!row)return null;const expected=Buffer.from(row.pin_hash,"hex"),actual=scryptSync(pin,row.pin_salt,32);if(expected.length!==actual.length||!timingSafeEqual(expected,actual))return null;
  const result=await rpc<{ok:boolean;user?:StoredUser}>("houseos_create_verified_session",{p_user_id:row.id,p_expected_pin_hash:row.pin_hash,p_session_id:sessionId,p_token_hash:hash(token),p_expires_at:expiresAt.toISOString()});
  return result.ok&&result.user?{user:result.user,session:{token,expiresAt}}:null;
 }
 await listAllUsers();const db=localDatabase();db.exec("BEGIN IMMEDIATE");
 try{
  const row=db.prepare("SELECT * FROM users WHERE user_code=? AND active=1").get(userCode) as {id:string;user_code:string;display_name:string;role:string;created_at:string;pin_salt:string;pin_hash:string}|undefined;
  if(!row){db.exec("ROLLBACK");return null;}
  const expected=Buffer.from(row.pin_hash,"hex"),actual=scryptSync(pin,row.pin_salt,32);if(expected.length!==actual.length||!timingSafeEqual(expected,actual)){db.exec("ROLLBACK");return null;}
  db.prepare("INSERT INTO sessions(id,token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?,?)").run(sessionId,hash(token),row.id,expiresAt.toISOString(),new Date().toISOString());db.exec("COMMIT");
  return{user:{id:row.id,userCode:row.user_code,displayName:row.display_name,role:row.role,active:true,createdAt:row.created_at} satisfies StoredUser,session:{token,expiresAt}};
 }catch(error){rollback(db);throw error;}finally{db.close();}
}
