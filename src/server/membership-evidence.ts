import {AsyncLocalStorage} from 'node:async_hooks';
import {createHash} from 'node:crypto';

// Temporary, protected producer-only observation. Never persisted by the application.
// These opaque references select the previously reconciled reservations, not guests.
const targets=new Set(['39f2eac3307e','3aa0ba41b1d4','3acb2c641bf5','3f9359b1917e','45e0a4a288a0','4890dfce83ed','533b5ac85d08','5789b461266c','b50fd6fba103','d40fa8a7d9f4','ddd855b4f6f4','df86e3e08ea3','f6885596ff5c','fc12da0aff43','fdfe0c3c977f','1906a9612917','3b0fa284cac8','ce0e8c0a8966','fff3db432ba9']);
type Row=Record<string,unknown>;
type Capture={pages:unknown[];truncated:boolean;bytes:number;selection:ReadonlySet<string>};
const context=new AsyncLocalStorage<Capture>();
const rec=(v:unknown):Row|null=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Row:null;
const scalar=(v:unknown)=>typeof v==='string'||typeof v==='number'?String(v):null;
const id=(r:Row,keys:string[])=>keys.map(k=>scalar(r[k])).find(v=>v?.trim())?.trim()??null;
export const membershipReservationRef=(v:string)=>createHash('md5').update(v).digest('hex').slice(0,12);
const guestRef=(v:string)=>createHash('sha256').update('8335835769864192:guest:'+v).digest('hex').slice(0,24);
const statuses=new Set(['checked_in','checked_out','confirmed','canceled','cancelled','no_show','not_checked_in','in_house','reserved','unconfirmed']);
function field(r:Row,key:string,kind:'status'|'date'|'count'|'boolean'){
 if(!Object.prototype.hasOwnProperty.call(r,key))return{presence:'MISSING'};
 const v=r[key];if(v===null)return{presence:'NULL'};if(v==='')return{presence:'EMPTY'};
 if(kind==='status'&&typeof v==='string'){const n=v.toLowerCase().replaceAll(' ','_').replaceAll('-','_');if(statuses.has(n))return{presence:'VALUE',value:n};}
 if(kind==='date'&&typeof v==='string'&&/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(v)&&Number.isFinite(Date.parse(v)))return{presence:'VALUE',value:v};
 if(kind==='count'&&(typeof v==='number'||typeof v==='string'&&/^\d+$/.test(v))&&Number.isInteger(Number(v))&&Number(v)>=0&&Number(v)<=100000)return{presence:'VALUE',value:Number(v)};
 if(kind==='boolean'&&typeof v==='boolean')return{presence:'VALUE',value:v};
 return{presence:'UNRECOGNIZED'};
}
const statusKeys=['status','reservationStatus','guestStatus'];
const dateKeys=['startDate','endDate','checkIn','checkOut','guestCheckIn','guestCheckOut'];
const countKeys=['numberOfGuests','guestCount','guestsCount','totalGuests','adults','adultCount','numberOfAdults','children','childrenCount','numberOfChildren'];
function fields(r:Row){return Object.fromEntries([...statusKeys.map(k=>[k,field(r,k,'status')]),...dateKeys.map(k=>[k,field(r,k,'date')]),...countKeys.map(k=>[k,field(r,k,'count')])]);}
function row(r:Row){return{reservationRef:id(r,['reservationID','reservationId'])?membershipReservationRef(id(r,['reservationID','reservationId'])!):null,guestRef:id(r,['guestID','guestId','id'])?guestRef(id(r,['guestID','guestId','id'])!):null,fields:fields(r),identityFields:Object.fromEntries(['guestID','guestId','id'].map(k=>[k,Object.prototype.hasOwnProperty.call(r,k)?(scalar(r[k])?guestRef(String(r[k])):null):'MISSING']))};}
function container(v:unknown,present:boolean){
 if(!present)return{shape:'MISSING'};if(v===null)return{shape:'NULL'};
 if(Array.isArray(v))return{shape:'ARRAY',length:v.length,entries:v.slice(0,100).map((g,index)=>({index,...(rec(g)?row(rec(g)!):{shape:'INVALID'})}))};
 const r=rec(v);if(!r)return{shape:'INVALID'};
 const singleton=Boolean(id(r,['guestID','guestId','guestName','guestFirstName']));
 if(singleton)return{shape:'SINGLETON',entry:row(r)};
 const entries=Object.entries(r);return{shape:'DICTIONARY',length:entries.length,entries:entries.slice(0,100).map(([key,g])=>({keyRef:guestRef(key),...(rec(g)?row(rec(g)!):{shape:'INVALID'})}))};
}
/** Failures in instrumentation cannot change source execution or its outcome. */
export function observeMembership(endpoint:string,params:Row,payload:unknown,observedAt:string,origin:'PMS'|'OPERATIONAL'){
 const c=context.getStore();if(!c||!['getReservations','getReservation'].includes(endpoint)||String(params.propertyID)!=='8335835769864192')return;
 try{
  if(c.pages.length>=60){c.truncated=true;return;}
  const root=rec(payload)??{},data=rec(root.data)??{};
  const candidates=[payload,root.data,root.reservations,root.items,data.reservations,data.items,data.data];
  const batch=endpoint==='getReservation'?[rec(root.data)??root]:candidates.find(Array.isArray) as unknown[]|undefined;
  const selected=(batch??[]).flatMap(value=>{const r=rec(value);if(!r)return[];const identity=id(r,['reservationID','reservationId'])??(endpoint==='getReservation'?scalar(params.reservationID):null);if(!identity||!c.selection.has(membershipReservationRef(identity)))return[];return[{...row(r),reservationRef:membershipReservationRef(identity),guestList:container(r.guestList,Object.prototype.hasOwnProperty.call(r,'guestList')),guests:container(r.guests,Object.prototype.hasOwnProperty.call(r,'guests'))}];});
  const page={endpoint,origin,observedAt,pageNumber:field(params,'pageNumber','count'),pageSize:field(params,'pageSize','count'),datesQueryMode:Object.prototype.hasOwnProperty.call(params,'datesQueryMode')?params.datesQueryMode==='rooms'?'rooms':'OTHER':'MISSING',status:field(params,'status','status'),includeGuestsDetails:field(params,'includeGuestsDetails','boolean'),includeAllRooms:field(params,'includeAllRooms','boolean'),responseRows:batch?.length??null,success:field(root,'success','boolean'),pagination:{root:Object.fromEntries(['total','totalCount','count','pageNumber','pageSize','nextPage'].map(k=>[k,field(root,k,'count')])),data:Object.fromEntries(['total','totalCount','count','pageNumber','pageSize','nextPage'].map(k=>[k,field(data,k,'count')])),hasMore:field(root,'hasMore','boolean')},selected}; const bytes=Buffer.byteLength(JSON.stringify(page)); if(c.bytes+bytes>1_000_000){c.truncated=true;return;} c.bytes+=bytes;c.pages.push(page);
 }catch{c.truncated=true;}
}
export async function captureMembership<T>(run:()=>Promise<T>,selection:ReadonlySet<string>=targets){const state:Capture={pages:[],truncated:false,bytes:0,selection};const value=await context.run(state,run);return{value,evidence:{pages:state.pages,truncated:state.truncated}};}



