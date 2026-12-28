import {preserveDevelopmentArchive} from "@/domain/house-transport";
import {DatabaseSync} from "node:sqlite";
import {createHash,randomBytes,randomUUID,scryptSync} from "node:crypto";
import {copyFileSync,existsSync,mkdirSync} from "node:fs";
import os from "node:os";
import path from "node:path";
import {SessionIssuanceError,createSessionToken,matchesVerifiedCredential,recordVerifiedCredential,sessionTokenMatchesCredential} from './session-token';
import {nextAvailableUserCode} from '@/domain/user-code-policy';
import type {ToolsState} from '@/domain/tools';
import type {OperationalEvent} from './binding-store';
import {LOGIN_POLICY,UNKNOWN_LOGIN_SOURCE,loginAccount,loginPinMatches,loginSecurityEvent} from './login-protection';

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
  const legacy=!columns.some(column=>column.name==="user_code");
  if(legacy)db.exec("ALTER TABLE users ADD COLUMN user_code TEXT;");
  const rows=db.prepare("SELECT id,user_code FROM users ORDER BY created_at ASC,id ASC").all() as unknown as Array<{id:string;user_code:string|null}>;
  const used=new Set(rows.map(row=>row.user_code).filter((value):value is string=>Boolean(value)));
  let next=1;
  if(legacy)for(const row of rows){if(row.user_code)continue;while(next<=99&&used.has(String(next).padStart(2,"0")))next++;if(next>99)throw new Error("House OS supports user codes 01–99. No codes remain.");const code=String(next).padStart(2,"0");db.prepare("UPDATE users SET user_code=? WHERE id=?").run(code,row.id);used.add(code);next++;}
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_user_code_uq ON users(user_code) WHERE user_code IS NOT NULL;");
}
function openDatabase(){
  if(globalDb.__houseOsDb)return globalDb.__houseOsDb;
  const db=new DatabaseSync(databasePath());db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
  db.exec(`CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,user_code TEXT CHECK(user_code IS NULL OR (length(user_code)=2 AND user_code GLOB '[0-9][0-9]' AND user_code<>'00')),display_name TEXT NOT NULL COLLATE NOCASE UNIQUE,role TEXT NOT NULL,pin_salt TEXT NOT NULL,pin_hash TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL);CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,token_hash TEXT NOT NULL UNIQUE,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires_at TEXT NOT NULL,created_at TEXT NOT NULL);CREATE TABLE IF NOT EXISTS shared_documents(scope TEXT PRIMARY KEY,revision INTEGER NOT NULL,state_json TEXT NOT NULL,updated_at TEXT NOT NULL,updated_by TEXT NOT NULL);CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);`);
  db.exec('CREATE TABLE IF NOT EXISTS login_limits(bucket TEXT PRIMARY KEY,window_start INTEGER NOT NULL,attempts INTEGER NOT NULL,locked_until INTEGER NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL);');
  ensureUserCodes(db);globalDb.__houseOsDb=db;return db;
}

