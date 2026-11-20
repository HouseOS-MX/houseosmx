import {cloudbedsOperationalRequest} from './cloudbeds-operational-request';
import {reservationGuestRows} from './cloudbeds-reservation-roster';
import {dobGuestKey} from './cloudbeds-dob';

export const CLOSED_GUEST_CAPTURE={mode:'closed-guest-population-2026-11-19',propertyId:'8335835769864192',date:'2026-11-19',pageSize:100,maxRequests:10,minimumPageGapMs:500} as const;
type Row=Record<string,unknown>;
const rec=(v:unknown):Row|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Row:null;
const str=(r:Row,keys:string[])=>{for(const k of keys){const v=r[k];if(typeof v==='string'&&v.trim())return v.trim();if(typeof v==='number'&&Number.isSafeInteger(v))return String(v);}return null;};
const status=(v:string|null)=>{const n=(v??'unknown').toLowerCase().replace(/[ -]/g,'_');return ['checked_in','in_house','inhouse'].includes(n)?'IN_HOUSE':['checked_out','checkedout'].includes(n)?'CHECKED_OUT':['cancelled','canceled'].includes(n)?'CANCELLED':n==='no_show'?'NO_SHOW':['not_checked_in','confirmed','not_confirmed'].includes(n)?'NOT_CHECKED_IN':'UNKNOWN';};
const count=(r:Row)=>{for(const k of ['numberOfGuests','guestCount'])if(r[k]!==undefined){const raw=r[k];if(typeof raw!=='number'&&(typeof raw!=='string'||!/^\d+$/.test(raw)))return null;const n=Number(raw);return Number.isSafeInteger(n)&&n>=0?n:null;}return null;};
const startFields=['checkedInAt','actualCheckIn','actualCheckInDate','guestCheckedInAt','actualCheckInTime','guestCheckInTime'] as const;
const endFields=['checkedOutAt','actualCheckOut','actualCheckOutDate','guestCheckedOutAt','actualCheckOutTime','guestCheckOutTime'] as const;
function instant(r:Row,keys:readonly string[]){const values=keys.filter(k=>r[k]!=null).map(k=>r[k]);if(!values.length)return{value:null,malformed:false};const times=values.map(v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(v)?Date.parse(v):NaN);return times.some(t=>!Number.isFinite(t))||new Set(times).size!==1?{value:null,malformed:true}:{value:times[0],malformed:false};}
function guests(r:Row){for(const v of [r.guestList,r.guests]){const list=Array.isArray(v)?v:rec(v)?str(v as Row,['guestID','guestId','guestName','guestFirstName'])?[v]:Object.values(v as Row):[];if(list.length)return{rows:list.filter(x=>rec(x)) as Row[],malformed:list.filter(x=>!rec(x)).length};}return{rows:[],malformed:0};}
function page(value:unknown){
 const root=rec(value),data=rec(root?.data);if(!root||root.success===false)throw Error('MALFORMED_PAGE');
 const list=[root.data,root.reservations,root.items,data?.reservations,data?.items,data?.data].find(Array.isArray);
 if(!Array.isArray(list)||list.length>100||list.some(r=>!rec(r)))throw Error('MALFORMED_PAGE');
 const property=str(root,['propertyID','propertyId'])??(data?str(data,['propertyID','propertyId']):null);
 if(property&&property!==CLOSED_GUEST_CAPTURE.propertyId)throw Error('PROPERTY_MISMATCH');
 const rawTotal=root.total??root.totalCount??data?.total??data?.totalCount,total=rawTotal==null?null:Number(rawTotal);
 if(total!==null&&(!Number.isSafeInteger(total)||total<0))throw Error('MALFORMED_PAGINATION');
 const more=root.hasMore??data?.hasMore,next=root.nextPage??data?.nextPage;
 if(more!==undefined&&typeof more!=='boolean')throw Error('MALFORMED_PAGINATION');
 return{rows:list as Row[],total,more:more===true||next!==undefined&&next!==null&&next!==false&&next!==''};
}

/** Read-only fixed-date diagnostic. Provider objects and identifiers remain in
 * this request's memory. Output is a fixed aggregate schema, never raw fields.
 * Timestamp aliases below are observations to review, NOT a certified contract
 * of actual presence. Thus even a populated payload does not mint a denominator. */
