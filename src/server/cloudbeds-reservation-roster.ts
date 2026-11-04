import {cloudbedsOperationalRequest,cloudbedsObservationTime} from './cloudbeds-operational-request';
import {cloudbedsCollectionScope} from './cloudbeds-request';
import {isCurrentDobGuest} from './cloudbeds-dob-population';
import {supportingInvalidResponse,supportingRefreshFailed,supportingFailureFromError,retainSupportingFailures,captureSupportingRefresh,type SupportingFailureSummary} from './supporting-refresh-outcome';

type Row=Record<string,unknown>;
// Internal provenance only: omitted individual status is not an observed check-in.
const explicitMembership=new WeakSet<Row>();
export const hasExplicitGuestMembership=(row:Row)=>explicitMembership.has(row);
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
 return raw.map(row=>{
  const individualStatus=str(row,['status','guestStatus']),parentCurrent=current(reservation);
  const projected={...row,reservationID:id,status:parentCurrent?individualStatus??str(reservation,['status','reservationStatus'])!:str(reservation,['status','reservationStatus'])??'unknown',startDate:str(row,['startDate','checkIn','guestCheckIn'])??str(reservation,['startDate','checkIn']),endDate:str(row,['endDate','checkOut','guestCheckOut'])??str(reservation,['endDate','checkOut'])};
  if(individualStatus||!parentCurrent)explicitMembership.add(projected);
  return projected;
 });
}
function count(r:Row){
 for(const key of ['numberOfGuests','guestCount'])if(r[key]!=null&&Number.isInteger(Number(r[key]))&&Number(r[key])>=0)return Number(r[key]);
 if(r.adults!=null||r.children!=null){const n=Number(r.adults??0)+Number(r.children??0);if(Number.isInteger(n)&&n>=0)return n;}
 return null;
}
const identified=(row:Row)=>{const name=str(row,['guestName','name','fullName'])||str(row,['guestFirstName','firstName','first_name']);return Boolean(str(row,['guestID','guestId','id'])&&name&&name!=='Guest');};
const unique=(rows:Row[])=>new Set(rows.map(row=>str(row,['guestID','guestId','id'])).filter(Boolean)).size;
const departed=(row:Row)=>['checked_out','checkedout'].includes((str(row,['status'])??'').toLowerCase().replaceAll('-','_').replaceAll(' ','_'));
const stayBoundary=(row:Row,key:string)=>{
 const value=str(row,[key]);if(!value)return null;
 const day=/^\d{4}-\d{2}-\d{2}$/.test(value),instant=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value),time=Date.parse(value);
 return (day||instant)&&Number.isFinite(time)&&(!day||new Date(time).toISOString().slice(0,10)===value)?{time,precision:day?'DAY':'INSTANT'}:null;
};
/** Resolve membership before either consumer filters active rows. Page/array order
 * is not observation time. Keep explicit departure unless a checked-in segment
 * starts after that departed segment and at/after its checkout boundary. */
