import {randomUUID} from "node:crypto";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type {CloudbedsEvidence} from "@/domain/cloudbeds-work";
import {currentHumanAttribution,isSystemAuthor} from './human-attribution-context';
import {retainEvidenceUploader} from './evidence-attribution';

const DEFAULT_BUCKET="houseos-evidence";
const MAX_BYTES=15*1024*1024;
const localRoot=path.resolve(process.env.HOUSEOS_EVIDENCE_PATH||path.join(os.homedir(),".houseos","evidence"));

type Config={url:string;key:string;opaque:boolean;bucket:string}|null;
export function privateEvidenceConfig():Config{
  const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim().replace(/\/$/,"");
  const key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();
  if(Boolean(url)!==Boolean(key))throw new Error("Evidence storage is partially configured. SUPABASE_URL and a server-only Supabase secret key are both required.");
  if(!url&&!key&&process.env.VERCEL)throw new Error("Managed evidence storage is required on hosted House OS deployments.");
  return url&&key?{url,key,opaque:key.startsWith("sb_secret_"),bucket:(process.env.HOUSEOS_EVIDENCE_BUCKET||DEFAULT_BUCKET).trim()||DEFAULT_BUCKET}:null;
}
export function authHeaders(c:NonNullable<Config>){const headers:Record<string,string>={apikey:c.key};if(!c.opaque)headers.Authorization=`Bearer ${c.key}`;return headers}
const encodeObjectPath=(value:string)=>value.split("/").map(encodeURIComponent).join("/");
const safe=(value:string)=>value.replace(/[^a-zA-Z0-9._-]+/g,"-").replace(/^-+|-+$/g,"").slice(0,120)||"evidence";
export function validEvidencePath(value:string){return Boolean(value)&&!value.includes("..")&&!value.startsWith("/")&&/^[a-zA-Z0-9._\/-]+$/.test(value)}

async function ensureBucket(c:NonNullable<Config>){
  const headers=authHeaders(c);const check=await fetch(`${c.url}/storage/v1/bucket/${encodeURIComponent(c.bucket)}`,{cache:"no-store",headers});if(check.ok)return;
  if(check.status!==404){
    const text=await check.text();let missingBucket=false;
    // Legacy Storage returns NoSuchBucket as HTTP 400. Other failures must not provision storage.
    if(check.status===400){try{const body=JSON.parse(text);missingBucket=body?.code==="NoSuchBucket"||body?.error==="NoSuchBucket"}catch{/* Non-JSON errors remain failures. */}}
    if(!missingBucket)throw new Error(`Evidence bucket check failed (${check.status})${text?`: ${text.slice(0,180)}`:""}`);
  }
  const create=await fetch(`${c.url}/storage/v1/bucket`,{method:"POST",headers:{...headers,"content-type":"application/json"},body:JSON.stringify({id:c.bucket,name:c.bucket,public:false,file_size_limit:MAX_BYTES})});
  if(!create.ok&&create.status!==409){const text=await create.text();throw new Error(`Evidence bucket creation failed (${create.status})${text?`: ${text.slice(0,180)}`:""}`)}
}

export async function storeEvidence(input:{date:string;workId:string;name:string;contentType:string;bytes:ArrayBuffer;uploadedBy:string;stableId?:string}):Promise<CloudbedsEvidence>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(input.date))throw new Error("Invalid operating date.");
  if(input.bytes.byteLength<=0||input.bytes.byteLength>MAX_BYTES)throw new Error("Evidence must be between 1 byte and 15 MB.");
  if(!/^(image|video)\//.test(input.contentType))throw new Error("Evidence must be an image or video.");
  const actor=isSystemAuthor(input.uploadedBy)?undefined:await currentHumanAttribution();
  if(input.stableId && !/^[0-9a-f]{64}$/.test(input.stableId))throw new Error("Invalid evidence identity.");
  const objectPath=`${input.date}/${safe(input.workId)}/${input.stableId || randomUUID()}-${safe(input.name)}`;const c=privateEvidenceConfig();
  if(c){
    await ensureBucket(c);const upload=await fetch(`${c.url}/storage/v1/object/${encodeURIComponent(c.bucket)}/${encodeObjectPath(objectPath)}`,{method:"POST",headers:{...authHeaders(c),"content-type":input.contentType,"x-upsert":"false"},body:Buffer.from(input.bytes)});
    if(!upload.ok){
      const text=await upload.text();
      const duplicate=input.stableId && (upload.status===409 || upload.status===400 && /Duplicate|already exists/i.test(text));
      if(!duplicate || !Buffer.from((await readEvidence(objectPath)).bytes).equals(Buffer.from(input.bytes)))
        throw new Error(`Evidence upload failed (${upload.status})${text?`: ${text.slice(0,180)}`:""}`);
    }
  }else{
    const target=path.join(localRoot,...objectPath.split("/"));await mkdir(path.dirname(target),{recursive:true});await writeFile(target,Buffer.from(input.bytes));
  }
  if(actor)await retainEvidenceUploader(objectPath);
  return{id:input.stableId || randomUUID(),name:input.name,path:objectPath,contentType:input.contentType,size:input.bytes.byteLength,uploadedAt:new Date().toISOString(),uploadedBy:actor?.actorName||input.uploadedBy,...(actor?{uploadedByUserId:actor.actorUserId,humanAttribution:{uploadedBy:actor}}:{})};
}

export async function readEvidence(objectPath:string):Promise<{bytes:Uint8Array;contentType:string}>{
  if(!validEvidencePath(objectPath))throw new Error("Invalid evidence path.");const c=privateEvidenceConfig();
  if(c){
    const response=await fetch(`${c.url}/storage/v1/object/authenticated/${encodeURIComponent(c.bucket)}/${encodeObjectPath(objectPath)}`,{cache:"no-store",headers:authHeaders(c)});
    if(!response.ok)throw new Error(response.status===404?"Evidence not found.":`Evidence read failed (${response.status}).`);
    return{bytes:new Uint8Array(await response.arrayBuffer()),contentType:response.headers.get("content-type")||"application/octet-stream"};
  }
  const target=path.join(localRoot,...objectPath.split("/"));if(!target.startsWith(localRoot))throw new Error("Invalid evidence path.");const bytes=await readFile(target);return{bytes,contentType:"application/octet-stream"};
}
