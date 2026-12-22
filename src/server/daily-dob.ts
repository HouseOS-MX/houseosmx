import {frontDeskDobCoverage} from '@/domain/front-desk-dob-coverage';
import {readCurrentDobCoverage} from './cloudbeds-dob-coverage';
import {getSharedDocumentsRaw,readSharedDocumentFieldsMany,type SharedDocument} from './house-store';
import type {CloudbedsCheckInAuditEvent} from './cloudbeds-checkin-audit';
import type {CloudbedsDobSnapshot} from './cloudbeds-dob-snapshot';
import {dobGuestKey} from './cloudbeds-dob';
import {isCurrentDobGuest,type CurrentDobCoverage} from './cloudbeds-dob-population';
import type {DobDay,HouseDob} from '@/domain/daily-dob';
import {HOUSE_TIME_ZONE} from '@/domain/operating-day';

const calendar=new Intl.DateTimeFormat('en-CA',{timeZone:HOUSE_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'});
const auditScope='cloudbeds-checkin-audit-v1';
const localDay=(stamp:string)=>Number.isFinite(Date.parse(stamp))?calendar.format(new Date(stamp)):'';

// The webhook is reservation-level. Match people only within that day's saved roster.
// Never use today's profile or the birthday horizon to fill a gap in history.
export function dobDay(date:string,bookings:Set<string>,source:CloudbedsDobSnapshot|undefined):DobDay{
  const row:DobDay={date,observedAt:null,bookings:bookings.size||null,unmatched:null,
    guests:0,captured:0,missing:0,unknown:0,partial:true,inHouse:null};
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
  // The event belongs to the booking. Count confirmed profile links only on
  // their saved date, without declaring individual attendance or inventing IDs.
  for(const c of source.companionDobs??[]){
    if(c.date!==date||!bookings.has(c.reservationID)||!c.guestID)continue;
    const key='g:'+c.guestID;
    if(profiles.has(key)||roster.excludedMembershipGuestKeys?.includes(JSON.stringify([c.reservationID,key])))continue;
    matched.add(c.reservationID);
    const state=c.evidence==='DOB_PRESENT'&&c.birthDate?'present':c.evidence==='DOB_ABSENT_CONFIRMED'?'missing':'unknown';
    profiles.set(key,state);
    incomplete=true;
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

async function readCheckIns(dates:string[],property:string,today:string){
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

const briefScope=(date:string)=>'daily-house-brief:'+date;
const coverageField='data.guests.guestDataCoverage.dobCoverage';
const fields=['version','date','data.today.property.id','data.guests.date',coverageField] as const;

// Reuse the Front Desk population checks. Historical counts describe the instant
// the brief was saved. Only today's current reading may be presented as live.
function houseCounts(date:string,c:CurrentDobCoverage|undefined,source:HouseDob['source'],now:number):HouseDob|null{
  const stamp=c?.populationAsOf;
  if(typeof stamp!=='string'||localDay(stamp)!==date||Date.parse(stamp)>now)return null;
  const {value,phase}=frontDeskDobCoverage({date,guestDataCoverage:{dobCoverage:c}},date,
    source==='CURRENT'?now:Date.parse(stamp));
  if(!value||value.dobUnresolved===null)return null;
  return {source,observedAt:new Date(stamp).toISOString(),guests:value.expectedGuests,
    captured:value.dobKnown,missing:value.dobIdentifiedMissing,unknown:value.dobUnresolved,
    partial:phase!=='CURRENT'||value.dobUnresolved>0};
}

function fromBrief(doc:SharedDocument|undefined,date:string,property:string,now:number){
  const state=doc?.state as Record<string,unknown>|undefined;
  if(doc?.scope!==briefScope(date)||!Number.isSafeInteger(doc.revision)||doc.revision<1||
    state?.version!==1||state.date!==date||state['data.guests.date']!==date||
    state['data.today.property.id']!==property)return null;
  return houseCounts(date,state[coverageField] as CurrentDobCoverage|undefined,'BRIEF',now);
}

export async function readDailyDob(dates:string[],property:string,today:string){
  const useCurrent=dates.includes(today)&&property===(process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192');
  const [checkIns,briefs,live]=await Promise.allSettled([
    readCheckIns(dates,property,today),
    readSharedDocumentFieldsMany(dates.map(briefScope),fields),
    useCurrent?readCurrentDobCoverage(today):null
  ]);
  if(checkIns.status==='rejected'&&briefs.status==='rejected'&&
    (live.status==='rejected'||!live.value))throw Error('DOB records unavailable');
  const now=Date.now();
  const current=live.status==='fulfilled'?houseCounts(today,live.value?.coverage,'CURRENT',now):null;
  const rows=checkIns.status==='fulfilled'?checkIns.value:
    dates.slice().reverse().map(date=>({...dobDay(date,new Set(),undefined),auditUnavailable:true}));
  return rows.map(row=>{
    const saved=briefs.status==='fulfilled'?fromBrief(briefs.value.get(briefScope(row.date)),row.date,property,now):null;
    const newer=row.date===today&&current&&(!saved||Date.parse(current.observedAt)>=Date.parse(saved.observedAt));
    return {...row,inHouse:newer?current:saved};
  });
}
