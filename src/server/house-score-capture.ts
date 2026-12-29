import {houseDayScore,HOUSE_SCORE_START,houseOccupancyCredit,HOUSE_OCCUPANCY_TARGET,type HouseScoreInput} from '@/domain/house-day-score';
import {STAFF_OVERVIEW_PROPERTY as property} from '@/domain/staff-overview';
import {HOUSE_DAY_START_HOUR,operatingDateFor} from '@/domain/operating-day';
import {operatingWeek} from '@/domain/operating-week';
import {shiftServiceDate} from '@/domain/reporting-period';
import {scoreProgramming} from '@/domain/house-score-programming';
import {programmingScope} from '@/domain/frontdesk-programming';
import {dueFollowUps} from '@/domain/scorecard-service';
import {projectGuestMomentPrivacy,normalizeGuestMomentState} from '@/domain/guest-moments';
import {barDailyGoal} from '@/domain/bar-goals';
import {BAR_PACE_CHECKPOINT,expectedBarRevenueSince,type BarPaceModel} from '@/domain/bar-live-pace';
import {localDate} from '@/domain/house-scorecard';
import type {CalendarEvent,EventPlan} from '@/domain/tools';
import type {GuestCase} from '@/domain/types';
import {readScoreRecord,storedScoreRecord,scoreScope,scoreBoundary,grace,scoreWriter,type ScoreRecord} from './house-score-record';
import {houseScoreChecks,closedBarChecks,closedInspectionChecks} from './house-score-checks';
import {getSharedDocumentRaw,saveSharedDocument,readSharedDocumentFields,readSharedDocumentFieldsMany,type SharedDocument} from './house-store';
import {readOverviewOccupancy} from './overview-occupancy';
import {readDailyDob} from './daily-dob';
import {scoreBirthdays} from '@/domain/house-score-birthday';
import {projectBookedBirthdays} from './booked-birthday-projection';
import {dobGuestKey} from './cloudbeds-dob';
import {bookedBirthdayRows} from '@/domain/booked-birthdays';
import {readCloudbedsDobSnapshot} from './cloudbeds-dob-snapshot';
import {canonicalBirthdayProjection} from './overview-retained-guests';
import {readCanonicalData} from './canonical-data';
import type {CloudbedsTodaySnapshot} from './cloudbeds';
import {readParrotLivePopulation} from './parrot-live-population';
import {sales} from './house-scorecard';

const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const evidence=async<T>(get:()=>Promise<T>)=>{try{return await get();}catch{return null;}};
const unknown=(area:HouseScoreInput['area'],key:string,label:string):HouseScoreInput=>({area,key,label,credit:'UNCONFIRMED',detail:'Source unavailable or incomplete'});
const validTime=(stamp:string,now:Date,max:number)=>{
  const age=now.getTime()-Date.parse(stamp);
  return age>=0&&age<=max;
};

async function rooms(date:string,now:Date):Promise<HouseScoreInput>{
  const data=await evidence(()=>readOverviewOccupancy(now));
  const pct=data?.days.find(day=>day.date===date)?.percent;
  const item=unknown('Rooms','occupancy','House occupancy');
  if(!data||pct==null||!Number.isFinite(pct)||pct<0||pct>100||!validTime(data.asOf,now,30*60_000))return item;
  // 90% is a hit on both the operating dashboard and the new report.
  return {...item,credit:houseOccupancyCredit(pct),detail:pct+'% occupied · target '+HOUSE_OCCUPANCY_TARGET+'% · '+clock.format(new Date(data.asOf))};
}