function reconcileGuestRows(rows:Row[]):{rows:Row[];complete:boolean}{
 const groups=new Map<string,Row[]>(),unidentified:Row[]=[];let complete=true;
 for(const row of rows){const reservationID=str(row,['reservationID']),guestID=str(row,['guestID','guestId','id']);if(!reservationID||!guestID){unidentified.push(row);complete=false;continue;}const key=JSON.stringify([reservationID,guestID]);groups.set(key,[...(groups.get(key)??[]),row]);}
 const reconciled=[...groups.values()].map(copies=>{
  // Detail evidence must beat a parent status inherited by an earlier list row.
  // Keep all copies for DOB continuity; do not reinterpret old dates as departure.
  const observed=copies.filter(row=>explicitMembership.has(row));
  const membershipCopies=observed.length?observed:copies;
  const latest=(items:Row[])=>items.reduce((a,b)=>(stayBoundary(b,'startDate')?.time??-Infinity)>(stayBoundary(a,'startDate')?.time??-Infinity)?b:a);
  const active=membershipCopies.filter(current),exits=membershipCopies.filter(departed);let chosen=latest(membershipCopies);
  if(active.length&&exits.length){
   const subsequent=active.filter(row=>exits.every(exit=>{const start=stayBoundary(row,'startDate'),priorStart=stayBoundary(exit,'startDate'),end=stayBoundary(exit,'endDate');return start&&priorStart&&end&&start.precision===priorStart.precision&&start.precision===end.precision&&start.time>priorStart.time&&start.time>=end.time;}));
   if(subsequent.length)chosen=latest(subsequent);
   else{chosen=latest(exits);complete=false;}
  }else if(exits.length)chosen=latest(exits);
  else if(active.length)chosen=latest(active);
  if(membershipCopies.some(row=>!current(row)&&!departed(row)))complete=false;
  // Identity-bound DOB evidence survives; it must not restore an older status.
  const dob=str(chosen,['guestBirthDate','birthDate','dateOfBirth','dob'])??copies.map(row=>str(row,['guestBirthDate','birthDate','dateOfBirth','dob'])).find(Boolean);
  const result={...chosen,...(dob?{guestBirthDate:dob,birthDate:dob}:{})};
  if(explicitMembership.has(chosen))explicitMembership.add(result);
  return result;
 });
 return{rows:[...reconciled,...unidentified],complete};
}
export type ReservationRoster={rows:Row[];membershipComplete:boolean;reservationCount:number;pages:number;observedAt:string};
async function collect():Promise<ReservationRoster>{
 const reservations=new Map<string,Row>(),guestCopies=new Map<string,Row[]>();let pages=0,observedAt=new Date().toISOString();
 for(let pageNumber=1;pageNumber<=10;pageNumber++){
  const payload=await request('getReservations',{propertyID,status:'checked_in',includeGuestsDetails:true,includeAllRooms:true,pageNumber,pageSize:100});
  const at=cloudbedsObservationTime(payload);if(at&&at<observedAt)observedAt=at;
  const batch=list(payload),before=reservations.size,root=rec(payload),data=rec(root?.data);pages=pageNumber;
  for(const row of batch){const id=str(row,['reservationID','reservationId']);if(!id||!str(row,['status','reservationStatus']))invalid(payload);reservations.set(id,row);guestCopies.set(id,[...(guestCopies.get(id)??[]),...reservationGuestRows(row)]);}
  const totalValue=root?.total??root?.totalCount??data?.total??data?.totalCount;
  const total=totalValue==null?null:Number(totalValue),more=root?.hasMore===true||data?.hasMore===true||Boolean(root?.nextPage)||Boolean(data?.nextPage);
  if(total!==null&&(!Number.isInteger(total)||total<reservations.size))invalid(payload);
  const remaining=more||total!==null&&total>reservations.size;
  if(batch.length<100&&!remaining)break;
  if(pageNumber===10||reservations.size===before)invalid(payload);
 }
 const values=[...reservations.values()],result:Row[][]=[];let next=0,membershipComplete=true;
 await Promise.all(Array.from({length:Math.min(4,values.length)},async()=>{while(next<values.length){
  const index=next++,reservation=values[index],copies=guestCopies.get(str(reservation,['reservationID','reservationId'])!)!;let reconciled=reconcileGuestRows(copies),rows=reconciled.rows;
  if(!current(reservation)&&!rows.some(current)){if(!departed(reservation)||!reconciled.complete)membershipComplete=false;result[index]=rows;continue;}
  const expected=count(reservation);let active=rows.filter(current);
  // Conflicting status copies already identify the roster slots. A stale count
  // cannot justify replacing their departure evidence with another detail copy.
  if(expected===null||unique(active)<expected&&(reconciled.complete||unique(rows)<expected)){
   const payload=await request('getReservation',{propertyID,reservationID:str(reservation,['reservationID','reservationId'])!,includeGuestRequirements:false}),detail=rec(rec(payload)?.data);
   if(!detail||str(detail,['reservationID','reservationId'])!==null&&str(detail,['reservationID','reservationId'])!==str(reservation,['reservationID','reservationId'])){supportingInvalidResponse('getReservation',payload);supportingRefreshFailed();throw new Error('Reservation guest detail unavailable.');}
   reconciled=reconcileGuestRows([...copies,...reservationGuestRows({...reservation,...detail,reservationID:reservation.reservationID??reservation.reservationId})]);rows=reconciled.rows;active=rows.filter(current);
  }
  if(!reconciled.complete||expected===null||unique(active)!==expected||active.some(row=>!identified(row)))membershipComplete=false;
  result[index]=rows;
 }}));
 return{rows:result.flat(),membershipComplete,reservationCount:result.filter(rows=>rows.some(current)).length,pages,observedAt};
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
