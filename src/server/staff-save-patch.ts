import {isDeepStrictEqual as equal} from 'node:util';
import type {SharedDocument} from './house-store';

type Row=Record<string,unknown>;
const object=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);

// Input comes from a server read at this exact revision, after policy,
// attribution and domain preservation. Never treat omitted fields as deletes.
export function staffPatch(source:SharedDocument,state:unknown,actor:string){
 const {scope,revision,state:before}=source;
 if(!object(before)||!object(state)||!['house','tools'].includes(scope)||revision<1)return null;
 const next=JSON.parse(JSON.stringify(state)) as Row;
 if(Object.keys(before).some(k=>!Object.hasOwn(next,k)))return null;
 const changes:Row=Object.create(null);
 let prefix:unknown[]=[];
 for(const [key,value] of Object.entries(next)){
  if(equal(value,before[key]))continue;
  if(scope==='house'&&key==='auditTrail'){
   const prior=before[key];
   if(!Array.isArray(value)||!Array.isArray(prior)||value.length<=prior.length)return null;
   const added=value.length-prior.length;
   if(!equal(value.slice(added),prior))return null;
   prefix=value.slice(0,added);
   if(prefix.some(x=>!object(x)||typeof x.id!=='string'||!x.id.trim()))return null;
  }else if(['operatingDate','developmentTaskArchive','cleaningObstructions','auditTrail'].includes(key))return null;
  else changes[key]=value;
 }
 const body=JSON.stringify({p_scope:scope,p_revision:revision,p_actor:actor,p_changes:changes,p_prefix:prefix});
 if(Buffer.byteLength(body)>1_500_000)return null;
 return {body,next,changes,prefix};
}

export function exactPatchReceipt(value:unknown,source:SharedDocument,state:unknown,actor:string):SharedDocument{
 if(!object(value)||value.ok!==true||value.exact!==true||value.scope!==source.scope
  ||value.revision!==source.revision+1||value.updatedBy!==actor||typeof value.updatedAt!=='string'
  ||!Number.isFinite(Date.parse(value.updatedAt)))throw Error('Save receipt incomplete. Check saved work before retrying.');
 return {scope:source.scope,revision:source.revision+1,state,updatedAt:value.updatedAt,updatedBy:actor};
}

export function auditAppendOnly(delta:unknown){
 if(!object(delta)||!object(delta.fields)||Object.keys(delta.fields).length||!object(delta.collections)
   ||Object.keys(delta.collections).join()!=='auditTrail')return false;
 const a=delta.collections.auditTrail;
 return object(a)&&Array.isArray(a.upsert)&&a.upsert.length>0&&a.upsert.length<=32
   &&Array.isArray(a.removeIds)&&!a.removeIds.length&&Array.isArray(a.prependIds)
   &&a.prependIds.length===a.upsert.length;
}

// The additive functions are installed on the hosted production and inspection
// projects. Other databases and local SQLite keep their existing contracts.
export function staffPatchInstalled(){
 const url=process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||'';
 return ['https://ovpcjlrafcvqiholopfd.supabase.co','https://wluxojasxylcvqkgiwae.supabase.co'].includes(url.trim().replace(/\/$/,''));
}
