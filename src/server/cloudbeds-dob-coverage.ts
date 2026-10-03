import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import type {CloudbedsGuestIntelligence,GuestSignal} from '@/server/cloudbeds-guest-intelligence';
import {readCanonicalDataMany} from '@/server/canonical-data';
import {readCloudbedsDobSnapshot,reconcileDobGuests,type CloudbedsDobSnapshot} from '@/server/cloudbeds-dob-snapshot';
import {dobGuestKey} from '@/server/cloudbeds-dob';
import {dobPopulationFromToday,reconcileCurrentDobCoverage,reconcileCurrentDobProfiles} from '@/server/cloudbeds-dob-population';

const propertyId=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';

export function projectCurrentDobCoverage(today:CloudbedsTodaySnapshot|null,snapshot:CloudbedsDobSnapshot|null,profiles:GuestSignal[]=[],profileAsOf:string|null=null){
 const population=dobPopulationFromToday(today);
 const evidenceAt=snapshot?.roster.observedAt??snapshot?.lastAttemptAt;
 const profilesNewer=Boolean(profileAsOf&&(!evidenceAt||profileAsOf>=evidenceAt));
 const retained=reconcileCurrentDobProfiles(snapshot?.roster.guests??[]);
 const prior=new Map(retained.map(guest=>[dobGuestKey(guest),guest]));
 const current=profiles.filter(guest=>{const old=prior.get(dobGuestKey(guest));return(!old||!old.checkIn||!guest.checkIn||guest.checkIn>=old.checkIn)&&(!old||profilesNewer||!['checked_out','checkedout'].includes(guest.status.replaceAll('-','_').replaceAll(' ','_').toLowerCase()))}).map(guest=>!profilesNewer&&snapshot?.roster.evidence?.[dobGuestKey(guest)]==='DOB_ABSENT_CONFIRMED'?{...guest,birthDate:null}:guest);
 const evidence=Object.fromEntries(current.map(guest=>[dobGuestKey(guest),guest.birthDate?'DOB_PRESENT':'UNCONFIRMED'] as const));
 const guests=snapshot?reconcileDobGuests({prior:retained,current,evidence,populationComplete:false,date:snapshot.date,horizonEnd:snapshot.horizonEnd,mode:'ROSTER'}):current;
 const failed=snapshot?.status==='FAILED'||snapshot?.roster.attemptStatus==='FAILED';
 return reconcileCurrentDobCoverage({population,guests,evidence:{...snapshot?.roster.evidence,...Object.fromEntries(guests.filter(guest=>guest.birthDate).map(guest=>[dobGuestKey(guest),'DOB_PRESENT'] as const))},source:snapshot?{status:failed?'UNAVAILABLE':snapshot.roster.attemptStatus==='COMPLETE'||snapshot.status==='COMPLETE'?snapshot.roster.quality.status:'PARTIAL',populationComplete:snapshot.roster.quality.populationComplete,observedPopulation:failed?null:snapshot.roster.quality.observedPopulation,lastAttemptAt:snapshot.lastAttemptAt,evidenceAsOf:evidenceAt}:undefined});
}

/** Read-only projection used by every live DOB consumer. Never uses a stale
 * expectedPopulation or the profile-list length as the current denominator. */
export async function readCurrentDobCoverage(date:string){
 const [snapshot,documents]=await Promise.all([readCloudbedsDobSnapshot(date),readCanonicalDataMany<CloudbedsTodaySnapshot|CloudbedsGuestIntelligence>(['pms-today','guests-current-v5'],propertyId)]);
 const today=documents.get('pms-today')?.data as CloudbedsTodaySnapshot|undefined;
 const guests=documents.get('guests-current-v5')?.data as CloudbedsGuestIntelligence|undefined;
 return projectCurrentDobCoverage(today?.date===date?today:null,snapshot?.date===date?snapshot:null,guests?.date===date?guests.guests:[],documents.get('guests-current-v5')?.sync.syncedAt??null);
}