const sha256=(value:string)=>createHash("sha256").update(value).digest("hex");
const pinHash=(pin:string,salt:string)=>scryptSync(pin,salt,32).toString("hex");
const publicUser=(row:UserRow):StoredUser=>({id:row.id,userCode:row.user_code||"",displayName:row.display_name,role:row.role,active:Boolean(row.active),createdAt:row.created_at});
const validUserCode=(value:string)=>/^\d{2}$/.test(value)&&value!=="00";
export function nextUserCode(){const state=(getSharedDocument('tools')?.state||{}) as Partial<ToolsState>;return nextAvailableUserCode({users:listAllUsers(),people:state.people||[],retiredUserCodes:state.retiredUserCodes,recyclableUserCodes:state.recyclableUserCodes,pendingUserCodeReleases:state.pendingUserCodeReleases});}
export function countUsers(){const row=openDatabase().prepare("SELECT COUNT(*) AS count FROM users WHERE active=1").get() as {count:number};return Number(row.count||0);}
export function listUsers(){const rows=openDatabase().prepare("SELECT * FROM users WHERE active=1 ORDER BY display_name").all() as unknown as UserRow[];return rows.map(publicUser);}
export function listAllUsers(){const rows=openDatabase().prepare("SELECT * FROM users ORDER BY active DESC,display_name").all() as unknown as UserRow[];return rows.map(publicUser);}
export function createUser(displayName:string,role:string,pin:string,userCode?:string,active=true){
  if(!/^\d{4}$/.test(pin))throw new Error("PIN must contain exactly four digits.");const clean=displayName.trim();if(clean.length<2)throw new Error("Display name is required.");const code=(userCode||nextUserCode()).trim();if(!validUserCode(code))throw new Error("User code must be 01–99. Code 00 is reserved.");
  const id=randomUUID(),salt=randomBytes(16).toString("hex"),createdAt=new Date().toISOString();
  try{openDatabase().prepare("INSERT INTO users(id,user_code,display_name,role,pin_salt,pin_hash,active,created_at) VALUES(?,?,?,?,?,?,?,?)").run(id,code,clean,role,salt,pinHash(pin,salt),active?1:0,createdAt);}catch(error){const message=error instanceof Error?error.message:"";if(message.includes("user_code"))throw new Error(`User code ${code} is already assigned.`);if(message.includes("display_name"))throw new Error("A user with that name already exists.");throw error;}
  return{id,userCode:code,displayName:clean,role,active,createdAt} satisfies StoredUser;
}
export function authenticateUser(userCode:string,pin:string,source=UNKNOWN_LOGIN_SOURCE){
 const account=loginAccount(userCode.trim()),requestId=randomUUID(),db=openDatabase();
 type Limit={window_start:number;attempts:number;locked_until:number};
 db.exec('BEGIN IMMEDIATE');
 try{
  const now=Date.now(),get=(bucket:string)=>db.prepare('SELECT * FROM login_limits WHERE bucket=?').get(bucket) as Limit|undefined;
  const save=(bucket:string,state:Limit)=>db.prepare('INSERT INTO login_limits VALUES(?,?,?,?,?) ON CONFLICT(bucket) DO UPDATE SET window_start=excluded.window_start,attempts=excluded.attempts,locked_until=excluded.locked_until,updated_at=excluded.updated_at').run(bucket,state.window_start,state.attempts,state.locked_until,now);
  let traffic=get('t:'+source);if(!traffic||now>=traffic.window_start+LOGIN_POLICY.trafficWindowMs)traffic={window_start:now,attempts:0,locked_until:0};
  let limited=traffic.attempts>=LOGIN_POLICY.trafficAttempts;traffic.attempts=Math.min(traffic.attempts+1,LOGIN_POLICY.trafficAttempts);save('t:'+source,traffic);
  let state=get('a:'+account);
  if(!state||state.locked_until&&now>=state.locked_until||!state.locked_until&&now>=state.window_start+LOGIN_POLICY.accountWindowMs)state={window_start:now,attempts:0,locked_until:0};
  limited=limited||state.locked_until>now||state.attempts>=LOGIN_POLICY.accountAttempts;
  let row:UserRow|undefined,verified=false;
  if(!limited){
   row=account==='invalid'?undefined:db.prepare('SELECT * FROM users WHERE user_code=? AND active=1').get(account) as UserRow|undefined;
   verified=loginPinMatches(pin,row);
   if(!verified){state.attempts++;if(state.attempts>=LOGIN_POLICY.accountAttempts)state.locked_until=now+LOGIN_POLICY.lockMs;}
  }
  save('a:'+account,state);
  db.prepare("DELETE FROM login_limits WHERE bucket LIKE 't:%' AND updated_at<?").run(now-86400_000);
  db.exec('COMMIT');loginSecurityEvent(limited?'limited':verified?'verified':'invalid',account,source,requestId);
  return verified&&row?recordVerifiedCredential(publicUser(row),row.pin_hash):null;
 }catch(error){db.exec('ROLLBACK');throw error;}
}
export function revokeUserSessions(userId:string){if(!userId.trim())throw new Error("Authentication user ID is required.");const db=openDatabase();db.prepare("DELETE FROM sessions WHERE user_id=?").run(userId);if(db.prepare('SELECT id FROM sessions WHERE user_id=? LIMIT 1').get(userId))throw new Error('Session revocation could not be confirmed.');}
/** Unique current assignment and inactive-state checks arbitrate concurrent claims. */
export function changeInactiveUserCode(userId:string,expectedCode:string|null,code:string|null){
 if(code!==null&&!validUserCode(code))throw new Error('Access code must be 01–99.');
 const db=openDatabase();db.exec('BEGIN IMMEDIATE');try{
  const user=db.prepare('SELECT * FROM users WHERE id=?').get(userId) as UserRow|undefined;
  if(!user||user.active||user.user_code!==expectedCode)throw new Error('Current access changed. Refresh and retry.');
  if(db.prepare('SELECT id FROM sessions WHERE user_id=? LIMIT 1').get(userId))throw new Error('Session revocation could not be confirmed.');
  db.prepare('UPDATE users SET user_code=? WHERE id=? AND active=0 AND user_code IS ?').run(code,userId,expectedCode);
  const result=publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(userId) as UserRow);db.exec('COMMIT');return result;
 }catch(error){db.exec('ROLLBACK');throw error;}
}
export function updateUserProfile(userId:string,input:{displayName?:string;role?:string;active?:boolean}){
 const db=openDatabase(),row=db.prepare("SELECT * FROM users WHERE id=?").get(userId) as UserRow|undefined;if(!row)throw new Error("User not found.");
 const name=input.displayName?.trim()||row.display_name;if(name.length<2)throw new Error("Display name is required.");const role=input.role?.trim()||row.role,active=input.active===undefined?Boolean(row.active):input.active;
 if(input.active===true&&!row.user_code)throw new Error('Assign a current access code before reactivating this login.');
 if(input.active===true&&!row.active)revokeUserSessions(userId);
 const updated=db.prepare("UPDATE users SET display_name=?,role=?,active=? WHERE id=? AND (?=0 OR user_code=?)").run(name,role,active?1:0,userId,input.active===true?1:0,row.user_code);if(!updated.changes)throw new Error("Current access changed. Refresh and retry activation.");
 if(input.active===false){try{revokeUserSessions(userId);}catch{throw new Error("Access is suspended, but session revocation failed. The user remains inactive. Retry suspension before reactivation.");}}
 return publicUser(db.prepare("SELECT * FROM users WHERE id=?").get(userId) as UserRow);
}
export function resetUserPin(userId:string,pin:string){if(!/^\d{4}$/.test(pin))throw new Error("PIN must contain exactly four digits.");const db=openDatabase();if(!db.prepare("SELECT id FROM users WHERE id=?").get(userId))throw new Error("User not found.");revokeUserSessions(userId);const salt=randomBytes(16).toString("hex");db.prepare("UPDATE users SET pin_salt=?,pin_hash=? WHERE id=?").run(salt,pinHash(pin,salt),userId);}
export function createSession(userId:string,verifiedUser?:StoredUser){const db=openDatabase();db.exec("BEGIN IMMEDIATE");try{const user=db.prepare("SELECT * FROM users WHERE id=? AND active=1").get(userId) as UserRow|undefined;if(!user?.user_code)throw new SessionIssuanceError("Active login access is required to issue a session.");if(verifiedUser&&(verifiedUser.id!==userId||!matchesVerifiedCredential(verifiedUser,user.pin_hash)))throw new SessionIssuanceError("Credentials changed after authentication. Sign in again.");db.prepare("DELETE FROM sessions WHERE expires_at<=?").run(new Date().toISOString());const token=createSessionToken(userId,user.pin_hash),id=randomUUID(),createdAt=new Date(),expiresAt=new Date(createdAt.getTime()+7*24*60*60*1000);db.prepare("INSERT INTO sessions(id,token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?,?)").run(id,sha256(token),userId,expiresAt.toISOString(),createdAt.toISOString());db.exec("COMMIT");return{token,expiresAt};}catch(error){db.exec("ROLLBACK");throw error;}}
export function destroySession(token:string|undefined){if(!token)return;openDatabase().prepare("DELETE FROM sessions WHERE token_hash=?").run(sha256(token));}
export function sessionUser(token:string|undefined){if(!token)return null;const db=openDatabase(),now=new Date().toISOString();const session=db.prepare("SELECT user_id,expires_at FROM sessions WHERE token_hash=?").get(sha256(token)) as SessionRow|undefined;if(!session)return null;if(session.expires_at<=now){db.prepare("DELETE FROM sessions WHERE token_hash=?").run(sha256(token));return null;}const row=db.prepare("SELECT * FROM users WHERE id=? AND active=1").get(session.user_id) as UserRow|undefined;return row?.user_code&&sessionTokenMatchesCredential(token,row.id,row.pin_hash)?publicUser(row):null;}
export function getSharedDocument(scope:string):SharedDocument|null{const row=openDatabase().prepare("SELECT * FROM shared_documents WHERE scope=?").get(scope) as DocumentRow|undefined;if(!row)return null;return{scope:row.scope,revision:Number(row.revision),state:JSON.parse(row.state_json),updatedAt:row.updated_at,updatedBy:row.updated_by};}
/** Read only selected JSON fields; never load finance-bearing collections to filter later. */
export function readSharedDocumentFields(scope:string,fields:readonly string[]):SharedDocument|null{
 if(!fields.length||fields.some(field=>!/^[\w-]+(?:\.\w+)*$/.test(field)))throw new Error('Invalid document projection.');
 const pairs=fields.map(()=>"?,json_extract(state_json,?)").join(','),args=fields.flatMap(field=>[field,'$'+field.split('.').map(part=>/^\d+$/.test(part)?`[${part}]`:`.${part}`).join('')]);
 const row=openDatabase().prepare(`SELECT scope,revision,updated_at,updated_by,json_object(${pairs}) AS state_json FROM shared_documents WHERE scope=?`).get(...args,scope) as DocumentRow|undefined;
 return row?{scope:row.scope,revision:Number(row.revision),state:JSON.parse(row.state_json),updatedAt:row.updated_at,updatedBy:row.updated_by}:null;
}
/** World at the Bar uses the same projection + mandatory audit atomicity as managed storage. */
export function saveBarOrderDocuments(writes:Array<{scope:string;state?:unknown;expectedRevision:number;assertOnly?:boolean}>,audit:OperationalEvent){
 const period=typeof audit.payload.purchaseDate==='string'?audit.payload.purchaseDate.slice(0,7):null,allowed=new Set([`bar-order-index:${audit.propertyId}`,`bar-order:${audit.propertyId}:${audit.entityId}`,...(period&&/^\d{4}-(0[1-9]|1[0-2])$/.test(period)?[`bar-purchases:${audit.propertyId}:${period}`]:[])]),mutable=writes.filter(w=>!w.assertOnly),assertions=writes.filter(w=>w.assertOnly);
 if(audit.propertyId!=='8335835769864192'||audit.entityType!=='BAR_REPLENISHMENT'||writes.length<2||writes.length>4||new Set(writes.map(w=>w.scope)).size!==writes.length||mutable.length<2||mutable[0].scope!==`bar-order-index:${audit.propertyId}`||mutable.some(w=>!allowed.has(w.scope))||!((assertions.length<=1&&assertions.every(w=>w.scope==='parrot-inventory-apapacho'))||(audit.eventType==='BAR_ORDER_ORDER'&&!period&&assertions.length===2&&assertions[0].scope==='parrot-inventory-apapacho'&&assertions[1].scope==='bar-inventory-standard:'+audit.propertyId)))throw Error('Invalid Bar order transaction scope.');
 const db=openDatabase();db.exec('BEGIN IMMEDIATE');try{
  for(const write of writes)if((getSharedDocument(write.scope)?.revision??0)!==write.expectedRevision){db.exec('ROLLBACK');return{ok:false as const};}
  const documents=mutable.map(write=>{const document={scope:write.scope,state:write.state,revision:write.expectedRevision+1,updatedAt:new Date().toISOString(),updatedBy:audit.actor};db.prepare('INSERT INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,?,?,?,?) ON CONFLICT(scope) DO UPDATE SET revision=excluded.revision,state_json=excluded.state_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by').run(write.scope,document.revision,JSON.stringify(write.state),document.updatedAt,audit.actor);return document;});
  db.prepare('INSERT INTO houseos_operational_events(id,occurred_at,property_id,event_type,source,entity_type,entity_id,actor,payload_json) VALUES(?,?,?,?,?,?,?,?,?)').run(audit.id,audit.occurredAt,audit.propertyId,audit.eventType,audit.source,audit.entityType,audit.entityId,audit.actor,JSON.stringify(audit.payload));
  db.exec('COMMIT');return{ok:true as const,documents};
 }catch(error){db.exec('ROLLBACK');throw error;}
}
export function saveWorldBarDocument(scope:string,state:unknown,expectedRevision:number,audit:OperationalEvent){
 if(scope!==`world-at-bar:${audit.propertyId}`||audit.entityType!=='WORLD_AT_BAR')throw new Error('Invalid game transaction scope');
 const db=openDatabase();db.exec('BEGIN IMMEDIATE');try{
  if((getSharedDocument(scope)?.revision??0)!==expectedRevision){db.exec('ROLLBACK');return {ok:false as const};}
  const document:SharedDocument={scope,state,revision:expectedRevision+1,updatedAt:new Date().toISOString(),updatedBy:audit.actor};
  db.prepare('INSERT INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,?,?,?,?) ON CONFLICT(scope) DO UPDATE SET revision=excluded.revision,state_json=excluded.state_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by').run(scope,document.revision,JSON.stringify(state),document.updatedAt,audit.actor);
  db.prepare('INSERT INTO houseos_operational_events(id,occurred_at,property_id,event_type,source,entity_type,entity_id,actor,payload_json) VALUES(?,?,?,?,?,?,?,?,?)').run(audit.id,audit.occurredAt,audit.propertyId,audit.eventType,audit.source,audit.entityType,audit.entityId,audit.actor,JSON.stringify(audit.payload));
  db.exec('COMMIT');return {ok:true as const,documents:[document]};
 }catch(error){db.exec('ROLLBACK');throw error;}
}
/** Local equivalent of the existing multi-document CAS, limited by its server adapter. */
export function saveRoomMoveDocuments(writes:Array<{scope:string;state?:unknown;expectedRevision:number;assertOnly?:boolean}>,audit:OperationalEvent|undefined,actorName:string){
 const db=openDatabase();db.exec('BEGIN IMMEDIATE');try{
  for(const w of writes)if((getSharedDocument(w.scope)?.revision??0)!==w.expectedRevision){db.exec('ROLLBACK');return{ok:false as const};}
  const documents:SharedDocument[]=[];
  for(const w of writes.filter(w=>!w.assertOnly)){
   let state=w.state;
   if(w.scope==='house'){
    const prior=getSharedDocument('house')?.state as Record<string,unknown>;
    if((state as Record<string,unknown>).operatingDate!==prior.operatingDate)throw Error('Physical reconciliation cannot change the House date.');
    state={...(state as object),...('developmentTaskArchive' in prior?{developmentTaskArchive:prior.developmentTaskArchive}:{})};
   }
   const d:SharedDocument={scope:w.scope,state,revision:w.expectedRevision+1,updatedAt:new Date().toISOString(),updatedBy:actorName};
   db.prepare('INSERT INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,?,?,?,?) ON CONFLICT(scope) DO UPDATE SET revision=excluded.revision,state_json=excluded.state_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by').run(d.scope,d.revision,JSON.stringify(state),d.updatedAt,d.updatedBy);documents.push(d);
  }
  if(audit)db.prepare('INSERT INTO houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,requirement_id,actor,correlation_id,payload_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(audit.id,audit.occurredAt,audit.propertyId,audit.eventType,audit.source,audit.sourceRef||null,audit.entityType,audit.entityId,audit.requirementId||null,audit.actor,audit.correlationId||null,JSON.stringify(audit.payload));
  db.exec('COMMIT');return{ok:true as const,documents};
 }catch(error){db.exec('ROLLBACK');throw error;}
}
export function readWorldBarEventRows(propertyId:string,input:import('./house-store').WorldBarHistoryQuery){
 const where=['property_id=?',"entity_type='WORLD_AT_BAR'"],args:Array<string|number>=[propertyId];
 if(input.id){where.push('id=?');args.push(input.id);}
 if(input.from){where.push("json_extract(payload_json,'$.effectiveAt')>=?");args.push(input.from);}
 if(input.to){where.push("json_extract(payload_json,'$.effectiveAt')<?");args.push(input.to);}
 if(input.after){where.push('id>?');args.push(input.after);}
 for(const [value,operator] of [[input.revision,'='],[input.throughRevision,'<='],[input.afterRevision,'>']] as const)if(value!==undefined){where.push(`json_extract(payload_json,'$.revision')${operator}?`);args.push(value);}
 if(input.occurredFrom){where.push('occurred_at>=?');args.push(input.occurredFrom);}
 if(input.occurredBefore){where.push('occurred_at<?');args.push(input.occurredBefore);}
 const order=input.revisionOrder?`json_extract(payload_json,'$.revision') ${input.revisionOrder==='desc'?'DESC':'ASC'},id ASC`:'id ASC';
 return openDatabase().prepare(`SELECT id,occurred_at,payload_json FROM houseos_operational_events WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ?`).all(...args,input.limit).map(r=>({id:String(r.id),occurred_at:String(r.occurred_at),payload_json:JSON.parse(String(r.payload_json)) as Record<string,unknown>}));
}
/** Local equivalent of the existing managed transaction; audit failure rolls back Tools. */
export function savePublishedCalendarOwner(state:unknown,expectedRevision:number,actor:string,audit:OperationalEvent){
 const db=openDatabase();db.exec('BEGIN IMMEDIATE');try{
  const current=getSharedDocument('tools');
  if(!current||current.revision!==expectedRevision){db.exec('ROLLBACK');return{ok:false as const};}
  const document:SharedDocument={scope:'tools',state,revision:expectedRevision+1,updatedAt:new Date().toISOString(),updatedBy:actor};
  db.prepare('UPDATE shared_documents SET revision=?,state_json=?,updated_at=?,updated_by=? WHERE scope=?').run(document.revision,JSON.stringify(state),document.updatedAt,actor,'tools');
  db.prepare('INSERT INTO houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,correlation_id,payload_json) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(audit.id,audit.occurredAt,audit.propertyId,audit.eventType,audit.source,audit.sourceRef||null,audit.entityType,audit.entityId,audit.actor,audit.correlationId||null,JSON.stringify(audit.payload));
  db.exec('COMMIT');return{ok:true as const,documents:[document]};
 }catch(error){db.exec('ROLLBACK');throw error;}
}
export function readCalendarOwnerAudit(eventId:string,id?:string):OperationalEvent|null{
 const row=openDatabase().prepare(`SELECT * FROM houseos_operational_events WHERE property_id='8335835769864192' AND event_type='CALENDAR_OWNER_CORRECTED' AND entity_type='EVENT' AND entity_id=?${id?' AND id=?':''} ORDER BY occurred_at DESC LIMIT 1`).get(...(id?[eventId,id]:[eventId])) as {id:string;occurred_at:string;property_id:string;actor:string;payload_json:string}|undefined;
 return row?{id:row.id,occurredAt:row.occurred_at,propertyId:row.property_id,actor:row.actor,payload:JSON.parse(row.payload_json),eventType:'CALENDAR_OWNER_CORRECTED',source:'HOUSE_OS',entityType:'EVENT',entityId:eventId}:null;
}
export function saveSharedDocument(scope:string,state:unknown,expectedRevision:number,updatedBy:string){const db=openDatabase();db.exec("BEGIN IMMEDIATE");try{const existing=db.prepare("SELECT revision FROM shared_documents WHERE scope=?").get(scope) as {revision:number}|undefined;const currentRevision=existing?Number(existing.revision):0;if(currentRevision!==expectedRevision){db.exec("ROLLBACK");return{ok:false as const,current:getSharedDocument(scope)};}if(scope==="house"){const mode=(getSharedDocument("operating-mode")?.state as {mode?:string}|undefined)?.mode;state=preserveDevelopmentArchive(getSharedDocument(scope)?.state,state,mode&&["PILOT","LIVE"].includes(mode)?mode:"DEVELOPMENT");}const nextRevision=currentRevision+1,updatedAt=new Date().toISOString(),json=JSON.stringify(state);if(existing)db.prepare("UPDATE shared_documents SET revision=?,state_json=?,updated_at=?,updated_by=? WHERE scope=?").run(nextRevision,json,updatedAt,updatedBy,scope);else db.prepare("INSERT INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,?,?,?,?)").run(scope,nextRevision,json,updatedAt,updatedBy);db.exec("COMMIT");return{ok:true as const,document:{scope,revision:nextRevision,state,updatedAt,updatedBy} satisfies SharedDocument};}catch(error){try{db.exec("ROLLBACK")}catch{}throw error;}}

export function clearSuspendedVolunteerLogin(id:string,code:string){
 if(!openDatabase().prepare("UPDATE users SET user_code=NULL,pin_salt=?,pin_hash='disabled:volunteer' WHERE id=? AND active=0 AND user_code=?").run(randomBytes(16).toString('hex'),id,code).changes)throw Error('Login changed');
}

/** Inactive code reservations have no PIN. The same unique index covers ordinary logins. */
export function reserveClockIdentity(id:string,code:string,label:string,role:'Time Clock'|'Clock only'){
 openDatabase().prepare("INSERT INTO users(id,user_code,display_name,role,pin_salt,pin_hash,active,created_at) VALUES(?,?,?,?,?,?,0,?)")
  .run(id,code,label,role,randomBytes(16).toString('hex'),'clock-disabled',new Date().toISOString());
}
