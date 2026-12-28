import {houseDayScore,HOUSE_SCORE_START,type HouseScoreInput} from '@/domain/house-day-score';
import {STAFF_OVERVIEW_PROPERTY as property} from '@/domain/staff-overview';
import {operatingDateFor} from '@/domain/operating-day';
import {operatingWeek} from '@/domain/operating-week';
import {shiftServiceDate} from '@/domain/reporting-period';
import {scoreProgramming} from '@/domain/house-score-programming';
import {programmingScope} from '@/domain/frontdesk-programming';
import {dueFollowUps,birthdayCare} from '@/domain/scorecard-service';
import {projectGuestMomentPrivacy,normalizeGuestMomentState} from '@/domain/guest-moments';
import {barDailyGoal} from '@/domain/bar-goals';
import {evaluateBarLivePace,type BarPaceModel} from '@/domain/bar-live-pace';
import {bandPoints,localDate} from '@/domain/house-scorecard';
import type {CalendarEvent,EventPlan} from '@/domain/tools';
import type {GuestCase} from '@/domain/types';
import {readScoreRecord,storedScoreRecord,scoreScope,scoreBoundary,grace,scoreWriter,type ScoreRecord} from './house-score-record';
import {houseScoreChecks,closedBarChecks} from './house-score-checks';
import {getSharedDocumentRaw,saveSharedDocument,readSharedDocumentFields,readSharedDocumentFieldsMany,type SharedDocument} from './house-store';
import {readOverviewOccupancy} from './overview-occupancy';
import {readDailyDob} from './daily-dob';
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
  if(!data||pct==null||!validTime(data.asOf,now,30*60_000))return item;
  // 90% is a hit on both the operating dashboard and the new report.
  return {...item,credit:bandPoints(pct,0,HOUSE_SCORE_START)!/10,detail:pct+'% occupied · target 90% · '+clock.format(new Date(data.asOf))};
}

const barSales=()=>unknown('Bar','sales','Bar sales pace');
async function pace(date:string,now:Date):Promise<HouseScoreInput>{
  const item=barSales();
  if(localDate(now)!==date)return {...item,credit:'PENDING',detail:'Overnight sales settle at the 07:00 close'};
  const monday=operatingWeek(date).monday;
  const [live,doc]=await Promise.all([
    evidence(()=>readParrotLivePopulation(date)),
    evidence(()=>readSharedDocumentFields('parrot-week-'+monday,['paceModel','week','source']))
  ]);
  const model=doc?.state as {paceModel?:BarPaceModel;week?:{monday:string};source?:string}|undefined;
  const s=live?.sales;
  if(!s||s.freshness!=='LIVE'||!validTime(s.asOf,now,grace)||operatingDateFor(new Date(s.asOf))!==date||
     !s.hourly.every(h=>Number.isFinite(h.revenue))||s.coverage.truncated)return item;
  const amount=s.hourly.filter(h=>h.hour>='07:00').reduce((n,h)=>n+h.revenue,0);
  const target=barDailyGoal(date);
  if(amount>=target)return {...item,credit:1,detail:'Daily sales target met'};
  if(!model?.paceModel||model.week?.monday!==monday||model.source!=='parrot')return item;
  const localTime=clock.format(new Date(s.asOf));
  const {expectedRevenue}=evaluateBarLivePace({revenue:amount,localTime,dailyTarget:target,model:model.paceModel});
  if(!expectedRevenue)return {...item,credit:'PENDING',detail:'Pace not established yet'};
  const credit=Math.min(1,Math.max(0,amount/expectedRevenue));
  return {...item,credit,detail:credit===1?'On pace at '+localTime:Math.floor(credit*100)+'% of expected sales at '+localTime};
}

