import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import type {CloudbedsGuestIntelligence,GuestSignal} from '@/server/cloudbeds-guest-intelligence';
import {readCanonicalDataMany} from '@/server/canonical-data';
import {readCloudbedsDobSnapshot,reconcileDobGuests,DOB_REFRESH_MS,type CloudbedsDobSnapshot} from '@/server/cloudbeds-dob-snapshot';
import {dobGuestKey,extractDobFromPayload} from '@/server/cloudbeds-dob';
import {dobPopulationFromToday,reconcileCurrentDobCoverage,reconcileCurrentDobProfiles,type DobPopulation} from '@/server/cloudbeds-dob-population';
import {terminalBirthdayStay} from '@/domain/booked-birthdays';

const propertyId=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';

/** Enrichment only: the existing current projection still owns membership.
 * Reuse an identity-bound saved DOB, never infer one from a name or renew its clock. */
function savedStayDobs(snapshot:CloudbedsDobSnapshot|null){
 const dobs=new Map<string,string|null>();
 for(const guest of snapshot?.birthdays.guests??[]){
  const key=dobGuestKey(guest),at=Date.parse(snapshot?.birthdays.observedAtByGuest?.[key]??'');
  if(!guest.guestID||!guest.reservationID||guest.reservationID==='unknown'||terminalBirthdayStay(guest.status)||snapshot?.birthdays.evidence?.[key]!=='DOB_PRESENT'||!Number.isFinite(at)||at>Date.now())continue;
  const dob=extractDobFromPayload({guestID:guest.guestID,birthDate:guest.birthDate},guest.guestID);
  if(!dob)continue;
  const stay=JSON.stringify([guest.reservationID,guest.guestID]);
  dobs.set(stay,dobs.has(stay)&&dobs.get(stay)!==dob?null:dob);
 }
 return dobs;
}

/** Reconcile reservation positions only when current saved profiles explicitly
 * bind the same guest ID to the same dated stay in multiple current bookings.
 * Missing profiles, names and room occupancy never establish a duplicate. */
function uniqueDobPopulation(today:CloudbedsTodaySnapshot|null,population:DobPopulation|null,profiles:GuestSignal[],guests:GuestSignal[],profileAsOf:string|null){
 const unchanged={population,duplicates:0};
 const at=Date.parse(profileAsOf??''),populationAt=Date.parse(population?.asOf??'');
 if(!today||!population?.authoritative||!Number.isFinite(at)||!Number.isFinite(populationAt)||at>Date.now()||Math.abs(at-populationAt)>DOB_REFRESH_MS)return unchanged;
 const stays=new Map(today.inHouse.map(stay=>[stay.reservationID,stay]));
 const links=new Map<string,Map<string,GuestSignal>>(),byReservation=new Map<string,Set<string>>();
 for(const profile of profiles){
  const stay=stays.get(profile.reservationID);
  if(!profile.guestID||!stay||!profile.checkIn||!profile.checkOut||!stay.checkIn||!stay.checkOut||
   !['checked_in','in_house','inhouse'].includes(profile.status.trim().toLowerCase().replace(/[ -]/g,'_'))||
   profile.checkIn.slice(0,10)!==stay.checkIn.slice(0,10)||profile.checkOut.slice(0,10)!==stay.checkOut.slice(0,10)||
   profile.checkIn.slice(0,10)>population.date||profile.checkOut.slice(0,10)<population.date)continue;
  const reservations=links.get(profile.guestID)??new Map<string,GuestSignal>();
  reservations.set(profile.reservationID,profile);links.set(profile.guestID,reservations);
  const ids=byReservation.get(profile.reservationID)??new Set<string>();ids.add(profile.guestID);byReservation.set(profile.reservationID,ids);
 }
 const current=reconcileCurrentDobProfiles(guests).filter(g=>stays.has(g.reservationID)&&(!g.checkIn||g.checkIn.slice(0,10)<=population.date));
 const selected=new Map(current.filter(g=>g.guestID).map(g=>[g.guestID!,g]));
 const matched=new Map<string,number>();for(const guest of current)matched.set(guest.reservationID,(matched.get(guest.reservationID)??0)+1);
 const removed=new Map<string,number>();let duplicates=0;
 for(const [id,reservations] of links){
  const selectedGuest=selected.get(id),rows=[...reservations.values()];
  if(rows.length<2||!selectedGuest||!reservations.has(selectedGuest.reservationID)||
   selectedGuest.checkIn?.slice(0,10)!==rows[0].checkIn?.slice(0,10)||selectedGuest.checkOut?.slice(0,10)!==rows[0].checkOut?.slice(0,10)||
   rows.some(g=>g.checkIn?.slice(0,10)!==rows[0].checkIn?.slice(0,10)||g.checkOut?.slice(0,10)!==rows[0].checkOut?.slice(0,10)||
    (byReservation.get(g.reservationID)?.size??0)>stays.get(g.reservationID)!.guestCount||
    (matched.get(g.reservationID)??0)>stays.get(g.reservationID)!.guestCount))continue;
  const repeated=rows.filter(g=>g.reservationID!==selectedGuest.reservationID);
  if(repeated.some(g=>stays.get(g.reservationID)!.guestCount-(removed.get(g.reservationID)??0)-1<(matched.get(g.reservationID)??0)))continue;
  for(const guest of repeated){removed.set(guest.reservationID,(removed.get(guest.reservationID)??0)+1);duplicates++;}
 }
 return duplicates?{population:{...population,expectedGuests:population.expectedGuests-duplicates,stays:population.stays.map(stay=>({...stay,guestCount:stay.guestCount-(removed.get(stay.reservationID)??0)}))},duplicates}:unchanged;
}

