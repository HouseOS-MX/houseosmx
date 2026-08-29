import {DatabaseSync} from "node:sqlite";
import {createHash,randomBytes,randomUUID,scryptSync,timingSafeEqual} from "node:crypto";
import {copyFileSync,existsSync,mkdirSync} from "node:fs";
import os from "node:os";
import path from "node:path";

export type StoredUser={id:string;displayName:string;role:string;active:boolean;createdAt:string};
export type SharedDocument={scope:string;revision:number;state:unknown;updatedAt:string;updatedBy:string};

type UserRow={id:string;display_name:string;role:string;pin_salt:string;pin_hash:string;active:number;created_at:string};
type SessionRow={user_id:string;expires_at:string};
type DocumentRow={scope:string;revision:number;state_json:string;updated_at:string;updated_by:string};

const globalDb=globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync};

function migrateLegacyDatabase(target:string){
  const legacy=path.join(process.cwd(),"data","houseos.sqlite");
  if(existsSync(target)||!existsSync(legacy))return;
  for(const suffix of ["","-wal","-shm"]){
    const source=`${legacy}${suffix}`;
    if(existsSync(source))copyFileSync(source,`${target}${suffix}`);
  }
}

function databasePath(){
  const configured=process.env.HOUSEOS_DB_PATH?.trim();
  if(configured)return configured;

  // Keep the live SQLite files outside the Next.js project tree. Writing a WAL/database
  // underneath process.cwd() can be observed by the dev file watcher and cause repeated
  // refresh/HMR flashes even though application code has not changed.
  const dir=path.join(os.homedir(),".houseos");
  mkdirSync(dir,{recursive:true});
  const target=path.join(dir,"houseos.sqlite");
  migrateLegacyDatabase(target);
  return target;
}

function openDatabase(){
  if(globalDb.__houseOsDb)return globalDb.__houseOsDb;
  const db=new DatabaseSync(databasePath());
  db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS users(
      id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      role TEXT NOT NULL,
      pin_salt TEXT NOT NULL,
      pin_hash TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions(
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shared_documents(
      scope TEXT PRIMARY KEY,
      revision INTEGER NOT NULL,
      state_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions(expires_at);
  `);
  globalDb.__houseOsDb=db;
  return db;
}

const sha256=(value:string)=>createHash("sha256").update(value).digest("hex");
const pinHash=(pin:string,salt:string)=>scryptSync(pin,salt,32).toString("hex");
const publicUser=(row:UserRow):StoredUser=>({id:row.id,displayName:row.display_name,role:row.role,active:Boolean(row.active),createdAt:row.created_at});

export function countUsers(){
  const row=openDatabase().prepare("SELECT COUNT(*) AS count FROM users WHERE active=1").get() as {count:number};
  return Number(row.count||0);
}

export function listUsers(){
  const rows=openDatabase().prepare("SELECT * FROM users WHERE active=1 ORDER BY display_name").all() as unknown as UserRow[];
  return rows.map(publicUser);
}

export function createUser(displayName:string,role:string,pin:string){
  if(!/^\d{4}$/.test(pin))throw new Error("PIN must contain exactly four digits.");
  const clean=displayName.trim();
  if(clean.length<2)throw new Error("Display name is required.");
  const id=randomUUID();const salt=randomBytes(16).toString("hex");const createdAt=new Date().toISOString();
  openDatabase().prepare("INSERT INTO users(id,display_name,role,pin_salt,pin_hash,active,created_at) VALUES(?,?,?,?,?,1,?)")
    .run(id,clean,role,salt,pinHash(pin,salt),createdAt);
  return {id,displayName:clean,role,active:true,createdAt} satisfies StoredUser;
}

export function authenticateUser(displayName:string,pin:string){
  const row=openDatabase().prepare("SELECT * FROM users WHERE display_name=? COLLATE NOCASE AND active=1").get(displayName.trim()) as UserRow|undefined;
  if(!row||!/^\d{4}$/.test(pin))return null;
  const expected=Buffer.from(row.pin_hash,"hex");const actual=Buffer.from(pinHash(pin,row.pin_salt),"hex");
  if(expected.length!==actual.length||!timingSafeEqual(expected,actual))return null;
  return publicUser(row);
}

export function createSession(userId:string){
  const db=openDatabase();
  db.prepare("DELETE FROM sessions WHERE expires_at<=?").run(new Date().toISOString());
  const token=randomBytes(32).toString("base64url");
  const id=randomUUID();const createdAt=new Date();const expiresAt=new Date(createdAt.getTime()+7*24*60*60*1000);
  db.prepare("INSERT INTO sessions(id,token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?,?)")
    .run(id,sha256(token),userId,expiresAt.toISOString(),createdAt.toISOString());
  return {token,expiresAt};
}

export function destroySession(token:string|undefined){
  if(!token)return;
  openDatabase().prepare("DELETE FROM sessions WHERE token_hash=?").run(sha256(token));
}

export function sessionUser(token:string|undefined){
  if(!token)return null;
  const db=openDatabase();const now=new Date().toISOString();
  const session=db.prepare("SELECT user_id,expires_at FROM sessions WHERE token_hash=?").get(sha256(token)) as SessionRow|undefined;
  if(!session)return null;
  if(session.expires_at<=now){db.prepare("DELETE FROM sessions WHERE token_hash=?").run(sha256(token));return null;}
  const row=db.prepare("SELECT * FROM users WHERE id=? AND active=1").get(session.user_id) as UserRow|undefined;
  return row?publicUser(row):null;
}

export function getSharedDocument(scope:string):SharedDocument|null{
  const row=openDatabase().prepare("SELECT * FROM shared_documents WHERE scope=?").get(scope) as DocumentRow|undefined;
  if(!row)return null;
  return {scope:row.scope,revision:Number(row.revision),state:JSON.parse(row.state_json),updatedAt:row.updated_at,updatedBy:row.updated_by};
}

export function saveSharedDocument(scope:string,state:unknown,expectedRevision:number,updatedBy:string){
  const db=openDatabase();
  db.exec("BEGIN IMMEDIATE");
  try{
    const existing=db.prepare("SELECT revision FROM shared_documents WHERE scope=?").get(scope) as {revision:number}|undefined;
    const currentRevision=existing?Number(existing.revision):0;
    if(currentRevision!==expectedRevision){db.exec("ROLLBACK");return {ok:false as const,current:getSharedDocument(scope)};}
    const nextRevision=currentRevision+1;const updatedAt=new Date().toISOString();const json=JSON.stringify(state);
    if(existing){
      db.prepare("UPDATE shared_documents SET revision=?,state_json=?,updated_at=?,updated_by=? WHERE scope=?")
        .run(nextRevision,json,updatedAt,updatedBy,scope);
    }else{
      db.prepare("INSERT INTO shared_documents(scope,revision,state_json,updated_at,updated_by) VALUES(?,?,?,?,?)")
        .run(scope,nextRevision,json,updatedAt,updatedBy);
    }
    db.exec("COMMIT");
    return {ok:true as const,document:{scope,revision:nextRevision,state,updatedAt,updatedBy} satisfies SharedDocument};
  }catch(error){try{db.exec("ROLLBACK")}catch{}throw error;}
}
