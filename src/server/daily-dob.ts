import {getSharedDocumentsRaw} from './house-store';
import type {CloudbedsCheckInAuditEvent} from './cloudbeds-checkin-audit';
import type {CloudbedsDobSnapshot} from './cloudbeds-dob-snapshot';
import {dobGuestKey} from './cloudbeds-dob';
import {isCurrentDobGuest} from './cloudbeds-dob-population';
import type {DobDay} from '@/domain/daily-dob';
import {HOUSE_TIME_ZONE} from '@/domain/operating-day';

const calendar=new Intl.DateTimeFormat('en-CA',{timeZone:HOUSE_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'});
const auditScope='cloudbeds-checkin-audit-v1';
const localDay=(stamp:string)=>Number.isFinite(Date.parse(stamp))?calendar.format(new Date(stamp)):'';

// The webhook is reservation-level. Match people only within that day's saved roster.
// Never use today's profile or the birthday horizon to fill a gap in history.
export function dobDay(date:string,bookings:Set<string>,source:CloudbedsDobSnapshot|undefined):DobDay{
  const row:DobDay={date,observedAt:null,bookings:bookings.size||null,unmatched:null,
    guests:0,captured:0,missing:0,unknown:0,partial:true};
  const roster=source?.roster;
  const stamp=roster?.observedAt;
  if(!bookings.size||source?.schemaVersion!==1||source.date!==date||!roster||!Array.isArray(roster.guests)
    ||!stamp||localDay(stamp)!==date)return row;
  row.observedAt=stamp;
  const matched=new Set<string>(),profiles=new Map<string,'present'|'missing'|'unknown'>();
  let incomplete=roster.quality?.status!=='COMPLETE'||roster.attemptStatus==='FAILED';
  for(const guest of roster.guests){
    if(!bookings.has(guest.reservationID)||!isCurrentDobGuest(guest))continue;
    if(!guest.guestID){incomplete=true;continue;}
    const key=dobGuestKey(guest);
    if(roster.excludedMembershipGuestKeys?.includes(JSON.stringify([guest.reservationID,key])))continue;
    matched.add(guest.reservationID);
    const evidence=roster.evidence?.[key];
    const state=guest.birthDate && evidence!=='DOB_ABSENT_CONFIRMED'?'present':
      !guest.birthDate&&evidence==='DOB_ABSENT_CONFIRMED'?'missing':'unknown';
    const previous=profiles.get(key);
    profiles.set(key,previous&&previous!==state?'unknown':state);
  }
  row.unmatched=bookings.size-matched.size;
  row.guests=profiles.size;
  for(const state of profiles.values()){
    if(state==='present')row.captured++;
    else if(state==='missing')row.missing++;
    else row.unknown++;
  }
  row.partial=incomplete||row.unmatched>0||row.unknown>0;
  return row;
}

export async function readDailyDob(dates:string[],property:string,today:string){
  const prefix='canonical:'+property+':guest-dob-';
  const archive=(day:string)=>prefix+'birthdays-'+day+'-v1';
  const current=prefix+'current-v1';
  const fixed=await getSharedDocumentsRaw([auditScope,current]);
  const events=(fixed.get(auditScope)?.state as {events?:Record<string,CloudbedsCheckInAuditEvent>})?.events;
  if(!events||typeof events!=='object'||Array.isArray(events))throw Error('Missing check-in history');
  const arrivals=new Map(dates.map(date=>[date,new Set<string>()]));
  for(const event of Object.values(events)){
    if(event?.propertyID!==property||!event.reservationID)continue;
    arrivals.get(localDay(event.checkedInAt))?.add(event.reservationID);
  }
  const live=fixed.get(current)?.state as CloudbedsDobSnapshot|undefined;
  const days:DobDay[]=[];
  // Bound memory and avoid loading archived documents for dates without check-ins.
  for(let i=0;i<dates.length;i+=7){
    const batch=dates.slice(i,i+7);
    const scopes=batch.filter(date=>date!==today&&date!==live?.date&&arrivals.get(date)?.size).map(archive);
    const docs=scopes.length?await getSharedDocumentsRaw(scopes):new Map();
    for(const date of batch){
      const snapshot=live?.date===date?live:docs.get(archive(date))?.state;
      days.push(dobDay(date,arrivals.get(date)!,snapshot));
    }
  }
  return days.reverse();
}
