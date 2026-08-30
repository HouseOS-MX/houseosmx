import {createHash,randomBytes,randomUUID,scryptSync,timingSafeEqual} from "node:crypto";
import * as sqlite from "@/server/house-db";
import {withRetry} from "@/server/retry";

export type StoredUser=sqlite.StoredUser;
export type SharedDocument=sqlite.SharedDocument;

type RemoteUserRow={id:string;display_name:string;role:string;pin_salt:string;pin_hash:string;active:boolean;created_at:string};
type RemoteSessionRow={user_id:string;expires_at:string};
type RemoteDocumentRow={scope:string;revision:number;state_json:unknown;updated_at:string;updated_by:string};

const sha256=(value:string)=>createHash("sha256").update(value).digest("hex");
const pinHash=(pin:string,salt:string)=>scryptSync(pin,salt,32).toString("hex");
const publicUser=(row:RemoteUserRow):StoredUser=>({id:row.id,displayName:row.display_name,role:row.role,active:Boolean(row.active),createdAt:row.created_at});

function remoteConfig(){
  const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim().replace(/\/$/,"");
  const key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();
  const requireManaged=process.env.HOUSEOS_REQUIRE_MANAGED_DB==="true"||Boolean(process.env.VERCEL);
  if(Boolean(url)!==Boolean(key))throw new Error("Supabase production storage is partially configured. Set SUPABASE_URL with SUPABASE_SECRET_KEY (preferred) or SUPABASE_SERVICE_ROLE_KEY (legacy).");
  if(!url&&!key&&requireManaged)throw new Error("Managed Supabase storage is required on this hosted House OS deployment.");
  return url&&key?{url,key,opaque:key.startsWith("sb_secret_")}:null;
}

export function storageMode(){return remoteConfig()?"supabase":"sqlite" as const;}

async function remoteRequest<T>(path:string,init:RequestInit={}){
  const config=remoteConfig();if(!config)throw new Error("Managed database is not configured.");
  const authHeaders:Record<string,string>={apikey:config.key};if(!config.opaque)authHeaders.Authorization=`Bearer ${config.key}`;
  const method=(init.method||"GET").toUpperCase();
  const run=async()=>{
    const response=await fetch(`${config.url}/rest/v1/${path}`,{...init,cache:"no-store",headers:{...authHeaders,"content-type":"application/json",...(init.headers||{})}});
    const text=await response.text();let data:unknown=null;try{data=text?JSON.parse(text):null}catch{data=text;}
    if(!response.ok){const row=data&&typeof data==="object"&&!Array.isArray(data)?data as Record<string,unknown>:null;const message=typeof row?.message==="string"?row.message:typeof row?.error_description==="string"?row.error_description:typeof row?.hint==="string"?row.hint:`Supabase request failed (${response.status}).`;const error=new Error(message) as Error&{status?:number;data?:unknown};error.status=response.status;error.data=data;throw error;}
    return data as T;
  };
  return method==="GET"?withRetry(run,{attempts:3,baseDelayMs:120,maxDelayMs:900}):run();
}