// Read the same dated booking evidence as Overview. During the overnight
// shift use the operating date's archived snapshot, never tomorrow's guests.
async function bookedToday(date:string,now:Date){
  const [snapshot,membership]=await Promise.all([
    readCloudbedsDobSnapshot(date),readCanonicalData<CloudbedsTodaySnapshot>('pms-today',property)
  ]);
  if(snapshot?.date!==date)return null;
  const {bookedBirthdays}=canonicalBirthdayProjection(snapshot,membership);
  if(!bookedBirthdays)return null;
  return bookedBirthdayRows(bookedBirthdays,date,now.getTime()).filter(row=>row.birthdayDate===date);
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
    if(due)follow={...follow,credit:due.total?due.met/due.total:'NA',detail:due.total?due.met+'/'+due.total+' followed up by the promised time':'No follow-ups due'};
  }
  let birthdayClose:ScoreRecord['birthdayClose'];
  let birthday=unknown('Front Desk','birthday','Birthday preflight');
  if(booked?.length)birthday.preflightCount=booked.length;
  if(doc?.scope==='guest-moments'&&doc.state&&typeof doc.state==='object'&&!Array.isArray(doc.state)){
    const moments=projectGuestMomentPrivacy(normalizeGuestMomentState(doc.state),doc.state);
    const plans=Object.values(moments);
    const b=birthdayCare(plans,[date]);
    if(b){
      const due=b.total;
      if(b.pending)birthdayClose={met:b.met,total:b.total+b.pending};
      // A booking is a preflight even before a plan exists. Only eligible
      // saved outcomes count for Front Desk. Never duplicate a matching plan.
      const unmatched=booked?.filter(g=>!plans.some(p=>p.kind==='BIRTHDAY'&&!p.celebrationForKey&&
        p.birthdayDate===date&&p.reservationID===g.reservationID&&p.guestID===g.guestID))??[];
      const count=due+b.pending+b.late+unmatched.length;
      const unverified=unmatched.some(g=>g.phase!=='CURRENT'||g.stayStatus!=='In house');
      const detail=[
        due||b.pending?b.met+'/'+(due+b.pending)+' outcomes recorded, including guest preferences':'',
        b.pending?b.pending+' due at close':'',
        b.late?b.late+' discovered late · excluded':'',
        unmatched.length?unmatched.length+' booked without a plan'+(unverified?' · guest presence unconfirmed':''):''
      ].filter(Boolean).join(' · ');
      birthday={...birthday,...(count?{preflightCount:count}:{}),
        label:count>1?'Birthday preflights':'Birthday preflight',
        credit:due?b.met/due:b.pending?'PENDING':!booked&&!count?'UNCONFIRMED':'NA',
        detail:detail||(booked?'No eligible birthday plans recorded':'Birthday bookings unavailable')};
    }
  }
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
  const inputs=[occupancy,bar,...base,...front.items,...events];
  const score=houseDayScore(date,now.toISOString(),'LIVE',inputs);
  return {version:2,property,score,...(front.birthdayClose?{birthdayClose:front.birthdayClose}:{})};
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
  const [bar,archive]=await Promise.all([closedBarChecks(date,new Date(boundary)),evidence(()=>sales([date]))]);
  const net=archive?.find(day=>day.date===date)?.net;
  const settled=typeof net==='number'&&Number.isFinite(net);
  // Allow the existing Parrot archive to finish. A missed feed is not zero sales.
  if(!settled&&now.getTime()-boundary<30*60_000)return 'AWAITING_SALES';
  const inputs=row.score.items.map((item):HouseScoreInput=>{
    const {area,key,label,detail,credit,preflightCount}=item;
    const input={area,key,label,detail,credit,...(preflightCount?{preflightCount}:{})};
    if(area==='Bar'){
      if(key!=='sales')return bar.find(r=>r.key===key)??unknown(area,key,label);
      if(!settled)return unknown(area,key,'Bar sales target');
      const met=net>=barDailyGoal(date);
      return {area,key,label:'Bar sales target',credit:met?1:0,detail:met?'Daily target met':'Closed below daily target'};
    }
    if(key==='birthday'&&row.birthdayClose){
      const {met,total}=row.birthdayClose;
      return {...input,detail:met+'/'+total+' outcomes recorded by close, including guest preferences',credit:met/total};
    }
    if(key==='birthday'&&credit==='PENDING'){
      return {...input,detail:'No outcome recorded by close',credit:0};
    }
    if((key==='maintenance'||key==='exceptions')&&credit==='PENDING'){
      return {area,key,label,detail,credit:'NA'};
    }
    return input;
  });
  const score=houseDayScore(date,row.score.asOf,'CLOSED',inputs);
  await save({version:1,property,score},doc);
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
