import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import type {CloudbedsGuestIntelligence,GuestSignal} from '@/server/cloudbeds-guest-intelligence';
import {readCanonicalDataMany} from '@/server/canonical-data';
import {readCloudbedsDobSnapshot,reconcileDobGuests,DOB_REFRESH_MS,type CloudbedsDobSnapshot} from '@/server/cloudbeds-dob-snapshot';
import {dobGuestKey,extractDobFromPayload} from '@/server/cloudbeds-dob';
import {isCurrentDobGuest,dobPopulationFromToday,reconcileCurrentDobCoverage,reconcileCurrentDobProfiles,type DobPopulation} from '@/server/cloudbeds-dob-population';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {terminalBirthdayStay} from '@/domain/booked-birthdays';
import {companionKey} from './shared-dob-capture';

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

// Only resolve an overfull stay when two current reads agree on every identity.
// Keep all historical rows in storage. Never infer identity from a name or DOB.
function currentStayEvidence(today:CloudbedsTodaySnapshot|null,population:DobPopulation|null,snapshot:CloudbedsDobSnapshot|null,profiles:GuestSignal[],profileAsOf:string|null,retained:GuestSignal[]){
 if(!today||!population?.authoritative||!snapshot||snapshot.date!==today.date||snapshot.status==='FAILED'||snapshot.roster.attemptStatus==='FAILED')return retained;
 const {roster}=snapshot;
 const now=Date.now();
 const fresh=(at?:string|null)=>Boolean(at&&now>=Date.parse(at)&&now-Date.parse(at)<=DOB_REFRESH_MS);
 if(!fresh(profileAsOf)||!fresh(today.asOf)||!fresh(roster.observedAt))return retained;
 const ignored=new Set<GuestSignal>();
 for(const stay of today.inHouse){
  const rows=retained.filter(g=>g.reservationID===stay.reservationID);
  if(stay.guestCount<1||rows.length<=stay.guestCount||!stay.checkIn||!stay.checkOut)continue;
  const live=profiles.filter(g=>g.reservationID===stay.reservationID);
  const exact=(g:GuestSignal)=>isCurrentDobGuest(g)&&g.guestID&&g.checkIn?.slice(0,10)===stay.checkIn?.slice(0,10)&&g.checkOut?.slice(0,10)===stay.checkOut?.slice(0,10);
  if(live.length!==stay.guestCount||new Set(live.map(dobGuestKey)).size!==stay.guestCount)continue;
  const confirmed=live.every(g=>{
   const key=dobGuestKey(g),proof=roster.attemptEvidence?.[key];
   return exact(g)&&profiles.filter(p=>p.guestID===g.guestID).length===1&&rows.some(r=>exact(r)&&r.guestID===g.guestID)&&
    (proof==='DOB_PRESENT'||proof==='DOB_ABSENT_CONFIRMED')&&fresh(roster.observedAtByGuest?.[key])&&
    !roster.departedGuestKeys?.includes(key)&&!roster.excludedMembershipGuestKeys?.includes(JSON.stringify([stay.reservationID,key]));
  });
  const extras=rows.filter(r=>!live.some(g=>g.guestID===r.guestID));
  if(!confirmed||extras.some(g=>{
   const key=dobGuestKey(g);
   return !g.guestID||roster.attemptEvidence?.[key]!==undefined||fresh(roster.attemptedAtByGuest?.[key])||
    fresh(roster.observedAtByGuest?.[key])||roster.verifiedMembershipGuestKeys?.includes(JSON.stringify([stay.reservationID,key]));
  }))continue;
  for(const row of extras)ignored.add(row);
 }
 return retained.filter(g=>!ignored.has(g));
}

