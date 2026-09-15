import {authorizationSnapshot,type PreparedUserUpdate} from "./user-update-types";
import {LOGIN_WINDOW_MS,LOGIN_SOURCE_LIMIT,LOGIN_PAIR_LIMIT,type LoginBudget} from "./login-throttle";
import {DatabaseSync} from "node:sqlite";
import {createHash,randomBytes,randomUUID,scryptSync,timingSafeEqual} from "node:crypto";
import {copyFileSync,existsSync,mkdirSync} from "node:fs";
import os from "node:os";
import path from "node:path";

export type StoredUser={id:string;userCode:string;displayName:string;role:string;active:boolean;createdAt:string};
export type SharedDocument={scope:string;revision:number;state:unknown;updatedAt:string;updatedBy:string};

type UserRow={id:string;user_code:string|null;display_name:string;role:string;pin_salt:string;pin_hash:string;active:number;created_at:string};
type SessionRow={user_id:string;expires_at:string};
type DocumentRow={scope:string;revision:number;state_json:string;updated_at:string;updated_by:string};

const globalDb=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync};

function migrateLegacyDatabase(target:string){
  const legacy=path.join(process.cwd(),"data","houseos.sqlite");
  if(existsSync(target)||!existsSync(legacy))return;
  for(const suffix of ["","-wal","-shm"]){const source=`${legacy}${suffix}`;if(existsSync(source))copyFileSync(source,`${target}${suffix}`);}
}
function databasePath(){const configured=process.env.HOUSEOS_DB_PATH?.trim();if(configured)return configured;const dir=path.join(os.homedir(),".houseos");mkdirSync(dir,{recursive:true});const target=path.join(dir,"houseos.sqlite");migrateLegacyDatabase(target);return target;}
function ensureUserCodes(db:DatabaseSync){
  const columns=db.prepare("PRAGMA table_info(users)").all() as unknown as Array<{name:string}>;
  if(!columns.some(column=>column.name==="user_code"))db.exec("ALTER TABLE users ADD COLUMN user_code TEXT;");
  const rows=db.prepare("SELECT id,user_code FROM users ORDER BY created_at ASC,id ASC").all() as unknown as Array<{id:string;user_code:string|null}>;
  const used=new Set(rows.map(row=>row.user_code).filter((value):value is string=>Boolean(value)));
  let next=1;
  for(const row of rows){if(row.user_code)continue;while(next<=99&&used.has(String(next).padStart(2,"0")))next++;if(next>99)throw new Error("House OS supports user codes 01–99. No codes remain.");const code=String(next).padStart(2,"0");db.prepare("UPDATE users SET user_code=? WHERE id=?").run(code,row.id);used.add(code);next++;}
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_user_code_uq ON users(user_code) WHERE user_code IS NOT NULL;");
}
function openDatabase(){
  if(globalDb.__houseOsDb)return globalDb.__houseOsDb;
  const db=new DatabaseSync(databasePath());db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
  db.exec(`CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,user_code TEXT,display_name TEXT NOT NULL COLLATE NOCASE UNIQUE,role TEXT NOT NULL,pin_salt TEXT NOT NULL,pin_hash TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL);CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,token_hash TEXT NOT NULL UNIQUE,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires_at TEXT NOT NULL,created_at TEXT NOT NULL);CREATE TABLE IF NOT EXISTS shared_documents(scope TEXT PRIMARY KEY,revision INTEGER NOT NULL,state_json TEXT NOT NULL,updated_at TEXT NOT NULL,updated_by TEXT NOT NULL);CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);`);
  db.exec(`CREATE TRIGGER IF NOT EXISTS credential_sessions_invalidated AFTER UPDATE OF pin_hash,pin_salt,active,role ON users WHEN OLD.pin_hash IS NOT NEW.pin_hash OR OLD.pin_salt IS NOT NEW.pin_salt OR OLD.active IS NOT NEW.active OR OLD.role IS NOT NEW.role BEGIN DELETE FROM sessions WHERE user_id=NEW.id; END;`);
  ensureUserCodes(db);globalDb.__houseOsDb=db;return db;
}

