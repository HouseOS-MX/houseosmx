import {isDeepStrictEqual} from "node:util";
import type {RequirementWrite} from "@/server/operation-context";
import {requirementFromRow,requirementRow} from "@/server/binding-store";
import {prepareSharedCommit,type SharedWrite,type CommitEvent,type PreparedEvent} from "@/server/shared-commit";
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
  db.exec(`CREATE TABLE IF NOT EXISTS houseos_operational_events(id TEXT PRIMARY KEY,occurred_at TEXT NOT NULL,property_id TEXT NOT NULL,event_type TEXT NOT NULL,source TEXT NOT NULL,source_ref TEXT,entity_type TEXT NOT NULL,entity_id TEXT NOT NULL,requirement_id TEXT,person_id TEXT,actor TEXT NOT NULL,correlation_id TEXT,payload_json TEXT NOT NULL);`);
  ensureUserCodes(db);globalDb.__houseOsDb=db;return db;
}

const sha256=(value:string)=>createHash("sha256").update(value).digest("hex");
const pinHash=(pin:string,salt:string)=>scryptSync(pin,salt,32).toString("hex");
const publicUser=(row:UserRow):StoredUser=>({id:row.id,userCode:row.user_code||"",displayName:row.display_name,role:row.role,active:Boolean(row.active),createdAt:row.created_at});
const validUserCode=(value:string)=>/^\d{2}$/.test(value)&&value!=="00";
export function nextUserCode(){const rows=openDatabase().prepare("SELECT user_code FROM users WHERE user_code IS NOT NULL").all() as unknown as Array<{user_code:string}>;const used=new Set(rows.map(row=>row.user_code));for(let i=1;i<=99;i++){const code=String(i).padStart(2,"0");if(!used.has(code))return code;}throw new Error("No House OS user codes remain.");}
export function countUsers(){const row=openDatabase().prepare("SELECT COUNT(*) AS count FROM users WHERE active=1").get() as {count:number};return Number(row.count||0);}
export function listUsers(){const rows=openDatabase().prepare("SELECT * FROM users WHERE active=1 ORDER BY display_name").all() as unknown as UserRow[];return rows.map(publicUser);}
export function listAllUsers(){const rows=openDatabase().prepare("SELECT * FROM users ORDER BY active DESC,display_name").all() as unknown as UserRow[];return rows.map(publicUser);}
export function createUser(displayName:string,role:string,pin:string,userCode?:string){
  if(!/^\d{4}$/.test(pin))throw new Error("PIN must contain exactly four digits.");const clean=displayName.trim();if(clean.length<2)throw new Error("Display name is required.");const code=(userCode||nextUserCode()).trim();if(!validUserCode(code))throw new Error("User code must be 01–99. Code 00 is reserved.");
  const id=randomUUID(),salt=randomBytes(16).toString("hex"),createdAt=new Date().toISOString();
  try{openDatabase().prepare("INSERT INTO users(id,user_code,display_name,role,pin_salt,pin_hash,active,created_at) VALUES(?,?,?,?,?,?,1,?)").run(id,code,clean,role,salt,pinHash(pin,salt),createdAt);}catch(error){const message=error instanceof Error?error.message:"";if(message.includes("user_code"))throw new Error(`User code ${code} is already assigned.`);if(message.includes("display_name"))throw new Error("A user with that name already exists.");throw error;}
  return{id,userCode:code,displayName:clean,role,active:true,createdAt} satisfies StoredUser;
}
export function authenticateUser(userCode:string,pin:string){const code=userCode.trim();const row=openDatabase().prepare("SELECT * FROM users WHERE user_code=? AND active=1").get(code) as UserRow|undefined;if(!row||!validUserCode(code)||!/^\d{4}$/.test(pin))return null;const expected=Buffer.from(row.pin_hash,"hex"),actual=Buffer.from(pinHash(pin,row.pin_salt),"hex");if(expected.length!==actual.length||!timingSafeEqual(expected,actual))return null;return publicUser(row);}
export function updateUserProfile(userId:string,input:{displayName?:string;role?:string;active?:boolean}){const db=openDatabase();const row=db.prepare("SELECT * FROM users WHERE id=?").get(userId) as UserRow|undefined;if(!row)throw new Error("User not found.");const name=input.displayName?.trim()||row.display_name;if(name.length<2)throw new Error("Display name is required.");const role=input.role?.trim()||row.role;const active=input.active===undefined?Boolean(row.active):input.active;db.prepare("UPDATE users SET display_name=?,role=?,active=? WHERE id=?").run(name,role,active?1:0,userId);return publicUser(db.prepare("SELECT * FROM users WHERE id=?").get(userId) as UserRow);}
export function resetUserPin(userId:string,pin:string){if(!/^\d{4}$/.test(pin))throw new Error("PIN must contain exactly four digits.");const salt=randomBytes(16).toString("hex");const result=openDatabase().prepare("UPDATE users SET pin_salt=?,pin_hash=? WHERE id=?").run(salt,pinHash(pin,salt),userId);if(!result.changes)throw new Error("User not found.");}
export function createSession(userId:string){const db=openDatabase();db.prepare("DELETE FROM sessions WHERE expires_at<=?").run(new Date().toISOString());const token=randomBytes(32).toString("base64url"),id=randomUUID(),createdAt=new Date(),expiresAt=new Date(createdAt.getTime()+7*24*60*60*1000);db.prepare("INSERT INTO sessions(id,token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?,?)").run(id,sha256(token),userId,expiresAt.toISOString(),createdAt.toISOString());return{token,expiresAt};}
export function destroySession(token:string|undefined){if(!token)return;openDatabase().prepare("DELETE FROM sessions WHERE token_hash=?").run(sha256(token));}
export function sessionUser(token:string|undefined){if(!token)return null;const db=openDatabase(),now=new Date().toISOString();const session=db.prepare("SELECT user_id,expires_at FROM sessions WHERE token_hash=?").get(sha256(token)) as SessionRow|undefined;if(!session)return null;if(session.expires_at<=now){db.prepare("DELETE FROM sessions WHERE token_hash=?").run(sha256(token));return null;}const row=db.prepare("SELECT * FROM users WHERE id=? AND active=1").get(session.user_id) as UserRow|undefined;return row?publicUser(row):null;}
export function getSharedDocument(scope:string):SharedDocument|null{const row=openDatabase().prepare("SELECT * FROM shared_documents WHERE scope=?").get(scope) as DocumentRow|undefined;if(!row)return null;return{scope:row.scope,revision:Number(row.revision),state:JSON.parse(row.state_json),updatedAt:row.updated_at,updatedBy:row.updated_by};}
function insertCommitEvent(db:DatabaseSync,event:PreparedEvent){
 db.prepare("INSERT INTO houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,requirement_id,person_id,actor,correlation_id,payload_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run(event.id,event.occurredAt,event.propertyId,event.eventType,event.source,event.sourceRef||null,event.entityType,event.entityId,event.requirementId||null,event.personId||null,event.actor,event.correlationId||null,JSON.stringify(event.payload));
}

export function saveSharedDocuments(writes:readonly SharedWrite[],updatedBy:string,events:readonly CommitEvent[]=[],requirements:readonly RequirementWrite[]=[]){
 const prepared=prepareSharedCommit(writes,updatedBy,events),db=openDatabase(),stamp=new Date().toISOString();
 db.exec("BEGIN IMMEDIATE");
 try{
  // Validate every expected revision before any document or event is changed.
  for(const write of writes){
   const row=db.prepare("SELECT revision FROM shared_documents WHERE scope=?").get(write.scope) as {revision:number}|undefined;
   if(Number(row?.revision||0)!==write.expectedRevision){
    db.exec("ROLLBACK");return{ok:false as const,conflictScope:write.scope,current:getSharedDocument(write.scope)};
   }
  }
  for(const write of requirements){
   const row=db.prepare("SELECT * FROM houseos_requirements WHERE requirement_key=?").get(write.key) as Parameters<typeof requirementFromRow>[0]|undefined;
   const current=row?requirementFromRow(row):null;
   if(!isDeepStrictEqual(current,write.expected)){db.exec("ROLLBACK");return{ok:false as const,conflictScope:"requirement:"+write.key,current:null};}
  }
  for(const write of requirements){if(!write.state)continue;
   const row=requirementRow(write.state),columns=Object.keys(row) as (keyof typeof row)[];
   if(row.requirement_key!==write.key||(write.expected&&row.id!==write.expected.id))throw new Error("Requirement identity cannot change.");
   const jsonColumns=new Set(["related_requirement_ids","policy_json","evidence_ids","verification_json"]);
   const values=columns.map(column=>{const value=row[column];return value===null?null:jsonColumns.has(column)?JSON.stringify(value):value as string;});
   db.prepare(`INSERT INTO houseos_requirements(${columns.join(",")}) VALUES(${columns.map(()=>"?").join(",")}) ON CONFLICT(requirement_key) DO UPDATE SET ${columns.filter(column=>column!=="id"&&column!=="requirement_key").map(column=>`${column}=excluded.${column}`).join(",")}`).run(...values);
  }
  const documents:SharedDocument[]=[];
  for(const write of writes){
   if(write.assertOnly)continue;
   const document={scope:write.scope,revision:write.expectedRevision+1,state:write.state,updatedAt:stamp,updatedBy};
   db.prepare("INSERT INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,?,?,?,?) ON CONFLICT(scope) DO UPDATE SET revision=excluded.revision,state_json=excluded.state_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by").run(write.scope,document.revision,JSON.stringify(write.state),stamp,updatedBy);
   // A minimal revision receipt always survives with the state. It contains no
   // guest, staff, credential or payment content; semantic events follow below.
   insertCommitEvent(db,{id:randomUUID(),occurredAt:stamp,propertyId:"8335835769864192",eventType:"SHARED_DOCUMENT_COMMITTED",source:"HOUSE_OS_STORAGE",sourceRef:write.scope,entityType:"SHARED_DOCUMENT",entityId:write.scope,actor:updatedBy,payload:{beforeRevision:write.expectedRevision,afterRevision:document.revision}});
   documents.push(document);
  }
  for(const event of prepared)insertCommitEvent(db,event);
  db.exec("COMMIT");return{ok:true as const,documents};
 }catch(error){try{db.exec("ROLLBACK");}catch{}throw error;}
}

export function saveSharedDocument(scope:string,state:unknown,expectedRevision:number,updatedBy:string){
 const result=saveSharedDocuments([{scope,state,expectedRevision}],updatedBy);
 return result.ok?{ok:true as const,document:result.documents[0]}:{ok:false as const,current:result.current};
}