const barSales=()=>unknown('Bar','sales','Bar sales pace');
async function pace(date:string,now:Date):Promise<HouseScoreInput>{
  const item=barSales();
  if(localDate(now)!==date)return {...item,credit:'PENDING',detail:'Overnight sales settle at the 07:00 close'};
  if(clock.format(now)<BAR_PACE_CHECKPOINT)
    return {...item,credit:'PENDING',detail:'Sales pace scoring starts at '+BAR_PACE_CHECKPOINT+' Mexico City time'};
  const monday=operatingWeek(date).monday;
  const [live,doc]=await Promise.all([
    evidence(()=>readParrotLivePopulation(date)),
    evidence(()=>readSharedDocumentFields('parrot-week-'+monday,['paceModel','week','source']))
  ]);
  const model=doc?.state as {paceModel?:BarPaceModel;week?:{monday:string};source?:string}|undefined;
  const s=live?.sales;
  if(!s||s.freshness!=='LIVE'||!validTime(s.asOf,now,grace)||operatingDateFor(new Date(s.asOf))!==date||
     !s.hourly.every(h=>Number.isFinite(h.revenue))||s.coverage.truncated)return item;
  const localTime=clock.format(new Date(s.asOf));
  if(localTime<BAR_PACE_CHECKPOINT)
    return {...item,credit:'PENDING',detail:'Waiting for a sales update at or after '+BAR_PACE_CHECKPOINT};
  if(s.hourly.some(h=>!/^([01]\d|2[0-3]):00$/.test(h.hour)||h.hour>localTime)||
     s.hourly.reduce((n,h)=>n+h.orders,0)!==s.summary.finishedOrders)return item;
  const amount=s.hourly.filter(h=>Number(h.hour.slice(0,2))>=HOUSE_DAY_START_HOUR).reduce((n,h)=>n+h.revenue,0);
  const target=barDailyGoal(date);
  if(amount>=target)return {...item,credit:1,detail:'Daily sales target met'};
  if(!model?.paceModel||model.week?.monday!==monday||model.source!=='parrot')return item;
  const expectedRevenue=expectedBarRevenueSince(model.paceModel,HOUSE_DAY_START_HOUR,localTime,target);
  if(expectedRevenue===null)return item;
  if(!expectedRevenue)return {...item,credit:'PENDING',detail:'Pace not established yet'};
  const credit=Math.min(1,Math.max(0,amount/expectedRevenue));
  return {...item,credit,detail:credit===1?'On pace at '+localTime:Math.floor(credit*100)+'% of expected sales at '+localTime};
}

// The previous day's *last* poll often falls after the cutoff. Only exact
// positive identity, membership and DOB observations before 18:00 prove prep
// was due. A date-only arrival or earlier reservation cannot prove this.
async function preparationProof(date:string){
  const previous=shiftServiceDate(date,-1),cutoff=Date.parse(previous+'T18:00:00-06:00');
  const snapshot=await readCloudbedsDobSnapshot(previous);
  if(snapshot?.date!==previous||snapshot.status==='FAILED'||snapshot.refreshSucceeded===false)return [];
  const roster=snapshot.roster;
  const stamp=roster.membershipObservedAt;
  if(!stamp||!(Date.parse(stamp)<cutoff)||localDate(new Date(stamp))!==previous||roster.attemptStatus==='FAILED')return [];
  return projectBookedBirthdays(snapshot).flatMap(row=>{
    const key=dobGuestKey(row),dob=roster.observedAtByGuest?.[key];
    if(row.birthdayDate!==date||row.stayStatus!=='In house'||roster.evidence?.[key]!=='DOB_PRESENT'||
       !dob||!(Date.parse(dob)<cutoff)||!roster.guests.some(g=>g.guestID===row.guestID&&g.reservationID===row.reservationID&&
         g.birthDate?.slice(5,10)===date.slice(5)))return [];
    return [{...row,knownInHouseAt:Date.parse(dob)>Date.parse(stamp)?dob:stamp}];
  });
}

// Read the same dated booking evidence as Overview. During the overnight
// shift use the operating date's archived snapshot, never tomorrow's guests.
async function bookedToday(date:string,now:Date){
  const [snapshot,membership]=await Promise.all([
    readCloudbedsDobSnapshot(date),readCanonicalData<CloudbedsTodaySnapshot>('pms-today',property)
  ]);
  if(snapshot?.date!==date)return null;
  const {bookedBirthdays,birthdayPresence}=canonicalBirthdayProjection(snapshot,membership);
  if(!bookedBirthdays)return null;
  // A dated in-house observation remains evidence after midnight. Never
  // substitute the next day's membership or refresh a retained DOB timestamp.
  // lastAttemptAt is the start of the refresh. Membership can arrive later.
  const observed=[snapshot.lastAttemptAt,snapshot.roster.membershipObservedAt,snapshot.birthdays.membershipObservedAt]
    .map(value=>Date.parse(value??'')).filter(stamp=>Number.isFinite(stamp)&&stamp<=now.getTime());
  const asOf=localDate(now)===date?now.getTime():Math.max(...observed);
  if(!Number.isFinite(asOf))return null;
  const failed=snapshot.status==='FAILED'||snapshot.todayCheck?.status==='FAILED';
  const today=bookedBirthdayRows(bookedBirthdays,date,asOf,failed).filter(row=>row.birthdayDate===date);
  const proof=today.some(g=>g.phase==='CURRENT'&&g.stayStatus==='In house')?await evidence(()=>preparationProof(date)):null;
  const rows=today.map(row=>{
    const match=proof?.find(g=>g.reservationID===row.reservationID&&g.guestID===row.guestID);
    return match&&row.phase==='CURRENT'&&row.stayStatus==='In house'?{...row,knownInHouseAt:match.knownInHouseAt}:row;
  });
  const departed=birthdayPresence?.stays.filter(stay=>stay.status==='checked_out'&&stay.checkOut&&
    /T.*(?:Z|[+-]\d\d:\d\d)$/.test(stay.checkOut)&&Date.parse(stay.checkOut)<=asOf);
  if(!departed?.length)return rows;
  // Overview suppresses departed guests. A precise checkout can end a
  // previously confirmed opportunity to act, but cannot prove it alone.
  const prior=canonicalBirthdayProjection(snapshot).bookedBirthdays;
  return [...rows,...bookedBirthdayRows(prior,date,asOf,failed).flatMap(row=>{
    const departure=departed.find(stay=>stay.reservationID===row.reservationID);
    return departure?.checkOut&&row.birthdayDate===date&&row.stayStatus==='In house'&&
      Date.parse(row.reservationConfirmedAt)<=Date.parse(departure.checkOut)
      ?[{...row,checkedOutAt:departure.checkOut}]:[];
  })];
}