export async function countUsers(){if(!remoteConfig())return sqlite.countUsers();const rows=await remoteRequest<Array<{id:string}>>("houseos_users?select=id&active=eq.true");return rows.length;}
export async function listUsers(){if(!remoteConfig())return sqlite.listUsers();const rows=await remoteRequest<RemoteUserRow[]>("houseos_users?select=*&active=eq.true&order=display_name.asc");return rows.map(publicUser);}
export async function createUser(displayName:string,role:string,pin:string){
  if(!remoteConfig())return sqlite.createUser(displayName,role,pin);if(!/^\d{4}$/.test(pin))throw new Error("PIN must contain exactly four digits.");const clean=displayName.trim();if(clean.length<2)throw new Error("Display name is required.");const row={id:randomUUID(),display_name:clean,role,pin_salt:randomBytes(16).toString("hex"),pin_hash:"",active:true,created_at:new Date().toISOString()};row.pin_hash=pinHash(pin,row.pin_salt);
  try{const rows=await remoteRequest<RemoteUserRow[]>("houseos_users",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify(row)});return publicUser(rows[0]);}catch(error){if((error as Error&{status?:number}).status===409)throw new Error("A user with that name already exists.");throw error;}
}
export async function authenticateUser(displayName:string,pin:string){
  if(!remoteConfig())return sqlite.authenticateUser(displayName,pin);if(!/^\d{4}$/.test(pin))return null;const clean=displayName.trim();const rows=await remoteRequest<RemoteUserRow[]>(`houseos_users?select=*&display_name=eq.${encodeURIComponent(clean)}&active=eq.true&limit=1`);const row=rows[0];if(!row)return null;const expected=Buffer.from(row.pin_hash,"hex");const actual=Buffer.from(pinHash(pin,row.pin_salt),"hex");if(expected.length!==actual.length||!timingSafeEqual(expected,actual))return null;return publicUser(row);
}
export async function createSession(userId:string){
  if(!remoteConfig())return sqlite.createSession(userId);await remoteRequest("houseos_sessions?expires_at=lte."+encodeURIComponent(new Date().toISOString()),{method:"DELETE"});const token=randomBytes(32).toString("base64url");const createdAt=new Date();const expiresAt=new Date(createdAt.getTime()+7*24*60*60*1000);await remoteRequest("houseos_sessions",{method:"POST",body:JSON.stringify({id:randomUUID(),token_hash:sha256(token),user_id:userId,expires_at:expiresAt.toISOString(),created_at:createdAt.toISOString()})});return{token,expiresAt};
}
export async function destroySession(token:string|undefined){if(!remoteConfig()){sqlite.destroySession(token);return;}if(!token)return;await remoteRequest(`houseos_sessions?token_hash=eq.${encodeURIComponent(sha256(token))}`,{method:"DELETE"});}
export async function sessionUser(token:string|undefined){
  if(!remoteConfig())return sqlite.sessionUser(token);if(!token)return null;const tokenHash=sha256(token);const now=new Date().toISOString();const sessions=await remoteRequest<RemoteSessionRow[]>(`houseos_sessions?select=user_id,expires_at&token_hash=eq.${encodeURIComponent(tokenHash)}&limit=1`);const session=sessions[0];if(!session)return null;if(session.expires_at<=now){await remoteRequest(`houseos_sessions?token_hash=eq.${encodeURIComponent(tokenHash)}`,{method:"DELETE"});return null;}const users=await remoteRequest<RemoteUserRow[]>(`houseos_users?select=*&id=eq.${encodeURIComponent(session.user_id)}&active=eq.true&limit=1`);return users[0]?publicUser(users[0]):null;
}
export async function getSharedDocument(scope:string):Promise<SharedDocument|null>{if(!remoteConfig())return sqlite.getSharedDocument(scope);const rows=await remoteRequest<RemoteDocumentRow[]>(`houseos_shared_documents?select=*&scope=eq.${encodeURIComponent(scope)}&limit=1`);const row=rows[0];if(!row)return null;return{scope:row.scope,revision:Number(row.revision),state:row.state_json,updatedAt:row.updated_at,updatedBy:row.updated_by};}
export async function saveSharedDocument(scope:string,state:unknown,expectedRevision:number,updatedBy:string){
  if(!remoteConfig())return sqlite.saveSharedDocument(scope,state,expectedRevision,updatedBy);const result=await remoteRequest<{ok:boolean;current?:SharedDocument|null;document?:SharedDocument}>("rpc/houseos_save_shared_document",{method:"POST",body:JSON.stringify({p_scope:scope,p_state:state,p_expected_revision:expectedRevision,p_updated_by:updatedBy})});if(!result.ok)return{ok:false as const,current:result.current??null};if(!result.document)throw new Error("Managed database returned no shared document.");return{ok:true as const,document:result.document};
}
export async function storageHealth(){const mode=storageMode();const started=Date.now();try{await countUsers();return{ok:true,mode,latencyMs:Date.now()-started,managed:mode==="supabase"};}catch(error){return{ok:false,mode,latencyMs:Date.now()-started,managed:mode==="supabase",error:error instanceof Error?error.message:"Storage unavailable"};}}
