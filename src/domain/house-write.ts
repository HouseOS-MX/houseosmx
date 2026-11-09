import {applyToolsDelta,toolsDelta,type ToolsDelta} from './tools-write';

type Row=Record<string,unknown>;
type HouseDelta={fields:Row;collections:Record<string,ToolsDelta['collections'][string]&{prependIds?:string[]}>};
const object=(v:unknown):v is Row=>Boolean(v&&typeof v==='object'&&!Array.isArray(v));
const ids=(v:unknown)=>Array.isArray(v)?v.map(row=>(row as {id:string}).id):[];
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const invalid=()=>new Error('Invalid House changes. Nothing was saved; refresh and review the change.');
export class HouseWriteSizeError extends Error{}

/** House callers submit writable fields only. Omission is not deletion. Reuse
 * the released record delta, with explicit prepend intent for append-only audit
 * writers that cannot read the retained canonical audit history. */
export function houseDelta(before:unknown,submitted:unknown):HouseDelta{
 if(!object(before)||!object(submitted))throw invalid();
 try{
  const next={...before,...submitted},delta:HouseDelta=toolsDelta(before,next);
  for(const [key,change]of Object.entries(delta.collections)){
   if(!change.order)continue;
   const prior=ids(before[key]),old=new Set(prior),order=ids(next[key]),added=order.filter(id=>!old.has(id)),retained=prior.filter(id=>!change.removeIds.includes(id));
   if(added.length&&same(order,[...added,...retained])){change.prependIds=added;delete change.order;}
   else if(same(order,[...retained,...added]))delete change.order;
  }
  return delta;
 }catch{throw invalid();}
}

/** Reconstruct server-side at the exact expected revision, then run all existing
 * House authorization/attribution and the same single atomic CAS. No field read
 * or write grant is inferred from this transport shape. */
export function applyHouseDelta(before:unknown,input:unknown):Row{
 try{
  if(!object(before)||!object(input)||Object.keys(input).sort().join(',')!=='collections,fields'||!object(input.collections))throw invalid();
  const normal:ToolsDelta={fields:input.fields as Row,collections:{}};
  const prepends:Record<string,string[]>={};
  for(const [key,value]of Object.entries(input.collections)){
   if(['__proto__','constructor','prototype'].includes(key))throw invalid();
   if(!object(value)||Object.keys(value).some(k=>!['upsert','removeIds','order','prependIds'].includes(k)))throw invalid();
   const {prependIds,...change}=value;normal.collections[key]=change as ToolsDelta['collections'][string];
   if(prependIds!==undefined){
    if(change.order!==undefined||!Array.isArray(prependIds)||!prependIds.length||prependIds.some(id=>typeof id!=='string'||!id)||new Set(prependIds).size!==prependIds.length||!Array.isArray(change.upsert))throw invalid();
    const existing=new Set(ids(before[key]));if(prependIds.some(id=>existing.has(id)||!(change.upsert as Row[]).some(row=>row.id===id)))throw invalid();
    prepends[key]=prependIds;
   }
  }
  const next=applyToolsDelta(before,normal);
  for(const [key,order]of Object.entries(prepends)){const rows=next[key] as Row[],byId=new Map(rows.map(row=>[row.id,row])),first=new Set(order);next[key]=[...order.map(id=>byId.get(id)!),...rows.filter(row=>!first.has(String(row.id)))];}
  return next;
 }catch{throw invalid();}
}

export function houseWriteBody(before:unknown,next:unknown,expectedRevision:number){
 const body=JSON.stringify(expectedRevision===0?{state:next,expectedRevision}:{houseDelta:houseDelta(before,next),expectedRevision});
 if(new TextEncoder().encode(body).byteLength>4_000_000)throw new HouseWriteSizeError('House changes exceed the safe request size. Nothing was sent or saved; reduce the edit and retry explicitly.');
 return body;
}