export function projectCurrentDobCoverage(today:CloudbedsTodaySnapshot|null,snapshot:CloudbedsDobSnapshot|null,profiles:GuestSignal[]=[],profileAsOf:string|null=null){
 const population=dobPopulationFromToday(today);
 const evidenceAt=snapshot?.roster.observedAt??snapshot?.lastAttemptAt;
 const profilesNewer=Boolean(profileAsOf&&(!evidenceAt||profileAsOf>=evidenceAt));
 const retained=currentStayEvidence(today,population,snapshot,profiles,profileAsOf,reconcileCurrentDobProfiles(snapshot?.roster.guests??[]));
 const prior=new Map(retained.map(guest=>[dobGuestKey(guest),guest]));
 const current=profiles.filter(guest=>{const old=prior.get(dobGuestKey(guest));return(!old||!old.checkIn||!guest.checkIn||guest.checkIn>=old.checkIn)&&(!old||profilesNewer||!['checked_out','checkedout'].includes(guest.status.replaceAll('-','_').replaceAll(' ','_').toLowerCase()))}).map(guest=>!profilesNewer&&snapshot?.roster.evidence?.[dobGuestKey(guest)]==='DOB_ABSENT_CONFIRMED'?{...guest,birthDate:null}:guest);
 const evidence=Object.fromEntries(current.map(guest=>[dobGuestKey(guest),guest.birthDate?'DOB_PRESENT':'UNCONFIRMED'] as const));
 const reconciled=snapshot?reconcileDobGuests({prior:retained,current,evidence,populationComplete:false,date:snapshot.date,horizonEnd:snapshot.horizonEnd,mode:'ROSTER'}):current;
 const savedDobs=snapshot?.date===today?.date?savedStayDobs(snapshot):new Map<string,string|null>();
 const companions=new Map(snapshot?.companionDobs?.filter(c=>c.date===today?.date&&c.guestID&&c.evidence!=='UNCONFIRMED').map(c=>[companionKey(c),c]));
 const guests=reconciled.map(guest=>{
  const key=dobGuestKey(guest),withdrawn=snapshot?.roster.evidence?.[key]==='DOB_ABSENT_CONFIRMED'||snapshot?.roster.attemptEvidence?.[key]==='DOB_ABSENT_CONFIRMED';
  const companion=companions.get(companionKey(guest));
  if(companion&&!withdrawn&&(!guest.birthDate||!profilesNewer))return {...guest,birthDate:companion.birthDate};
  const dob=!guest.birthDate&&!withdrawn&&guest.guestID?savedDobs.get(JSON.stringify([guest.reservationID,guest.guestID])):null;
  return dob?{...guest,birthDate:dob}:guest;
 });
 const failed=snapshot?.status==='FAILED'||snapshot?.roster.attemptStatus==='FAILED';
 const membership=uniqueDobPopulation(today,population,profiles,guests,profileAsOf);
 const projection=reconcileCurrentDobCoverage({population:membership.population,guests,evidence:{...snapshot?.roster.evidence,...Object.fromEntries(guests.filter(guest=>guest.birthDate).map(guest=>[dobGuestKey(guest),'DOB_PRESENT'] as const))},source:snapshot?{status:failed?'UNAVAILABLE':snapshot.roster.attemptStatus==='COMPLETE'||snapshot.status==='COMPLETE'?snapshot.roster.quality.status:'PARTIAL',populationComplete:snapshot.roster.quality.populationComplete,observedPopulation:failed?null:snapshot.roster.quality.observedPopulation,lastAttemptAt:snapshot.lastAttemptAt,evidenceAsOf:evidenceAt}:undefined});
 projection.coverage.reservationGuestPositions=population?.expectedGuests;
 projection.coverage.duplicateGuestPositions=membership.duplicates;
 const emptyTodayAsOf=verifiedEmptyBirthdayAt(today,snapshot,profiles,profileAsOf,projection);
 return {...projection,emptyTodayAsOf};
}

