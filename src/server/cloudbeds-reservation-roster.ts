import {cloudbedsOperationalRequest} from './cloudbeds-operational-request';
import {cloudbedsCollectionScope} from './cloudbeds-request';
import {isCurrentDobGuest} from './cloudbeds-dob-population';
import {supportingInvalidResponse,supportingRefreshFailed,supportingFailureFromError,retainSupportingFailures,captureSupportingRefresh,type SupportingFailureSummary} from './supporting-refresh-outcome';

type Row=Record<string,unknown>;
const propertyID=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
const rec=(v:unknown):Row|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Row:null;
const str=(r:Row,keys:string[])=>{for(const k of keys){if(typeof r[k]==='string'&&r[k].trim())return r[k].trim();if(typeof r[k]==='number'&&Number.isFinite(r[k]))return String(r[k]);}return null;};
const current=(r:Row)=>isCurrentDobGuest({status:str(r,['status','reservationStatus'])??'unknown'});
const request=(endpoint:string,params:Record<string,string|number|boolean>)=>cloudbedsOperationalRequest(endpoint,params,true,true);
function invalid(payload:unknown):never{supportingInvalidResponse('getReservations',payload);supportingRefreshFailed();throw new Error('Current reservation roster is incomplete or invalid.');}
function list(payload:unknown):Row[]{
 const root=rec(payload),data=rec(root?.data);let rows:unknown=null;
 if(root?.success===false)invalid(payload);
 for(const candidate of [payload,root?.data,root?.reservations,root?.items,data?.reservations,data?.items,data?.data])if(Array.isArray(candidate)){rows=candidate;break;}
 if(!Array.isArray(rows)||rows.some(row=>!rec(row)))invalid(payload);
 return rows as Row[];
}
/** Preserve companion identity, including explicit guest-ID dictionary keys.
 * Never turn a reservation primary name into a missing companion. */
export function reservationGuestRows(reservation:Row):Row[]{
 const id=str(reservation,['reservationID','reservationId']);if(!id)return[];
 let raw:Row[]=[];
 for(const container of [reservation.guestList,reservation.guests]){
  if(Array.isArray(container)){raw=container.filter(v=>rec(v)) as Row[];}
  else if(rec(container)){const row=container as Row;raw=str(row,['guestID','guestId','guestName','guestFirstName'])?[row]:Object.entries(row).flatMap(([key,value])=>rec(value)?[{guestID:key,...value as Row}]:[]);}
  if(raw.length)break;
 }
 return raw.map(row=>({...row,reservationID:id,status:current(reservation)?str(row,['status','guestStatus'])??str(reservation,['status','reservationStatus'])!:str(reservation,['status','reservationStatus'])??'unknown',startDate:str(row,['startDate','checkIn','guestCheckIn'])??str(reservation,['startDate','checkIn']),endDate:str(row,['endDate','checkOut','guestCheckOut'])??str(reservation,['endDate','checkOut'])}));
}
function count(r:Row){
 for(const key of ['numberOfGuests','guestCount'])if(r[key]!=null&&Number.isInteger(Number(r[key]))&&Number(r[key])>=0)return Number(r[key]);
 if(r.adults!=null||r.children!=null){const n=Number(r.adults??0)+Number(r.children??0);if(Number.isInteger(n)&&n>=0)return n;}
 return null;
}
const identified=(row:Row)=>{const name=str(row,['guestName','name','fullName'])||str(row,['guestFirstName','firstName','first_name']);return Boolean(str(row,['guestID','guestId','id'])&&name&&name!=='Guest');};
const unique=(rows:Row[])=>new Set(rows.map(row=>str(row,['guestID','guestId','id'])).filter(Boolean)).size;
export type ReservationRoster={rows:Row[];membershipComplete:boolean;reservationCount:number;pages:number};
async function collect():Promise<ReservationRoster>{
 const reservations=new Map<string,Row>();let pages=0;
 for(let pageNumber=1;pageNumber<=10;pageNumber++){
  const payload=await request('getReservations',{propertyID,status:'checked_in',includeGuestsDetails:true,includeAllRooms:true,pageNumber,pageSize:100});
  const batch=list(payload),before=reservations.size,root=rec(payload),data=rec(root?.data);pages=pageNumber;
  for(const row of batch){const id=str(row,['reservationID','reservationId']);if(!id||!str(row,['status','reservationStatus']))invalid(payload);const prior=reservations.get(id);reservations.set(id,prior?{...prior,...row,guestList:[...reservationGuestRows(prior),...reservationGuestRows(row)]}:row);}
  const totalValue=root?.total??root?.totalCount??data?.total??data?.totalCount;
  const total=totalValue==null?null:Number(totalValue),more=root?.hasMore===true||data?.hasMore===true||Boolean(root?.nextPage)||Boolean(data?.nextPage);
  if(total!==null&&(!Number.isInteger(total)||total<reservations.size))invalid(payload);
  const remaining=more||total!==null&&total>reservations.size;
  if(batch.length<100&&!remaining)break;
  if(pageNumber===10||reservations.size===before)invalid(payload);
 }
 const values=[...reservations.values()],result:Row[][]=[];let next=0,membershipComplete=true;
 await Promise.all(Array.from({length:Math.min(4,values.length)},async()=>{while(next<values.length){
  const index=next++,reservation=values[index];let rows=reservationGuestRows(reservation);
  if(!current(reservation)){if(!['checked_out','checkedout'].includes(String(reservation.status).toLowerCase().replaceAll('-','_').replaceAll(' ','_')))membershipComplete=false;result[index]=rows;continue;}
  const expected=count(reservation);let active=rows.filter(current);
  if(expected===null||unique(active)<expected){
   const payload=await request('getReservation',{propertyID,reservationID:str(reservation,['reservationID','reservationId'])!,includeGuestRequirements:false}),detail=rec(rec(payload)?.data);
   if(!detail||str(detail,['reservationID','reservationId'])!==null&&str(detail,['reservationID','reservationId'])!==str(reservation,['reservationID','reservationId'])){supportingInvalidResponse('getReservation',payload);supportingRefreshFailed();throw new Error('Reservation guest detail unavailable.');}
   rows=reservationGuestRows({...reservation,...detail,reservationID:reservation.reservationID??reservation.reservationId});active=rows.filter(current);
  }
  if(expected===null||unique(active)!==expected||active.some(row=>!identified(row)))membershipComplete=false;
  result[index]=rows;
 }}));
 return{rows:result.flat(),membershipComplete,reservationCount:values.filter(current).length,pages};
}
// Reuse only within one producer budget. No TTL extension or cross-interval cache.
const outcomes=new WeakMap<ReservationRoster,SupportingFailureSummary>();
const scopes=new WeakMap<object,Promise<ReservationRoster>>();
let pending:Promise<ReservationRoster>|null=null;
export async function getCloudbedsReservationRoster():Promise<ReservationRoster>{
 const scope=cloudbedsCollectionScope();let work=scope?scopes.get(scope):pending;const reused=Boolean(work);
 if(!work){work=captureSupportingRefresh(collect).then(result=>{outcomes.set(result.value,result);return result.value;});if(scope)scopes.set(scope,work);else{pending=work;void work.finally(()=>{if(pending===work)pending=null;}).catch(()=>{});}}
 try{const value=await work;const diagnostics=outcomes.get(value);if(diagnostics)retainSupportingFailures(diagnostics,reused?'COALESCED':undefined);return value;}catch(error){supportingRefreshFailed();const failures=supportingFailureFromError(error);if(failures)retainSupportingFailures(failures,reused?'COALESCED':undefined);throw error;}
}
