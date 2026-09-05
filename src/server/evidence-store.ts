import {MAX_EVIDENCE_BYTES,validateEvidenceMedia,detectedEvidenceType} from "@/domain/evidence-media";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {randomUUID} from "node:crypto";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type {CloudbedsEvidence} from "@/domain/cloudbeds-work";

const DEFAULT_BUCKET="houseos-evidence";
const MAX_BYTES=MAX_EVIDENCE_BYTES;
const localRoot=path.join(os.homedir(),".houseos","evidence");

type Config={url:string;key:string;opaque:boolean;bucket:string}|null;
function config():Config{
  const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim().replace(/\/$/,"");
  const key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();
  if(Boolean(url)!==Boolean(key))throw new Error("Evidence storage is partially configured. SUPABASE_URL and a server-only Supabase secret key are both required.");
  if(!url&&!key&&process.env.VERCEL)throw new Error("Managed evidence storage is required on hosted House OS deployments.");
  return url&&key?{url,key,opaque:key.startsWith("sb_secret_"),bucket:(process.env.HOUSEOS_EVIDENCE_BUCKET||DEFAULT_BUCKET).trim()||DEFAULT_BUCKET}:null;
}
function authHeaders(c:NonNullable<Config>){const headers:Record<string,string>={apikey:c.key};if(!c.opaque)headers.Authorization=`Bearer ${c.key}`;return headers}
const encodeObjectPath=(value:string)=>value.split("/").map(encodeURIComponent).join("/");
const safe=(value:string)=>value.replace(/[^a-zA-Z0-9._-]+/g,"-").replace(/^-+|-+$/g,"").slice(0,120)||"evidence";
export function validEvidencePath(value:string){return Boolean(value)&&!value.includes("..")&&!value.startsWith("/")&&/^[a-zA-Z0-9._\/-]+$/.test(value)}

async function ensureBucket(c:NonNullable<Config>){
  const headers=authHeaders(c);const check=await fetch(`${c.url}/storage/v1/bucket/${encodeURIComponent(c.bucket)}`,{cache:"no-store",headers});if(check.ok)return;
  if(check.status!==404){const text=await check.text();throw new Error(`Evidence bucket check failed (${check.status})${text?`: ${text.slice(0,180)}`:""}`)}
  const create=await fetch(`${c.url}/storage/v1/bucket`,{method:"POST",headers:{...headers,"content-type":"application/json"},body:JSON.stringify({id:c.bucket,name:c.bucket,public:false,file_size_limit:MAX_BYTES})});
  if(!create.ok&&create.status!==409){const text=await create.text();throw new Error(`Evidence bucket creation failed (${create.status})${text?`: ${text.slice(0,180)}`:""}`)}
}

export async function storeEvidence(input:{date:string;workId:string;name:string;contentType:string;bytes:ArrayBuffer;uploadedBy:string;uploadedById?:string;propertyId?:string}):Promise<CloudbedsEvidence>{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(input.date))throw new Error("Invalid operating date.");
  if(input.bytes.byteLength<=0||input.bytes.byteLength>MAX_BYTES)throw new Error("Evidence must be between 1 byte and 15 MB.");
  const contentType=validateEvidenceMedia(new Uint8Array(input.bytes),input.contentType);
  const id=randomUUID();const objectPath=`${input.date}/${safe(input.workId)}/${id}-${safe(input.name)}`;const c=config();
  if(c){
    await ensureBucket(c);const upload=await fetch(`${c.url}/storage/v1/object/${encodeURIComponent(c.bucket)}/${encodeObjectPath(objectPath)}`,{method:"POST",headers:{...authHeaders(c),"content-type":contentType,"x-upsert":"false"},body:Buffer.from(input.bytes)});
    if(!upload.ok){const text=await upload.text();throw new Error(`Evidence upload failed (${upload.status})${text?`: ${text.slice(0,180)}`:""}`)}
  }else{
    const target=path.join(localRoot,...objectPath.split("/"));await mkdir(path.dirname(target),{recursive:true});await writeFile(target,Buffer.from(input.bytes));
  }
  const evidence:CloudbedsEvidence={id,name:input.name,path:objectPath,contentType,size:input.bytes.byteLength,uploadedAt:new Date().toISOString(),uploadedBy:input.uploadedBy};
  const registered=await saveSharedDocument(`evidence:${id}`,{evidence,workId:input.workId,date:input.date,propertyId:input.propertyId||process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192",uploadedById:input.uploadedById||null},0,input.uploadedBy);
  if(!registered.ok)throw new Error("Evidence registration failed; the file was not attached to work.");
  return evidence;
}

export async function readEvidence(objectPath:string):Promise<{bytes:Uint8Array;contentType:string}>{
  if(!validEvidencePath(objectPath))throw new Error("Invalid evidence path.");const c=config();
  if(c){
    const response=await fetch(`${c.url}/storage/v1/object/authenticated/${encodeURIComponent(c.bucket)}/${encodeObjectPath(objectPath)}`,{cache:"no-store",headers:authHeaders(c)});
    if(!response.ok)throw new Error(response.status===404?"Evidence not found.":`Evidence read failed (${response.status}).`);
    return{bytes:new Uint8Array(await response.arrayBuffer()),contentType:response.headers.get("content-type")||"application/octet-stream"};
  }
  const target=path.join(localRoot,...objectPath.split("/"));if(!target.startsWith(localRoot))throw new Error("Invalid evidence path.");const bytes=await readFile(target);return{bytes,contentType:"application/octet-stream"};
}

export type EvidenceRegistration={evidence:CloudbedsEvidence;workId:string;date:string;propertyId:string;uploadedById:string|null};
export async function getEvidenceRegistration(id:string):Promise<EvidenceRegistration|null>{
 if(!/^[a-f0-9-]{36}$/i.test(id))return null;
 const doc=await getSharedDocument(`evidence:${id}`);return doc?.state as EvidenceRegistration||null;
}
export async function registrationForEvidencePath(objectPath:string){
 const id=objectPath.split("/").pop()?.slice(0,36);if(!id)return null;
 const registration=await getEvidenceRegistration(id);
 return registration?.evidence.path===objectPath?registration:null;
}
