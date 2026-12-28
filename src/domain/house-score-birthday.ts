import {birthdayOccurrence} from './birthday-activation';
import {birthdayMomentForGuest} from './birthday-activation-source';
import type {bookedBirthdayRows} from './booked-birthdays';
import type {GuestMomentRecord} from './guest-moments';
import type {HouseScoreInput} from './house-day-score';

type Booking=ReturnType<typeof bookedBirthdayRows>[number]&{checkedOutAt?:string;knownInHouseAt?:string};
type Occurrence={booking?:Booking;record?:GuestMomentRecord;ambiguous?:boolean};
const instant=(value?:string|null)=>{
  const at=value&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(value)?Date.parse(value):NaN;
  return at>0?at:Infinity;
};

// A saved preference takes precedence over both preparation and execution.
// A booking alone never proves that the team could interact with the guest.
function outcome({record:r,booking:g,ambiguous}:Occurrence,date:string,at:number){
  const done=r?.completion;
  const completed=instant(done?.completedAt);
  if(done&&completed<=at&&done.disposition==='PREFERS_NO_ATTENTION'&&done.preference==='NO_ATTENTION'&&done.recognitionRecorded)return 'preference';
  if(done?.disposition==='LATE_DISCOVERY'&&completed<=at)return 'late';
  if(ambiguous||r?.retentionCleanupPending||done?.disposition==='PREFERS_NO_ATTENTION'||done&&completed>at)return 'unknown';
  const facts=r?.sourceFacts;
  if(facts&&(facts.guestID!==r.guestID||facts.birthdayDate!==date))return 'unknown';
  const discovery=facts?.birthdayDiscovery;
  if(discovery&&(discovery.guestIdentity!==r?.guestID||discovery.stayIdentity!==r?.reservationID||
    discovery.birthdayDate!==date||!discovery.evidenceRef||instant(discovery.firstKnownAt)>at))return 'unknown';
  const dayEnd=Date.parse(date+'T23:59:59-06:00');
  const cutoff=Date.parse(date+'T18:00:00-06:00')-86400000;
  const checkout=Math.min(instant(g?.checkedOutAt),facts?.status==='checked_out'?instant(facts.checkOut):Infinity);
  if(checkout<Date.parse(date+'T00:00:00-06:00'))return 'absent';
  const end=Math.min(checkout,dayEnd);
  const witnessed=g?.phase==='CURRENT'&&g.stayStatus==='In house'?instant(g.reservationConfirmedAt):Infinity;
  const captured=instant(facts?.capturedAt);
  const inStay=facts?.checkIn&&facts.checkOut&&facts.checkIn.slice(0,10)<=date&&date<=facts.checkOut.slice(0,10);
  const present=inStay&&facts.status==='checked_in'&&captured<=at?captured:Infinity;
  const arrived=inStay&&['checked_in','checked_out'].includes(facts.status??'')?instant(facts.checkIn):Infinity;
  const prior=instant(g?.knownInHouseAt);
  const known=discovery?instant(discovery.firstKnownAt):Math.min(instant(r?.createdAt),witnessed,present,prior);
  if(known>at)return g?'absent':'unknown';
  if(known>end)return discovery?.firstDiscoveryEstablished?'late':g?'absent':'unknown';
  const available=Math.min(witnessed,present,arrived,prior);
  const decision=r?.decision;
  const planned=instant(decision?.decidedAt);
  const delivered=done?.disposition==='COMPLETED';
  if(delivered&&r?.activationRequirementId&&(!done.recognitionRecorded||done.preference!=='WANTS_ATTENTION'||!done.mandatoryPlanActionsComplete))return 'unknown';
  if(done?.disposition==='MISSED')return 'missed';
  if(!delivered&&(available>Math.min(at,end)||r?.personalizationRetention==='DO_NOT_RETAIN'))return g?'absent':'unknown';
  // Same-day date-only arrivals cannot establish which side of 18:00 they
  // arrived on. An explicit saved context deadline is also authoritative.
  const prepDue=known<cutoff&&(available<cutoff||instant(r?.contextDueAt)===cutoff);
  if(prepDue&&r?.personalizationRetention!=='DO_NOT_RETAIN'&&(!decision||planned>cutoff))return 'preparation';
  const authorized=r?.status==='AUTHORIZED'||delivered;
  const readyBy=authorized?instant(decision?.readyBy):Infinity;
  const deadline=readyBy>=known&&!(arrived<Infinity&&readyBy<arrived)?Math.min(end,readyBy):end;
  if(delivered)return completed<=deadline?'met':'missed';
  if(at>deadline)return 'missed';
  return 'pending';
}