const sha256=(value:string)=>createHash("sha256").update(value).digest("hex");
/** Atomic across local processes. Denials neither extend cooldown nor lock accounts globally. */
export function consumeLoginAttempt(sourceKey:string,pairKey:string):LoginBudget {
 const db=openDatabase(),stamp=Date.now();
 db.exec("CREATE TABLE IF NOT EXISTS login_attempt_buckets(bucket_key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires_at INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS login_attempt_expiry_idx ON login_attempt_buckets(expires_at);");
 db.exec("BEGIN IMMEDIATE");
 try {
  db.prepare("DELETE FROM login_attempt_buckets WHERE bucket_key IN (SELECT bucket_key FROM login_attempt_buckets WHERE expires_at<=? LIMIT 100)").run(stamp);
  const buckets=[[sourceKey,LOGIN_SOURCE_LIMIT],[pairKey,LOGIN_PAIR_LIMIT]] as const;
  const rows=buckets.map(([key,limit])=>{const row=db.prepare("SELECT attempts,expires_at FROM login_attempt_buckets WHERE bucket_key=?").get(key) as {attempts:number;expires_at:number}|undefined;return {key,limit,attempts:row&&row.expires_at>stamp?row.attempts:0,expiry:row&&row.expires_at>stamp?row.expires_at:stamp+LOGIN_WINDOW_MS};});
  const denied=rows.filter(row=>row.attempts>=row.limit);
  if(denied.length){db.exec("COMMIT");return {allowed:false,retryAfterSeconds:Math.max(...denied.map(row=>Math.ceil((row.expiry-stamp)/1000)))};}
  for(const row of rows)db.prepare("INSERT INTO login_attempt_buckets(bucket_key,attempts,expires_at) VALUES(?,?,?) ON CONFLICT(bucket_key) DO UPDATE SET attempts=excluded.attempts,expires_at=excluded.expires_at").run(row.key,row.attempts+1,row.expiry);
  db.exec("COMMIT");return {allowed:true,retryAfterSeconds:0};
 }catch(error){db.exec("ROLLBACK");throw error;}
}
const pinHash=(pin:string,salt:string)=>scryptSync(pin,salt,32).toString("hex");
const publicUser=(row:UserRow):StoredUser=>({id:row.id,userCode:row.user_code||"",displayName:row.display_name,role:row.role,active:Boolean(row.active),createdAt:row.created_at});
const validUserCode=(value:string)=>/^\d{2}$/.test(value)&&value!=="00";
export function nextUserCode(){const rows=openDatabase().prepare("SELECT user_code FROM users WHERE user_code IS NOT NULL").all() as unknown as Array<{user_code:string}>;const used=new Set(rows.map(row=>row.user_code));for(let i=1;i<=99;i++){const code=String(i).padStart(2,"0");if(!used.has(code))return code;}throw new Error("No House OS user codes remain.");}
export function countUsers(){const row=openDatabase().prepare("SELECT COUNT(*) AS count FROM users WHERE active=1").get() as {count:number};return Number(row.count||0);}
export function listUsers(){const rows=openDatabase().prepare("SELECT * FROM users WHERE active=1 ORDER BY display_name").all() as unknown as UserRow[];return rows.map(publicUser);}
export function listAllUsers(){const rows=openDatabase().prepare("SELECT * FROM users ORDER BY active DESC,display_name").all() as unknown as UserRow[];return rows.map(publicUser);}
export function createUser(displayName:string,role:string,pin:string,userCode?:string,active=true){
  if(!/^\d{4}$/.test(pin))throw new Error("PIN must contain exactly four digits.");const clean=displayName.trim();if(clean.length<2)throw new Error("Display name is required.");const code=(userCode||nextUserCode()).trim();if(!validUserCode(code))throw new Error("User code must be 01–99. Code 00 is reserved.");
  const id=randomUUID(),salt=randomBytes(16).toString("hex"),createdAt=new Date().toISOString();
  try{openDatabase().prepare("INSERT INTO users(id,user_code,display_name,role,pin_salt,pin_hash,active,created_at) VALUES(?,?,?,?,?,?,?,?)").run(id,code,clean,role,salt,pinHash(pin,salt),active?1:0,createdAt);}catch(error){const message=error instanceof Error?error.message:"";if(message.includes("user_code"))throw new Error(`User code ${code} is already assigned.`);if(message.includes("display_name"))throw new Error("A user with that name already exists.");throw error;}
  return{id,userCode:code,displayName:clean,role,active,createdAt} satisfies StoredUser;
}
export function authenticateUser(userCode:string,pin:string){const code=userCode.trim();const row=openDatabase().prepare("SELECT * FROM users WHERE user_code=? AND active=1").get(code) as UserRow|undefined;if(!row||!validUserCode(code)||!/^\d{4}$/.test(pin))return null;const expected=Buffer.from(row.pin_hash,"hex"),actual=Buffer.from(pinHash(pin,row.pin_salt),"hex");if(expected.length!==actual.length||!timingSafeEqual(expected,actual))return null;return publicUser(row);}
export function updateUserProfile(userId:string,input:{displayName?:string;role?:string;active?:boolean}){const db=openDatabase();const row=db.prepare("SELECT * FROM users WHERE id=?").get(userId) as UserRow|undefined;if(!row)throw new Error("User not found.");const name=input.displayName?.trim()||row.display_name;if(name.length<2)throw new Error("Display name is required.");const role=input.role?.trim()||row.role;const active=input.active===undefined?Boolean(row.active):input.active;db.prepare("UPDATE users SET display_name=?,role=?,active=? WHERE id=?").run(name,role,active?1:0,userId);return publicUser(db.prepare("SELECT * FROM users WHERE id=?").get(userId) as UserRow);}
export function resetUserPin(userId:string,pin:string){if(!/^\d{4}$/.test(pin))throw new Error("PIN must contain exactly four digits.");const salt=randomBytes(16).toString("hex");const result=openDatabase().prepare("UPDATE users SET pin_salt=?,pin_hash=? WHERE id=?").run(salt,pinHash(pin,salt),userId);if(!result.changes)throw new Error("User not found.");}
export function createSession(userId:string){const db=openDatabase();db.prepare("DELETE FROM sessions WHERE expires_at<=?").run(new Date().toISOString());const token=randomBytes(32).toString("base64url"),id=randomUUID(),createdAt=new Date(),expiresAt=new Date(createdAt.getTime()+7*24*60*60*1000);db.prepare("INSERT INTO sessions(id,token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?,?)").run(id,sha256(token),userId,expiresAt.toISOString(),createdAt.toISOString());return{token,expiresAt};}
export function destroySession(token:string|undefined){if(!token)return;openDatabase().prepare("DELETE FROM sessions WHERE token_hash=?").run(sha256(token));}
export function sessionUser(token:string|undefined){if(!token)return null;const db=openDatabase(),now=new Date().toISOString();const session=db.prepare("SELECT user_id,expires_at FROM sessions WHERE token_hash=?").get(sha256(token)) as SessionRow|undefined;if(!session)return null;if(session.expires_at<=now){db.prepare("DELETE FROM sessions WHERE token_hash=?").run(sha256(token));return null;}const row=db.prepare("SELECT * FROM users WHERE id=? AND active=1").get(session.user_id) as UserRow|undefined;return row?publicUser(row):null;}
export function getSharedDocument(scope:string):SharedDocument|null{const row=openDatabase().prepare("SELECT * FROM shared_documents WHERE scope=?").get(scope) as DocumentRow|undefined;if(!row)return null;return{scope:row.scope,revision:Number(row.revision),state:JSON.parse(row.state_json),updatedAt:row.updated_at,updatedBy:row.updated_by};}
export function saveSharedDocument(scope:string,state:unknown,expectedRevision:number,updatedBy:string){const db=openDatabase();db.exec("BEGIN IMMEDIATE");try{const existing=db.prepare("SELECT revision FROM shared_documents WHERE scope=?").get(scope) as {revision:number}|undefined;const currentRevision=existing?Number(existing.revision):0;if(currentRevision!==expectedRevision){db.exec("ROLLBACK");return{ok:false as const,current:getSharedDocument(scope)};}const nextRevision=currentRevision+1,updatedAt=new Date().toISOString(),json=JSON.stringify(state);if(existing)db.prepare("UPDATE shared_documents SET revision=?,state_json=?,updated_at=?,updated_by=? WHERE scope=?").run(nextRevision,json,updatedAt,updatedBy,scope);else db.prepare("INSERT INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,?,?,?,?)").run(scope,nextRevision,json,updatedAt,updatedBy);db.exec("COMMIT");return{ok:true as const,document:{scope,revision:nextRevision,state,updatedAt,updatedBy} satisfies SharedDocument};}catch(error){try{db.exec("ROLLBACK")}catch{}throw error;}}