// A wider scan may include past stays. Only the exact current roster can
// independently prove zero today. Never renew a DOB or infer tomorrow's count.
function verifiedEmptyBirthdayAt(today:CloudbedsTodaySnapshot|null,snapshot:CloudbedsDobSnapshot|null,profiles:GuestSignal[],profileAsOf:string|null,projection:ReturnType<typeof reconcileCurrentDobCoverage>){
 const check=snapshot?.todayCheck,c=projection.coverage;
 if(!today||today.property?.id!==propertyId||!snapshot||snapshot.date!==today.date||check?.date!==today.date||
    check.scope!=='VERIFIED_CURRENT_GUESTS'||check.status==='FAILED'||!snapshot.refreshSucceeded||snapshot.status==='FAILED'||
    c.sourceStatus==='UNAVAILABLE'||c.dobCoverageStatus!=='AVAILABLE'||!c.birthdayAlertsComplete||!c.expectedGuests||
    check.birthdays?.length||check.upcomingBirthdays?.some(g=>g.birthdayInDays===0))return;
 const now=Date.now(),roster=snapshot.roster;
 const stamps=[today.asOf,profileAsOf,check.lastAttemptAt,roster.observedAt];
 const stays=new Map(today.inHouse.map(s=>[s.reservationID,s]));
 const active=profiles.filter(isCurrentDobGuest);
 const current=new Map(active.map(g=>[g.guestID,g]));
 if(current.size!==active.length||current.size!==c.expectedGuests)return;
 const saved=new Map(roster.guests.map(g=>[g.guestID,g]));
 const members=new Set<string>();
 for(const guest of projection.guests){
  const id=guest.guestID,key=dobGuestKey(guest),stay=stays.get(guest.reservationID),profile=current.get(id),row=saved.get(id);
  if(!id||members.has(id)||!stay||!profile||!row||profile.reservationID!==stay.reservationID||row.reservationID!==stay.reservationID||
     !stay.checkIn||!stay.checkOut||profile.checkIn?.slice(0,10)!==stay.checkIn.slice(0,10)||profile.checkOut?.slice(0,10)!==stay.checkOut.slice(0,10)||
     stay.checkIn.slice(0,10)>today.date||stay.checkOut.slice(0,10)<today.date||
     roster.departedGuestKeys?.includes(key)||roster.excludedMembershipGuestKeys?.includes(JSON.stringify([stay.reservationID,key]))||
     roster.evidence?.[key]!=='DOB_PRESENT'||roster.attemptEvidence?.[key]==='DOB_ABSENT_CONFIRMED')return;
  const dob=extractDobFromPayload({guestID:id,birthDate:row.birthDate},id);
  if(!dob||dob!==guest.birthDate||profile.birthDate&&profile.birthDate!==dob||dob>today.date||dob.slice(5)===today.date.slice(5))return;
  stamps.push(roster.observedAtByGuest?.[key]);
  members.add(id);
 }
 const times=stamps.map(at=>Date.parse(at??''));
 if(members.size!==c.expectedGuests||times.some(at=>!Number.isFinite(at)||at>now||now-at>DOB_REFRESH_MS))return;
 const oldest=new Date(Math.min(...times)).toISOString();
 if(birthdayCalendarDate(oldest)===today.date)return oldest;
}

/** Read-only projection used by every live DOB consumer. Never uses a stale
 * expectedPopulation or the profile-list length as the current denominator. */
export async function readCurrentDobCoverage(date:string){
 const [snapshot,documents]=await Promise.all([readCloudbedsDobSnapshot(date),readCanonicalDataMany<CloudbedsTodaySnapshot|CloudbedsGuestIntelligence>(['pms-today','guests-current-v5'],propertyId)]);
 const today=documents.get('pms-today')?.data as CloudbedsTodaySnapshot|undefined;
 const guests=documents.get('guests-current-v5')?.data as CloudbedsGuestIntelligence|undefined;
 return projectCurrentDobCoverage(today?.date===date?today:null,snapshot?.date===date?snapshot:null,guests?.date===date?guests.guests:[],documents.get('guests-current-v5')?.sync.syncedAt??null);
}
