import {DatabaseSync} from "node:sqlite";
import os from "node:os";
import path from "node:path";
import {existsSync} from "node:fs";

const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim().replace(/\/$/,"");
const key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();
if(!url||!key){console.error("Set SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) before running this migration.");process.exit(1);}

const dbPath=(process.env.HOUSEOS_DB_PATH||path.join(os.homedir(),".houseos","houseos.sqlite")).trim();
if(!existsSync(dbPath)){console.error(`Local House OS database not found: ${dbPath}`);process.exit(1);}

const db=new DatabaseSync(dbPath,{readOnly:true});
const users=db.prepare("SELECT id,display_name,role,pin_salt,pin_hash,active,created_at FROM users").all();
const documents=db.prepare("SELECT scope,revision,state_json,updated_at,updated_by FROM shared_documents").all();

async function request(table,rows,onConflict){
  if(!rows.length)return;
  const suffix=onConflict?`?on_conflict=${encodeURIComponent(onConflict)}`:"";
  const headers={apikey:key,"content-type":"application/json",Prefer:"resolution=merge-duplicates,return=minimal"};
  if(!key.startsWith("sb_secret_"))headers.Authorization=`Bearer ${key}`;
  const response=await fetch(`${url}/rest/v1/${table}${suffix}`,{
    method:"POST",
    headers,
    body:JSON.stringify(rows),
  });
  if(!response.ok)throw new Error(`${table}: ${response.status} ${await response.text()}`);
}

const remoteUsers=users.map(row=>({...row,active:Boolean(row.active)}));
const remoteDocuments=documents.map(row=>({scope:row.scope,revision:Number(row.revision),state_json:JSON.parse(row.state_json),updated_at:row.updated_at,updated_by:row.updated_by}));

console.log(`Migrating ${remoteUsers.length} users and ${remoteDocuments.length} shared documents from ${dbPath}`);
await request("houseos_users",remoteUsers,"id");
await request("houseos_shared_documents",remoteDocuments,"scope");
console.log("Migration complete. Sessions were intentionally not copied; users must sign in again on the hosted deployment.");