export async function captureClosedGuestPopulation(){
 const {propertyId,date,pageSize,maxRequests}=CLOSED_GUEST_CAPTURE,startedAt=new Date().toISOString();
 let attempted=0,completed=0,complete=false,issue:string|null=null,total:number|null=null,duplicateReservationRows=0;
 const reservations=new Map<string,Row>();
 try{for(let n=1;n<=maxRequests;n++){
  if(n>1)await new Promise(resolve=>setTimeout(resolve,CLOSED_GUEST_CAPTURE.minimumPageGapMs));
  attempted++;
  const response=await cloudbedsOperationalRequest('getReservations',{propertyID:propertyId,checkInTo:date,checkOutFrom:date,includeGuestsDetails:true,includeAllRooms:true,datesQueryMode:'rooms',pageNumber:n,pageSize},false,false,true);
  completed++;const p=page(response),before=reservations.size;
  if(total!==null&&p.total!==null&&total!==p.total)throw Error('CONCURRENT_SOURCE_CHANGE');if(p.total!==null)total=p.total;
  for(const r of p.rows){const id=str(r,['reservationID','reservationId']);if(!id)throw Error('MISSING_RESERVATION_ID');const property=str(r,['propertyID','propertyId']);if(property&&property!==propertyId)throw Error('PROPERTY_MISMATCH');const old=reservations.get(id);if(old){duplicateReservationRows++;if(JSON.stringify(old)!==JSON.stringify(r))throw Error('CONCURRENT_SOURCE_CHANGE');}else reservations.set(id,r);}
  if(total!==null&&reservations.size>total)throw Error('MALFORMED_PAGINATION');
  const remaining=p.more||total!==null&&reservations.size<total;
  if(!remaining&&(total===reservations.size||p.rows.length<pageSize)){complete=true;break;}
  if(reservations.size===before)throw Error('PAGINATION_NO_PROGRESS');
  if(n===maxRequests)issue='REQUEST_LIMIT_REACHED';
 }}catch(error){const known=['MALFORMED_PAGE','MALFORMED_PAGINATION','PROPERTY_MISMATCH','CONCURRENT_SOURCE_CHANGE','MISSING_RESERVATION_ID','PAGINATION_NO_PROGRESS'];const e=error as {message?:string;httpStatus?:number};issue=known.includes(e.message??'')?e.message!:e.httpStatus===429?'RATE_LIMITED':e.httpStatus===401||e.httpStatus===403?'AUTHORIZATION_REJECTED':e.httpStatus?'UPSTREAM_REJECTED':'SOURCE_READ_FAILED';}
 const counts={reservationRows:reservations.size,duplicateReservationRows,excludedCancelledReservations:0,excludedNoShowReservations:0,guestRows:0,explicitGuestIDRows:0,missingGuestIDRows:0,duplicateSameStayRows:0,repeatedIDsAcrossReservations:0,unresolvedReservationPositions:0,unknownReservationCounts:0,overfullReservations:0,malformedGuestRows:0,missingIndividualStatus:0,plannedOverlapCandidates:0,missingPlannedBounds:0,actualTimedOverlapCandidates:0,actualTimedAbsenceCandidates:0,missingActualTiming:0,invalidOrConflictingActualTiming:0,conflictingStatusCopies:0};
 const statuses:Record<string,number>={IN_HOUSE:0,CHECKED_OUT:0,CANCELLED:0,NO_SHOW:0,NOT_CHECKED_IN:0,UNKNOWN:0},fields=Object.fromEntries([...startFields,...endFields].map(k=>[k,0]));
 const people=new Map<string,{reservations:Set<string>}>(),memberships=new Map<string,Set<string>>();
 const dayStart=Date.parse(`${date}T00:00:00-06:00`),dayEnd=dayStart+86_400_000;
 for(const [reservationId,r] of reservations){
  const parent=status(str(r,['status','reservationStatus']));if(parent==='CANCELLED'){counts.excludedCancelledReservations++;continue;}if(parent==='NO_SHOW'){counts.excludedNoShowReservations++;continue;}
  const raw=guests(r),projected=reservationGuestRows(r);counts.malformedGuestRows+=raw.malformed;
  const ids=new Set(projected.map(g=>str(g,['guestID','guestId'])).filter(Boolean)),expected=count(r);
  if(expected===null)counts.unknownReservationCounts++;else if(ids.size>expected)counts.overfullReservations++;else counts.unresolvedReservationPositions+=expected-ids.size;
  for(let i=0;i<projected.length;i++){
   const g=projected[i],original=raw.rows[i]??{};counts.guestRows++;
   const individual=str(original,['status','guestStatus']),s=status(individual);statuses[s]++;if(!individual)counts.missingIndividualStatus++;
   const id=str(g,['guestID','guestId']);if(!id)counts.missingGuestIDRows++;
   else{counts.explicitGuestIDRows++;const key=dobGuestKey({guestID:id,reservationID:reservationId,guestName:''}),membership=JSON.stringify([reservationId,key]);if(memberships.has(membership))counts.duplicateSameStayRows++;const copies=memberships.get(membership)??new Set<string>();copies.add(s);memberships.set(membership,copies);const person=people.get(key)??{reservations:new Set<string>()};person.reservations.add(reservationId);people.set(key,person);}
   const from=str(g,['startDate']),until=str(g,['endDate']);if(!from||!until)counts.missingPlannedBounds++;else if(from.slice(0,10)<=date&&until.slice(0,10)>=date)counts.plannedOverlapCandidates++;
   for(const k of Object.keys(fields))if(original[k]!=null)fields[k]++;
   const start=instant(original,startFields),end=instant(original,endFields);
   if(start.malformed||end.malformed||start.value!==null&&end.value!==null&&end.value<=start.value)counts.invalidOrConflictingActualTiming++;
   else if(start.value===null||end.value===null)counts.missingActualTiming++;
   else if(start.value<dayEnd&&end.value>dayStart)counts.actualTimedOverlapCandidates++;else counts.actualTimedAbsenceCandidates++;
  }
 }
 for(const p of people.values())if(p.reservations.size>1)counts.repeatedIDsAcrossReservations++;for(const copies of memberships.values())if(copies.size>1)counts.conflictingStatusCopies++;
 const gaps=new Set<string>(['WHOLE_DAY_MEMBERSHIP_NOT_CERTIFIED']);
 if(!complete)gaps.add('PAGINATION_INCOMPLETE');if(counts.missingGuestIDRows||counts.unresolvedReservationPositions||counts.unknownReservationCounts||counts.malformedGuestRows)gaps.add('IDENTITY_OR_COMPANION_COVERAGE_INCOMPLETE');if(counts.overfullReservations||counts.conflictingStatusCopies)gaps.add('CONFLICTING_IDENTITY_OR_MEMBERSHIP');if(counts.missingIndividualStatus)gaps.add('INDIVIDUAL_STATUS_MISSING');
 gaps.add(counts.guestRows&&counts.missingActualTiming===counts.guestRows?'RECOGNIZED_ACTUAL_MEMBERSHIP_TIMESTAMPS_ABSENT':'ACTUAL_MEMBERSHIP_FIELD_SEMANTICS_UNVERIFIED');if(counts.invalidOrConflictingActualTiming)gaps.add('ACTUAL_MEMBERSHIP_TIMESTAMPS_INVALID_OR_CONFLICTING');
 return{ok:complete,mode:CLOSED_GUEST_CAPTURE.mode,propertyId,date,startedAt,observedAt:new Date().toISOString(),requests:{listCallsAttempted:attempted,returnedPages:completed,maxListCallsAllowed:maxRequests,automaticRetries:0},pagination:{complete,issue,reportedReservations:total},counts,individualStatusCounts:statuses,observedTimingFieldCounts:fields,explicitUniqueGuestIDs:people.size,exactUniqueGuests:null,assessment:'UNKNOWN' as const,gaps:[...gaps],identityBasis:'Existing DOB explicit guest-ID keys; no reservation/name fallback. Unique IDs alone do not certify physical presence.',membershipBasis:'Planned overlap and unvalidated actual-time aliases are diagnostic candidates only; no denominator established.'};
}