async function reception(date:string,now:Date,cases:GuestCase[]|undefined){
  const [rows,doc,booked]=await Promise.all([
    evidence(()=>readDailyDob([date],property,localDate(now))),
    evidence(()=>getSharedDocumentRaw('guest-moments')),
    evidence(()=>bookedToday(date,now))
  ]);
  const d=rows?.find(r=>r.date===date);
  let dob=unknown('Front Desk','dob','Arrival DOB capture');
  if(d&&!d.auditUnavailable){
    if(d.observedAt&&d.guests>0&&!d.partial&&Date.parse(d.observedAt)<=now.getTime()){
      dob={...dob,credit:d.captured/d.guests,detail:d.captured+'/'+d.guests+' confirmed on arrival'};
    }else if(!d.bookings)dob={...dob,credit:'NA',detail:'No arrivals recorded'};
  }
  let follow=unknown('Front Desk','followUp','Guest follow-ups');
  if(Array.isArray(cases)){
    const due=dueFollowUps(cases,scoreBoundary(date)-86400000,now.getTime());
    if(due)follow={...follow,...(due.total?{units:{missed:due.total-due.met}}:{}),credit:due.total?due.met/due.total:'NA',detail:due.total?due.met+'/'+due.total+' followed up by the promised time':'No follow-ups due'};
  }
  const plans=doc?.scope==='guest-moments'&&doc.state&&typeof doc.state==='object'&&!Array.isArray(doc.state)
    ?Object.values(projectGuestMomentPrivacy(normalizeGuestMomentState(doc.state),doc.state)):null;
  const {item:birthday,birthdayClose}=scoreBirthdays(date,now,booked,plans);
  return {items:[dob,follow,birthday],birthdayClose};
}

// Only the authenticated production refresh calls this writer. No new provider
// refresh, client publication route, calendar change or staff action.
async function observe(date:string,now:Date):Promise<ScoreRecord>{
  const checks=programmingScope(date);
  const [base,occupancy,bar,docs]=await Promise.all([
    houseScoreChecks(date,now,false),rooms(date,now),pace(date,now).catch(barSales),
    evidence(()=>readSharedDocumentFieldsMany(['tools','house'],['calendarEvents','eventPlans','eventPreflight','guestCases']))
  ]);
  const tools=docs?.get('tools')?.state as {calendarEvents:CalendarEvent[];eventPlans:EventPlan[]}|undefined;
  const house=docs?.get('house')?.state as {eventPreflight:Record<string,string>;guestCases:GuestCase[]}|undefined;
  const [program,front]=await Promise.all([
    evidence(async()=>({doc:await getSharedDocumentRaw(checks)})),
    reception(date,now,house?.guestCases)
  ]);
  const raw=program?.doc?.state;
  const valid=program&&(!program.doc||program.doc.scope===checks&&raw&&typeof raw==='object'&&!Array.isArray(raw));
  const data=tools&&house?.eventPreflight&&valid?{...tools,updatedAt:program?.doc?.updatedAt,readiness:house.eventPreflight,checks:(raw??{}) as Record<string,unknown>}:null;
  const events=scoreProgramming(date,now,data);
  const legacyMaintenance=base.find(item=>item.key==='maintenance')?.legacyMaintenance;
  const inputs=[occupancy,bar,...base.map(({legacyMaintenance:_,...item})=>item),...front.items,...events];
  const score=houseDayScore(date,now.toISOString(),'LIVE',inputs,4);
  return {version:4,property,score,legacyMaintenance,...(front.birthdayClose?{birthdayClose:front.birthdayClose}:{})};
}

