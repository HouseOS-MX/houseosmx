type Row=Record<string,unknown>;
type CollectionChange={upsert:Row[];removeIds:string[];order?:string[]};
export type ToolsDelta={fields:Row;collections:Record<string,CollectionChange>};
const object=(value:unknown):value is Row=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
const safe=(key:string)=>!['__proto__','constructor','prototype'].includes(key);
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const id=(value:unknown):value is string=>typeof value==='string'&&value.length>0;
const records=(value:unknown):value is (Row&{id:string})[]=>Array.isArray(value)&&value.every(row=>object(row)&&id(row.id))&&new Set(value.map(row=>row.id)).size===value.length;
const invalid=()=>new Error('Invalid Tools changes. Nothing was saved; refresh and review the change.');
export class ToolsWriteSizeError extends Error{}

/** Encode intent relative to the accepted canonical revision, not an unsaved draft.
 * Unchanged records do not travel back through the function request-size limit. */
export function toolsDelta(before:unknown,next:unknown):ToolsDelta{
 if(!object(before)||!object(next)||Object.keys(before).some(key=>!(key in next)))throw invalid();
 const fields:Row={},collections:Record<string,CollectionChange>={};
 for(const [key,value] of Object.entries(next)){
  if(!safe(key))throw invalid();if(equal(before[key],value))continue;
  const previous=before[key]??[];
  if(records(previous)&&records(value)){
   const old=new Map(previous.map(row=>[row.id,row])),incoming=new Set(value.map(row=>row.id));
   const change:CollectionChange={upsert:value.filter(row=>!equal(old.get(row.id),row)),removeIds:previous.filter(row=>!incoming.has(row.id)).map(row=>row.id)};
   const order=value.map(row=>row.id);if(!equal(previous.map(row=>row.id),order))change.order=order;
   collections[key]=change;
  }else{if(value===undefined)throw invalid();fields[key]=value;}
 }
 return {fields,collections};
}

/** Apply once to the authorized projection at the expected revision. The existing
 * scoped merge and sharedToolsDenial still decide all write authority afterwards. */
export function applyToolsDelta(before:unknown,input:unknown):Row{
 if(!object(before)||!object(input)||Object.keys(input).sort().join(',')!=='collections,fields'||!object(input.fields)||!object(input.collections))throw invalid();
 let next={...before};
 for(const [key,value] of Object.entries(input.fields)){
  if(!safe(key)||key in input.collections||value===undefined)throw invalid();next={...next,[key]:value};
 }
 for(const [key,value] of Object.entries(input.collections)){
  if(!safe(key)||!object(value)||Object.keys(value).some(key=>!['upsert','removeIds','order'].includes(key))||!records(value.upsert)||!Array.isArray(value.removeIds)||!value.removeIds.every(id)||new Set(value.removeIds).size!==value.removeIds.length)throw invalid();
  const previous=before[key]??[];if(!records(previous))throw invalid();
  const old=new Map(previous.map(row=>[row.id,row])),removed=new Set(value.removeIds);
  if(value.removeIds.some(key=>!old.has(key))||value.upsert.some(row=>removed.has(row.id)))throw invalid();
  const changes=new Map(value.upsert.map(row=>[row.id,row]));
  let rows=previous.filter(row=>!removed.has(row.id)).map(row=>changes.get(row.id)??row);
  rows.push(...value.upsert.filter(row=>!old.has(row.id)));
  if(value.order!==undefined){
   if(!Array.isArray(value.order)||!value.order.every(id)||value.order.length!==rows.length||new Set(value.order).size!==rows.length)throw invalid();
   const byId=new Map(rows.map(row=>[row.id,row]));if(value.order.some(key=>!byId.has(key)))throw invalid();rows=value.order.map(key=>byId.get(key)!);
  }
  next={...next,[key]:rows};
 }
 return next;
}

/** One request, one revision, one atomic save. No chunk commits or retry queue. */
export function toolsWriteBody(before:unknown,next:unknown,expectedRevision:number){
 const body=JSON.stringify(expectedRevision===0?{state:next,expectedRevision}:{toolsDelta:toolsDelta(before,next),expectedRevision});
 if(new TextEncoder().encode(body).byteLength>4_000_000)throw new ToolsWriteSizeError('Tools changes exceed the safe request size. Nothing was sent or saved; reduce the edit and retry explicitly.');
 return body;
}