export function scoreBirthdays(date:string,now:Date,booked:Booking[]|null,records:GuestMomentRecord[]|null){
  const base={area:'Front Desk' as const,key:'birthday',label:'Birthday preflight'};
  const plans=(records??[]).filter(r=>r.kind==='BIRTHDAY'&&!r.celebrationForKey&&r.birthdayDate===date);
  const rows=new Map<string,Occurrence>();
  // As in birthday-activation-source, two segments of the same identified
  // guest's stay that both include the birthday form a single occurrence.
  const continuous=new Map<string,string>();
  function key(guest:string,stay:string,span?:{checkIn:string|null;checkOut:string|null}){
    if(span?.checkIn&&span.checkOut&&span.checkIn.slice(0,10)<=date&&date<=span.checkOut.slice(0,10)){
      stay=continuous.get(guest)??stay;
      continuous.set(guest,stay);
    }
    return birthdayOccurrence(guest,stay,date);
  }
  for(const record of plans){
    if(!record.reservationID||!record.guestID)continue;
    const id=key(record.guestID,record.reservationID,record.sourceFacts);
    const previous=rows.get(id);
    rows.set(id,{record:previous?.record?.status==='PREFERS_NO_ATTENTION'?previous.record:record,ambiguous:!!previous});
  }
  for(const guest of booked??[]){
    if(guest.birthdayDate!==date||!guest.guestID||!guest.reservationID)continue;
    const match=birthdayMomentForGuest({...guest,status:guest.reservationStatus??''},plans);
    const id=key(guest.guestID,match.record?.reservationID??guest.reservationID,guest);
    const previous=rows.get(id);
    const prior=previous?.booking;
    const booking=!prior||guest.knownInHouseAt||(!prior.knownInHouseAt&&guest.phase==='CURRENT'&&guest.stayStatus==='In house')?guest:prior;
    rows.set(id,{...previous,booking,ambiguous:previous?.ambiguous||match.ambiguous});
  }
  const outcomes=Array.from(rows.values(),row=>outcome(row,date,now.getTime()));
  const count=(kind:typeof outcomes[number])=>outcomes.filter(v=>v===kind).length;
  const met=count('met')+count('preference'),missed=count('preparation')+count('missed'),pending=count('pending');
  const due=met+missed;
  const unavailable=!records||!booked&&!rows.size||count('unknown')>0||plans.some(r=>!r.guestID||!r.reservationID);
  const credit=unavailable?'UNCONFIRMED':due?met/due:pending?'PENDING':'NA';
  const detail=[
    due&&met+'/'+due+' birthdays met',
    count('preference')&&count('preference')+' preferences respected',
    count('preparation')&&count('preparation')+' plans missing or late at 18:00 the day before',
    count('missed')&&count('missed')+' care deadlines missed',
    pending&&pending+' awaiting care',
    count('late')&&count('late')+' discovered late · excluded',
    count('absent')&&count('absent')+' guest presence unconfirmed · excluded',
    unavailable&&'Birthday evidence incomplete'
  ].filter(Boolean).join(' · ');
  const item:HouseScoreInput={...base,...(rows.size?{preflightCount:rows.size}:{}),label:rows.size>1?'Birthday preflights':base.label,
    credit,...(typeof credit==='number'?{units:{missed}}:{}),detail:!records?'Birthday records unavailable':detail||'No eligible birthdays'};
  return {item,birthdayClose:!unavailable&&pending?{met,total:due+pending}:undefined};
}