export function projectCurrentDobCoverage(today:CloudbedsTodaySnapshot|null,snapshot:CloudbedsDobSnapshot|null,profiles:GuestSignal[]=[],profileAsOf:string|null=null){
 const population=dobPopulationFromToday(today);
 const evidenceAt=snapshot?.roster.observedAt??snapshot?.lastAttemptAt;
 const profilesNewer=Boolean(profileAsOf&&(!evidenceAt||profileAsOf>=evidenceAt));
 const retained=reconcileCurrentDobProfiles(snapshot?.roster.guests??[]);
 const prior=new Map(retained.map(guest=>[dobGuestKey(guest),guest]));
 const current=profiles.filter(guest=>{const old=prior.get(dobGuestKey(guest));return(!old||!old.checkIn||!guest.checkIn||guest.checkIn>=old.checkIn)&&(!old||profilesNewer||!['checked_out','checkedout'].includes(guest.status.replaceAll('-','_').replaceAll(' ','_').toLowerCase()))}).map(guest=>!profilesNewer&&snapshot?.roster.evidence?.[dobGuestKey(guest)]==='DOB_ABSENT_CONFIRMED'?{...guest,birthDate:null}:guest);
 const evidence=Object.fromEntries(current.map(guest=>[dobGuestKey(guest),guest.birthDate?'DOB_PRESENT':'UNCONFIRMED'] as const));
 const reconciled=snapshot?reconcileDobGuests({prior:retained,current,evidence,populationComplete:false,date:snapshot.date,horizonEnd:snapshot.horizonEnd,mode:'ROSTER'}):current;
 const savedDobs=snapshot?.date===today?.date?savedStayDobs(snapshot):new Map<string,string|null>();
 const guests=reconciled.map(guest=>{
  const key=dobGuestKey(guest),withdrawn=snapshot?.roster.evidence?.[key]==='DOB_ABSENT_CONFIRMED'||snapshot?.roster.attemptEvidence?.[key]==='DOB_ABSENT_CONFIRMED';
  const dob=!guest.birthDate&&!withdrawn&&guest.guestID?savedDobs.get(JSON.stringify([guest.reservationID,guest.guestID])):null;
  return dob?{...guest,birthDate:dob}:guest;
 });
 const failed=snapshot?.status==='FAILED'||snapshot?.roster.attemptStatus==='FAILED';
 const membership=uniqueDobPopulation(today,population,profiles,guests,profileAsOf);
 const projection=reconcileCurrentDobCoverage({population:membership.population,guests,evidence:{...snapshot?.roster.evidence,...Object.fromEntries(guests.filter(guest=>guest.birthDate).map(guest=>[dobGuestKey(guest),'DOB_PRESENT'] as const))},source:snapshot?{status:failed?'UNAVAILABLE':snapshot.roster.attemptStatus==='COMPLETE'||snapshot.status==='COMPLETE'?snapshot.roster.quality.status:'PARTIAL',populationComplete:snapshot.roster.quality.populationComplete,observedPopulation:failed?null:snapshot.roster.quality.observedPopulation,lastAttemptAt:snapshot.lastAttemptAt,evidenceAsOf:evidenceAt}:undefined});
 projection.coverage.reservationGuestPositions=population?.expectedGuests;
 projection.coverage.duplicateGuestPositions=membership.duplicates;
 return projection;
}

/** Read-only projection used by every live DOB consumer. Never uses a stale
 * expectedPopulation or the profile-list length as the current denominator. */
export async function readCurrentDobCoverage(date:string){
 const [snapshot,documents]=await Promise.all([readCloudbedsDobSnapshot(date),readCanonicalDataMany<CloudbedsTodaySnapshot|CloudbedsGuestIntelligence>(['pms-today','guests-current-v5'],propertyId)]);
 const today=documents.get('pms-today')?.data as CloudbedsTodaySnapshot|undefined;
 const guests=documents.get('guests-current-v5')?.data as CloudbedsGuestIntelligence|undefined;
 return projectCurrentDobCoverage(today?.date===date?today:null,snapshot?.date===date?snapshot:null,guests?.date===date?guests.guests:[],documents.get('guests-current-v5')?.sync.syncedAt??null);
}
