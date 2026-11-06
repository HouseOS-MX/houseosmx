import {cloudbedsBudgetActive,cloudbedsEnrichmentAllowed} from './cloudbeds-request';
import {cloudbedsOperationalRequest,cloudbedsObservationTime,hasCloudbedsObservation} from './cloudbeds-operational-request';
import {birthdayDateWithinStay,type GuestSignal} from './cloudbeds-guest-intelligence';
import {dobGuestKey,type DobEvidence} from './cloudbeds-dob';
import {isCurrentDobGuest} from './cloudbeds-dob-population';

type Row=Record<string,unknown>;
const propertyID=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
const rec=(v:unknown):Row|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Row:null;
const text=(v:unknown)=>typeof v==='string'?v.trim():typeof v==='number'&&Number.isFinite(v)?String(v):'';
const values=(row:Row,keys:string[])=>keys.map(k=>text(row[k])).filter(Boolean);
const status=(v:string)=>v.toLowerCase().replaceAll('-','_').replaceAll(' ','_');
const negative=(state:string)=>['checked_out','checkedout','not_checked_in','cancelled','canceled','no_show'].includes(state);
export const birthdayMembershipKey=(g:GuestSignal)=>JSON.stringify([g.reservationID,dobGuestKey(g)]);

/** Accept only unambiguous, identity-bound individual status. Parent check-in
 * alone cannot prove that a companion is in-house. No DOB is read from detail. */
function individual(detail:Row,guest:GuestSignal):GuestSignal|null{
 const reservationIDs=values(detail,['reservationID','reservationId']);
 if(!reservationIDs.length||reservationIDs.some(id=>id!==guest.reservationID)||values(detail,['propertyID','propertyId']).some(id=>id!==propertyID))return null;
 const parents=values(detail,['status','reservationStatus']).map(status);
 if(!parents.length||new Set(parents).size!==1||!isCurrentDobGuest({status:parents[0]})&&!negative(parents[0]))return null;
 const matches:GuestSignal[]=[];
 for(const container of [detail.guestList,detail.guests]){
  const dictionary=rec(container);
  const entries:Array<[string|null,unknown]>=Array.isArray(container)?container.map(v=>[null,v]):dictionary?values(dictionary,['guestID','guestId']).length?[[null,dictionary]]:Object.entries(dictionary):[];
  for(const [key,value]of entries){const row=rec(value);if(!row)continue;const ids=values(row,['guestID','guestId']);
   if(!ids.includes(guest.guestID!)&&key!==guest.guestID)continue;
   if(ids.some(id=>id!==guest.guestID)||key!==null&&key!==guest.guestID||values(row,['reservationID','reservationId']).some(id=>id!==guest.reservationID))return null;
   const statuses=values(row,['status','guestStatus']).map(status);
   if(!statuses.length||new Set(statuses).size!==1||!isCurrentDobGuest({status:statuses[0]})&&!negative(statuses[0]))return null;
   const state=isCurrentDobGuest({status:parents[0]})?statuses[0]:parents[0];
   const start=values(row,['startDate','checkIn','guestCheckIn'])[0]??values(detail,['startDate','checkIn'])[0]??guest.checkIn;
   const end=values(row,['endDate','checkOut','guestCheckOut'])[0]??values(detail,['endDate','checkOut'])[0]??guest.checkOut;
   matches.push({...guest,status:state,checkIn:start,checkOut:end});
  }
 }
 const unique=new Map(matches.map(g=>[JSON.stringify([g.status,g.checkIn,g.checkOut]),g]));
 return unique.size===1?[...unique.values()][0]:null;
}

/** Optional scheduled work, bounded by the existing producer admission/deadline.
 * The shared observation cache coalesces/reuses DOB and roster detail reads,
 * including failed reads; no new cache, interval, scan or screen fetch exists. */
export async function confirmBirthdayMembership(guests:GuestSignal[],date:string,evidence:Record<string,DobEvidence>,verified:string[]){
 const known=new Set(verified),pending=new Map<string,GuestSignal[]>();
 const tomorrow=new Date(Date.parse(date+'T12:00:00Z')+86_400_000).toISOString().slice(0,10);
 for(const guest of guests){
  if(!guest.guestID||!guest.reservationID||guest.reservationID==='unknown'||!isCurrentDobGuest(guest)||known.has(birthdayMembershipKey(guest))||evidence[dobGuestKey(guest)]!=='DOB_PRESENT'||!birthdayDateWithinStay(guest.birthDate,guest.checkIn,guest.checkOut,date,tomorrow))continue;
  pending.set(guest.reservationID,[...(pending.get(guest.reservationID)??[]),guest]);
 }
 const patches=new Map<string,GuestSignal>(),observedAt:Record<string,string>={},unresolved=new Set([...pending.values()].flat().map(birthdayMembershipKey));
 if(cloudbedsBudgetActive())for(const [reservationID,candidates]of pending){
  const params={propertyID,reservationID,includeGuestRequirements:false};
  try{
   if(!hasCloudbedsObservation('getReservation',params)&&!cloudbedsEnrichmentAllowed('CURRENT'))continue;
   const payload=await cloudbedsOperationalRequest('getReservation',params,true),detail=rec(rec(payload)?.data),at=cloudbedsObservationTime(payload),age=Date.now()-Date.parse(at??'');
   if(!detail||!at||!Number.isFinite(age)||age<0||age>600_000)continue;
   for(const guest of candidates){const match=individual(detail,guest);if(!match)continue;const key=birthdayMembershipKey(guest);patches.set(key,match);observedAt[key]=at;unresolved.delete(key);if(isCurrentDobGuest(match))known.add(key);}
  }catch{/* Failed/denied/deferred observations remain unresolved; never a zero. */}
 }
 return{guests:guests.map(g=>patches.get(birthdayMembershipKey(g))??g),verified:[...known],observedAt,unresolved:[...unresolved]};
}