/** One local transaction prevents a reset from interleaving PIN verification and session creation. */
export function authenticateSession(userCode:string,pin:string){const db=openDatabase();db.exec("BEGIN IMMEDIATE");try{const user=authenticateUser(userCode,pin);const result=user?{user,session:createSession(user.id)}:null;db.exec("COMMIT");return result;}catch(error){db.exec("ROLLBACK");throw error;}}

export function commitUserUpdate(command:PreparedUserUpdate){const db=openDatabase();db.exec("BEGIN IMMEDIATE");try{
 const access=getSharedDocument("access"),tools=getSharedDocument("tools");
 if(JSON.stringify(authorizationSnapshot(listAllUsers()))!==JSON.stringify(command.expectedUsers)||(access?.revision||0)!==command.accessRevision||(tools?.revision||0)!==command.toolsRevision)throw new Error("Accounts or permissions changed. Refresh before retrying.");
 if(!listAllUsers().some(row=>row.id===command.actorId&&row.active))throw new Error("Acting account unavailable.");
 updateUserProfile(command.userId,command.profile);
 if(command.pinHash)db.prepare("UPDATE users SET pin_salt=?,pin_hash=? WHERE id=?").run(command.pinSalt!,command.pinHash,command.userId);
 const write=(scope:string,state:unknown,revision:number)=>{db.prepare("INSERT INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,?,?,?,?) ON CONFLICT(scope) DO UPDATE SET revision=excluded.revision,state_json=excluded.state_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by").run(scope,revision+1,JSON.stringify(state),command.audit.occurredAt,command.actorName);};
 if(command.assignment){const prior=(access?.state||{}) as {assignments?:Record<string,unknown>};write("access",{...prior,assignments:{...prior.assignments,[command.userId]:{...command.assignment,userId:command.userId,updatedAt:command.audit.occurredAt,updatedBy:command.actorName}}},command.accessRevision);}
 const ledger=getSharedDocument("audit-ledger"),entries=(ledger?.state as {entries?:unknown[]}|undefined)?.entries||[];write("audit-ledger",{entries:[command.audit,...entries].slice(0,2000)},ledger?.revision||0);
 const user=listAllUsers().find(row=>row.id===command.userId);if(!user)throw new Error("Target account unavailable.");db.exec("COMMIT");return user;
 }catch(error){db.exec("ROLLBACK");throw error;}}
