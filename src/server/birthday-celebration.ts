import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {BIRTHDAY_CONFIRMATION_MS} from '@/domain/birthday-source';
import {birthdayMomentForGuest} from '@/domain/birthday-activation-source';
import {birthdayPlanningKey} from '@/domain/guest-moment-list';
import {calendarDay,celebrationKey,unavailableCelebrations,type BirthdayCelebrationProjection} from '@/domain/birthday-celebration';
import {guestMomentIsTerminal,type GuestMomentRecord,type GuestMomentState} from '@/domain/guest-moments';
import {readCanonicalData} from './canonical-data';
import {readCloudbedsDobSnapshot} from './cloudbeds-dob-snapshot';
import {dobGuestKey} from './cloudbeds-dob';
import {BIRTHDAY_HORIZON_DAYS,birthdayDateWithinStay} from './cloudbeds-guest-intelligence';
import type {CloudbedsTodaySnapshot} from './cloudbeds';
import {readGuestMoments} from './guest-moment-store';
const propertyId=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
const active=(value:string)=>(value||'').toLowerCase().replace(/[ -]/g,'_')==='checked_in';
/** Only saved, exact-identity positives. Never starts a producer or changes the original birthday. */
export async function readBirthdayCelebrations(state?:GuestMomentState,now=new Date()):Promise<BirthdayCelebrationProjection>{
 const date=birthdayCalendarDate(now.toISOString()),unknown=unavailableCelebrations(date),fresh=(at:string|undefined|null)=>Boolean(at&&Number.isFinite(Date.parse(at))&&now.getTime()-Date.parse(at)>=0&&now.getTime()-Date.parse(at)<=BIRTHDAY_CONFIRMATION_MS);
 const [snapshot,membership,moments]=await Promise.all([readCloudbedsDobSnapshot(date),readCanonicalData<CloudbedsTodaySnapshot>('pms-today',propertyId),state?Promise.resolve({state}):readGuestMoments()]);
 if(!snapshot||snapshot.date!==date||snapshot.status==='FAILED'||snapshot.todayCheck?.status==='FAILED'||membership?.data.property.id!==propertyId||membership.data.date!==date||!fresh(membership.sync.syncedAt))return unknown;
 const verified=new Set(snapshot.roster.verifiedMembershipGuestKeys??[]),originals=Object.values(moments.state).filter(r=>!r.celebrationForKey),candidates:BirthdayCelebrationProjection['candidates']=[];
 const yesterday=new Date(Date.parse(date+'T12:00:00Z')-86400000).toISOString().slice(0,10);
 for(const guest of snapshot.roster.guests){
  const id=dobGuestKey(guest),stay=membership.data.inHouse.find(s=>s.reservationID===guest.reservationID&&active(s.status)),at=snapshot.roster.observedAtByGuest?.[id];
  if(!guest.guestID||!guest.reservationID||!guest.guestName||!stay||!verified.has(JSON.stringify([guest.reservationID,id]))||snapshot.roster.evidence?.[id]!=='DOB_PRESENT'||snapshot.roster.attemptEvidence?.[id]==='DOB_ABSENT_CONFIRMED'||!fresh(at))continue;
  const checkIn=stay.checkIn?.slice(0,10),checkOut=stay.checkOut?.slice(0,10);
  if(!checkIn||!checkOut||!calendarDay(checkIn)||!calendarDay(checkOut)||checkIn>date||checkOut<date)continue;
  const birthdayDate=birthdayDateWithinStay(guest.birthDate,checkIn,checkOut,checkIn,yesterday);
  if(!birthdayDate)continue;
  const row={...guest,status:'checked_in',checkIn,checkOut,birthdayDate},match=birthdayMomentForGuest(row,originals);
  if(match.ambiguous||match.record?.personalizationRetention==='DO_NOT_RETAIN'||match.record?.status==='PREFERS_NO_ATTENTION')continue;
  const parentKey=birthdayPlanningKey(row,originals),child=moments.state[celebrationKey(parentKey)];
  if(child?.personalizationRetention==='DO_NOT_RETAIN'||child?.status==='PREFERS_NO_ATTENTION')continue;
  candidates.push({parentKey,guestName:guest.guestName,guestID:guest.guestID,reservationID:guest.reservationID,birthdayDate,checkIn,checkOut,confirmedAt:new Date(Math.min(Date.parse(at!),Date.parse(membership.sync.syncedAt))).toISOString()});
 }
 return{date,phase:'CURRENT',confirmedAt:membership.sync.syncedAt,candidates,detail:'Confirmed past birthdays within the same checked-in stay only. Missing DOB or identity evidence remains unknown; original birthday outcomes are preserved.'};
}
/** Creates or reopens one separate follow-up, never the original birthday disposition. */
export async function birthdayCelebrationPlanningMoment(parentKey:string,celebrationDate:string){
 const now=new Date(),projection=await readBirthdayCelebrations(undefined,now),candidate=projection.candidates.find(c=>c.parentKey===parentKey);
 const horizon=new Date(Date.parse(projection.date+'T12:00:00Z')+(BIRTHDAY_HORIZON_DAYS-1)*86400000).toISOString().slice(0,10);
 if(!candidate||!calendarDay(celebrationDate)||celebrationDate<projection.date||celebrationDate>candidate.checkOut||celebrationDate>horizon)throw Error('Celebration plan was not saved: select today or a supported future date within this same currently confirmed stay. Current saved DOB and membership evidence are required.');
 const key=celebrationKey(parentKey),state=(await readGuestMoments()).state,record=state[key],parent=state[parentKey];
 if(parent?.personalizationRetention==='DO_NOT_RETAIN'||parent?.status==='PREFERS_NO_ATTENTION'||record&&(record.celebrationForKey!==parentKey||record.birthdayDate!==candidate.birthdayDate||record.guestID!==candidate.guestID||record.reservationID!==candidate.reservationID||guestMomentIsTerminal(record)||record.personalizationRetention==='DO_NOT_RETAIN'))throw Error('This celebration cannot accept a new plan. The original history and no-attention/privacy choices remain protected.');
 return{...(record||{key,kind:'BIRTHDAY' as const,reservationID:candidate.reservationID,guestID:candidate.guestID,guestName:candidate.guestName,birthdayDate:candidate.birthdayDate,createdAt:now.toISOString(),status:'OBSERVING' as const,observations:[],personalizationRetention:'ALLOWED' as const}),operatingDate:celebrationDate,celebrationDate,celebrationForKey:parentKey,activationRequirementId:undefined,sourceFacts:{source:'CLOUDBEDS' as const,reservationID:candidate.reservationID,guestID:candidate.guestID,guestName:candidate.guestName,birthdayDate:candidate.birthdayDate,birthdayInDays:Math.round((Date.parse(candidate.birthdayDate+'T12:00:00Z')-Date.parse(projection.date+'T12:00:00Z'))/86400000),checkIn:candidate.checkIn,checkOut:candidate.checkOut,status:'checked_in',capturedAt:candidate.confirmedAt}} satisfies GuestMomentRecord;
}
export async function currentCelebrationPlan(record:GuestMomentRecord){
 if(!record.celebrationForKey||record.key!==celebrationKey(record.celebrationForKey)||!record.celebrationDate)throw Error('A saved linked celebration plan is required.');
 return birthdayCelebrationPlanningMoment(record.celebrationForKey,record.celebrationDate);
}
