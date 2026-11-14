import {isDeepStrictEqual} from 'node:util';
import {houseDelta,applyHouseDelta} from './house-write';

export const FRONT_DESK_WRITER='SYSTEM · Front Desk controls';
export const FRONT_DESK_PROPERTY='8335835769864192';
type Row=Record<string,unknown>;
export type FrontDeskHouseDelta={caseUpserts:Row[];taskUpserts:Row[];auditAdditions:Row[]};
export type FrontDeskHouseReceipt={ok:true;requestId:string;propertyId:string;actor:string;expectedRevision:number;revision:number;fingerprint:string;committedAt:string;replayed:boolean};
export type FrontDeskHouseResult=FrontDeskHouseReceipt|{ok:false;conflict:true;currentRevision:number};
const object=(v:unknown):v is Row=>Boolean(v&&typeof v==='object'&&!Array.isArray(v));
const fail=()=>new Error('Invalid Front Desk House changes; nothing was submitted.');
const ids=(rows:unknown)=>Array.isArray(rows)?rows.map(row=>row.id):[];

/** Only the existing system producer can use this adapter. No generic House
 * fields, record deletion, audit replacement or caller-selected authority. */
export function frontDeskHouseDelta(before:unknown,next:unknown):FrontDeskHouseDelta{
 if(!object(before)||!object(next))throw fail();
 const delta=houseDelta(before,next);
 if(Object.keys(delta.fields).length||Object.keys(delta.collections).some(key=>!['guestCases','tasks','auditTrail'].includes(key)))throw fail();
 const output:FrontDeskHouseDelta={caseUpserts:[],taskUpserts:[],auditAdditions:[]};
 for(const [key,change]of Object.entries(delta.collections)){
  if(change.removeIds.length)throw fail();
  const prior=ids(before[key]),incoming=ids(next[key]),old=new Set(prior),added=incoming.filter(id=>!old.has(id));
  const expected=key==='tasks'?[...prior,...added]:[...added,...prior];
  if(!isDeepStrictEqual(incoming,expected))throw fail();
  if(key==='guestCases'){
   if(change.upsert.some(row=>typeof row.id!=='string'||!/^FD-AUTO-(LATE|NOSHOW|MOVE)-.{1,450}$/.test(row.id)))throw fail();
   output.caseUpserts=change.upsert;
  }else if(key==='tasks'){
   if(change.upsert.some(row=>typeof row.id!=='string'||!/^frontdesk-closing-source-\d{4}-\d{2}-\d{2}$/.test(row.id)))throw fail();
   output.taskUpserts=change.upsert;
  }else{
   if(change.upsert.some(row=>old.has(row.id)||row.type!=='FRONT_DESK_AUTOMATION'||row.actor!==FRONT_DESK_WRITER||row.source!=='HOUSE_OS'))throw fail();
   output.auditAdditions=change.upsert;
  }
 }
 if(!output.caseUpserts.length&&!output.taskUpserts.length&&!output.auditAdditions.length||Buffer.byteLength(JSON.stringify(output),'utf8')>2_000_000)throw fail();
 return output;
}

/** Local parity and isolated equivalence only; the managed RPC applies the same
 * record merge under the canonical House CAS lock and unchanged history guards. */
export function applyFrontDeskHouseDelta(before:Row,delta:FrontDeskHouseDelta):Row{
 const collections:Record<string,unknown>={};
 for(const [key,rows]of [['guestCases',delta.caseUpserts],['tasks',delta.taskUpserts],['auditTrail',delta.auditAdditions]] as const){
  if(!rows.length)continue;
  const old=new Set(ids(before[key])),added=rows.filter(row=>!old.has(row.id)).map(row=>row.id);
  collections[key]={upsert:rows,removeIds:[],...(key!=='tasks'&&added.length?{prependIds:added}:{})};
 }
 const next=applyHouseDelta(before,{fields:{},collections});
 frontDeskHouseDelta(before,next);return next;
}

export function validFrontDeskReceipt(value:unknown,requestId:string,revision:number):value is FrontDeskHouseReceipt{
 if(!object(value))return false;
 return value.ok===true&&value.requestId===requestId&&value.propertyId===FRONT_DESK_PROPERTY&&value.actor===FRONT_DESK_WRITER&&value.expectedRevision===revision&&value.revision===revision+1&&typeof value.fingerprint==='string'&&/^[a-f0-9]{64}$/.test(value.fingerprint)&&typeof value.committedAt==='string'&&Number.isFinite(Date.parse(value.committedAt))&&typeof value.replayed==='boolean';
}