async function save(record:ScoreRecord,prior:SharedDocument|null){
  const scope=scoreScope(record.score.date);
  const saved=await saveSharedDocument(scope,storedScoreRecord(record),prior?.revision??0,scoreWriter);
  if(!saved.ok){
    // Concurrent ticks use compare-and-swap. Never retry with an older reading.
    const winner=readScoreRecord(await getSharedDocumentRaw(scope),record.score.date);
    if(winner&&(winner.score.status==='CLOSED'||record.score.status==='LIVE'&&winner.score.asOf>=record.score.asOf))return;
    throw Error('Score revision changed');
  }
  if(!readScoreRecord(saved.document,record.score.date))throw Error('Score receipt unconfirmed');
}

// Never reconstruct yesterday's staffing and checks from today's screens.
// Only the last pre-boundary reading and specifically dated closing evidence
// may enter the immutable close. No retroactive grading of older days.
async function closePrevious(date:string,now:Date){
  const boundary=scoreBoundary(date);
  if(date<HOUSE_SCORE_START||now.getTime()<boundary)return 'NOT_DUE';
  const doc=await getSharedDocumentRaw(scoreScope(date));
  const row=readScoreRecord(doc,date);
  if(row?.score.status==='CLOSED')return 'CLOSED';
  if(!row||!validTime(row.score.asOf,new Date(boundary),grace))return 'UNAVAILABLE';
  const [bar,archive,inspections]=await Promise.all([
    closedBarChecks(date,new Date(boundary)),evidence(()=>sales([date])),
    row.version===4?evidence(()=>closedInspectionChecks(date,new Date(boundary))):null
  ]);
  const net=archive?.find(day=>day.date===date)?.net;
  const settled=typeof net==='number'&&Number.isFinite(net);
  // Allow the existing Parrot archive to finish. A missed feed is not zero sales.
  if(!settled&&now.getTime()-boundary<30*60_000)return 'AWAITING_SALES';
  const inputs=row.score.items.map((item):HouseScoreInput=>{
    const {area,key,label,detail,credit,preflightCount}=item;
    const input={area,key,label,detail,credit,...(preflightCount?{preflightCount}:{}),...(item.units?{units:item.units}:{})};
    if(area==='Bar'){
      if(key!=='sales')return bar.find(r=>r.key===key)??unknown(area,key,label);
      if(!settled)return unknown(area,key,'Bar sales target');
      const met=net>=barDailyGoal(date);
      return {area,key,label:'Bar sales target',credit:met?1:0,detail:met?'Daily target met':'Closed below daily target'};
    }
    if(key==='inspections'&&row.version===4)return inspections??unknown(area,key,label);
    if(key==='birthday'&&row.birthdayClose){
      const {met,total}=row.birthdayClose;
      return {...input,...(row.version>=3?{units:{missed:total-met}}:{}),
        detail:met+'/'+total+' birthdays met by close, including guest preferences',credit:met/total};
    }
    if(key==='birthday'&&credit==='PENDING'){
      if(row.version>=3)return unknown(area,key,label);
      return {...input,detail:'No outcome recorded by close',credit:0};
    }
    if((key==='maintenance'||key==='exceptions')&&credit==='PENDING'){
      return {area,key,label,detail,credit:'NA'};
    }
    return input;
  });
  const version=row.version===4?4:row.version===3?3:1;
  const score=houseDayScore(date,row.score.asOf,'CLOSED',inputs,version);
  const legacyMaintenance=row.legacyMaintenance?.credit==='PENDING'?
    {...row.legacyMaintenance,credit:'NA' as const}:row.legacyMaintenance;
  await save({version,property,score,legacyMaintenance},doc);
  return 'CLOSED';
}

export async function captureHouseScore(now=new Date()){
  if((process.env.CLOUDBEDS_PROPERTY_ID||property)!==property||
    (process.env.HOUSEOS_PROPERTY_CURRENCY||'MXN').trim().toUpperCase()!=='MXN')return {current:'UNAVAILABLE',previous:'UNAVAILABLE'};
  const date=operatingDateFor(now);
  const previous=await closePrevious(shiftServiceDate(date,-1),now).catch(()=>'UNAVAILABLE');
  if(previous==='UNAVAILABLE')console.error('house_score_close_unavailable');
  const doc=await getSharedDocumentRaw(scoreScope(date));
  const prior=readScoreRecord(doc,date);
  if(doc&&!prior)throw Error('Invalid score receipt');
  if(prior?.score.status==='CLOSED'||prior&&Date.parse(prior.score.asOf)>=now.getTime())return {current:'UNCHANGED',previous};
  const observation=await observe(date,now);
  await save(observation,doc);
  return {current:observation.score.partial?'PARTIAL':'SAVED',previous};
}
