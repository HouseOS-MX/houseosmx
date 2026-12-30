import {occurrenceWork} from '@/domain/weekly-action-dates';
import {eventStage} from '@/domain/event-board';
import {BAR_REPORT_PROPERTY as property,emptyBarDay,type BarReportDay} from '@/domain/bar-performance-report';
import {accommodationPerformanceValues,type AccommodationPerformance} from '@/domain/accommodation-performance';
import {stayAdr,type StayCharges} from '@/domain/private-stay-rate';
import {savedStayLedger} from './private-stay-rate';
import {GUEST_JOURNEYS_DOMAIN,GUEST_JOURNEYS_SOURCE,readGuestJourneys} from '@/domain/guest-journeys';
import {closedDates,localDate,readIndependent,readWeeklyReviews,type ScoreSource,type ScoreDay} from '@/domain/house-scorecard';
import {serviceCases,readiness,birthdayCare} from '@/domain/scorecard-service';
import {projectGuestMomentPrivacy,normalizeGuestMomentState} from '@/domain/guest-moments';
import {readBedInspectionEvents} from './binding-store';
import {inspectionHistoryScope,type Observation} from './turnover-inspection-history';
import {caseReportDay,guestCasesReport} from '@/domain/guest-case-report';
import {eventPerformanceRows} from '@/domain/event-performance';
import {shiftServiceDate} from '@/domain/reporting-period';
import type {CalendarEvent,EventPlan,ScheduleAssignment} from '@/domain/tools';
import type {GuestCase} from '@/domain/types';
import {readCanonicalDataMany,type CanonicalResult} from './canonical-data';
import {closedDayPicture} from './overview-closed-day';
import type {DailyFinancialFact} from '@/domain/financial';
import {readDailyDob} from './daily-dob';
import {readHostelworldReputation} from './hostelworld-reputation';
import {getSharedDocumentsRaw,getSharedDocumentRaw,readSharedDocumentFields} from './house-store';
import {archivedBarReportDay} from './bar-performance-report';
import {getArchivedParrotDays} from './parrot-history-read';
import {readOvernightSales} from './bar-overnight-sales';
import {operatingRows,type ReviewRights} from './house-scorecard-operations';
import {readStaffGuestSignals} from './three-s-read';
import {barReportDates,previousWeekdays} from '@/domain/bar-performance-report';
import {parrotLiveScope,readParrotLivePopulation} from './parrot-live-population';
import {closedScores} from './house-score-record';
import {HOUSE_SCORE_START} from '@/domain/house-day-score';
import {savedBarGame} from './bar-performance-game';

export const scoreReferenceScope='house-scorecard-reference-v1:'+property;
export const scoreReviewsScope='house-scorecard-hostelworld-v1:'+property;
const roomKey=(d:string)=>'accommodation-report-v2-'+d+'-'+d;
const dailyKey=(d:string)=>'financial-daily-'+d;
const optional=async<T>(read:()=>Promise<T>)=>{try{return await read()}catch{return null}};
const finite=(x:unknown)=>typeof x==='number'&&Number.isFinite(x)?x:null;

// This daily fact retains the same Cloudbeds property percentage when a later
// reporting refresh fails. Room type percentages have different denominators.
function savedOccupancy(date:string,records:Map<string,CanonicalResult<unknown>>|null,now:Date){
  const key=dailyKey(date),row=records?.get(key),fact=row?.data as DailyFinancialFact|undefined;
  const close=Date.parse(date+'T00:00:00-06:00')+86400000;
  const closed=(at:string)=>Number.isFinite(Date.parse(at))&&Date.parse(at)>=close&&Date.parse(at)<=now.getTime();
  if(!row||row.sync.domain!==key||row.sync.serviceDate!==date||row.sync.scope!=='canonical:'+property+':'+key||
    row.sync.source!=='CLOUDBEDS_DAILY_FINANCIAL+PARROT_POS'||!closed(row.sync.syncedAt)||
    fact?.schemaVersion!==1||fact.property?.id!==property||fact.date!==date||fact.currency!=='MXN'||
    !closed(fact.asOf)||fact.completeness!=='COMPLETE'||fact.sources?.cloudbeds?.status!=='LIVE')return null;
  const pct=finite(fact.rooms?.occupancyPct);
  return pct!==null&&pct>=0&&pct<=100?pct:null;
}

export function roomValues(date:string,records:Map<string,CanonicalResult<unknown>>|null,now:Date,stay:StayCharges|null=null){
  const occupancy=closedDayPicture(date,property,records,now).data?.occupancyPct??savedOccupancy(date,records,now);
  const row=records?.get(roomKey(date)),m=row?.data as AccommodationPerformance|undefined;
  const afterClose=(at:string|null)=>!!at&&Date.parse(at)>=Date.parse(date+'T00:00:00-06:00')+86400000&&Date.parse(at)<=now.getTime();
  const valid=row?.sync.scope==='canonical:'+property+':'+roomKey(date)&&row.sync.source==='CLOUDBEDS_FILTERED_REPORT_110'&&
    row.sync.serviceDate===date&&afterClose(row.sync.syncedAt)&&m?.schemaVersion===2&&m.reportId===110&&
    m.propertyId===property&&m.currency==='MXN'&&m.startDate===date&&m.endDate===date&&m.serviceState==='CLOSED'&&
    m.completeness==='COMPLETE'&&m.freshness==='CURRENT'&&afterClose(m.asOf)&&m.dorm&&m.private;
  const matched=stay&&(m?.private?.roomsSold==null||stay.sold===m.private.roomsSold)?stay:null;
  const v=accommodationPerformanceValues(valid&&m?{...m,private:{...m.private,stay:matched}}:null);
  return [occupancy,v.dormOccupancy,v.dormAbr,v.dormRevPab,v.privateOccupancy,stayAdr(matched),v.privateRevpar].map(finite);
}

// A service night needs both halves. A sales-only overnight receipt cannot establish drink units.
export function paidDrinks(d:BarReportDay){
  if(d.hours.length!==24||d.net===null)return null;
  let count=0;
  for(const h of d.hours){
    if(!h.products||h.products.length===0&&h.net!==0)return null;
    for(const p of h.products){
      const qty=p.units-p.zeroUnits;
      if(qty===0)continue;
      if(!Number.isFinite(qty)||qty<0||p.net<=0)return null;
      const category=p.category?.trim().toLowerCase()??'';
      if(/^(food|comida|snacks?|merchandise|merch|retail|tienda)$/.test(category))continue;
      if(!/^(beer-wine|apapacho classics and specials|shots?|soft drinks?|refrescos|bebidas sin alcohol|cocktails?|beer|wine|spirits|cervezas)$/.test(category))return null;
      count+=qty;
    }
  }
  return count;
}

export async function sales(dates:string[]){
  const next=shiftServiceDate(dates.at(-1)!,1);
  const archives=await getArchivedParrotDays(dates[0],next,true);
  const scope=parrotLiveScope(next);
  const saved=archives.has(next)?null:await optional(()=>readSharedDocumentFields(scope,['overnightSales']));
  const overnight=readOvernightSales((saved?.state as {overnightSales?:unknown})?.overnightSales,next);
  return dates.map(date=>{
    const d=archivedBarReportDay(date,archives,undefined,undefined,overnight);
    const paid=d.hours.every(h=>h.positiveChecks!==null)?d.hours.reduce((n,h)=>n+h.positiveChecks!,0):null;
    return {date,net:d.net,drinks:paidDrinks(d),paid};
  });
}

export function activitiesOn(date:string,tools:unknown):Pick<ScoreDay,'activities'|'unlinkedShifts'>{
  const t=tools as {calendarEvents:CalendarEvent[];eventPlans:EventPlan[];scheduleAssignments:ScheduleAssignment[]};
  const missing={activities:null,unlinkedShifts:null};
  if(!Array.isArray(t?.calendarEvents)||!Array.isArray(t.eventPlans))return missing;
  const published=t.calendarEvents.filter(e=>e.date===date&&e.status==='PUBLISHED'&&!e.briefArchive&&!e.recurrenceArchived&&['ACTIVITY','EVENT'].includes(e.type));
  const ids=new Set(published.map(e=>e.id));
  if(ids.size!==published.length||published.some(e=>!e.id||typeof e.title!=='string'||t.eventPlans.filter(p=>p.eventId===e.id).length>1))return missing;
  const activities=published.map(e=>{
    const p=t.eventPlans.find(item=>item.eventId===e.id);
    // Same promotion vocabulary as the dated Bar Performance report. Exclusions are not obligations.
    const dated=p?.departmentWork&&occurrenceWork(e,p.departmentWork);
    const all=dated?.filter(w=>w.executionRequired!==false&&eventStage(e,w)!=='after'&&/invit|promot|check.?in|announce/i.test(w.task));
    const invites=all&&new Set(all.map(w=>w.id)).size===all.length&&all.every(w=>w.id&&['DONE','OPEN','BLOCKED'].includes(w.status))?all:null;
    const [outcome]=eventPerformanceRows([e],p?[p]:[]);
    const work=dated?.filter(w=>w.executionRequired!==false&&eventStage(e,w)!=='after');
    return {title:e.title,tasks:work?{done:work.filter(w=>w.status==='DONE').length,total:work.length}:undefined,required:invites?.length??null,done:invites?.filter(w=>w.status==='DONE').length??null,
      filed:!!p?.debrief&&[p.debrief.worked,p.debrief.improve,p.debrief.surprised,p.debrief.nextChange,p.debrief.notes].some(s=>s?.trim()),
      participants:finite(outcome.participants),revenue:finite(outcome.eventBarRevenue)};
  });
  const unlinkedShifts=Array.isArray(t.scheduleAssignments)?t.scheduleAssignments.filter(s=>s.date===date&&s.status==='PUBLISHED'&&s.function==='Activities'&&(!s.activityId||!ids.has(s.activityId))).length:null;
  return {activities,unlinkedShifts};
}

export async function inspectionEvidence(dates:string[],now:Date){
  const [events,docs]=await Promise.all([
    readBedInspectionEvents(dates[0]+'T00:00:00.000Z',shiftServiceDate(dates.at(-1)!,2)+'T00:00:00.000Z'),
    getSharedDocumentsRaw(dates.map(inspectionHistoryScope))
  ]);
  const history=new Map<string,Observation[]>();
  for(const d of dates){
    const doc=docs.get(inspectionHistoryScope(d));
    if(!doc)continue;
    const rows=(doc.state as {rows:Observation[]}).rows;
    if(doc.scope!==inspectionHistoryScope(d)||!Array.isArray(rows))return null;
    history.set(d,rows);
  }
  return readiness(history,events,now);
}
async function birthdayEvidence(dates:string[]){
  const doc=await getSharedDocumentRaw('guest-moments');
  if(doc?.scope!=='guest-moments'||!doc.state||typeof doc.state!=='object'||Array.isArray(doc.state))return null;
  const moments=projectGuestMomentPrivacy(normalizeGuestMomentState(doc.state),doc.state);
  return birthdayCare(Object.values(moments),dates);
}
async function complaints(from:string,to:string,dates:string[]){
  const doc=await readSharedDocumentFields('house',['guestCases']);
  const cases=(doc?.state as {guestCases?:GuestCase[]})?.guestCases;
  if(doc?.scope!=='house'||!Array.isArray(cases))return null;
  const report=guestCasesReport(cases.filter(c=>['Complaint','Guest complaint'].includes(c.category)),{startDate:from,endDate:to,status:'ALL'},property);
  const opened=report.rows.filter(c=>c.openedAt&&caseReportDay(c.openedAt)>=from&&caseReportDay(c.openedAt)<=to);
  const openDates=opened.filter(c=>c.status!=='RESOLVED').map(c=>caseReportDay(c.openedAt!));
  const otherOpen=guestCasesReport(cases.filter(c=>c.category==='Staff interaction'),{startDate:from,endDate:to,status:'OPEN'},property)
    .rows.filter(c=>c.openedAt&&caseReportDay(c.openedAt)>=from&&caseReportDay(c.openedAt)<=to).length;
  const service=await optional(async()=>serviceCases(cases,dates));
  return {service,summary:{openDates,otherOpen,count:opened.length,open:opened.filter(c=>c.status!=='RESOLVED').length,unplaced:report.unplaced+report.rows.filter(c=>!c.openedAt).length}};
}


export async function roomRecords(dates:string[],now:Date){
  if(!dates.length)return null;
  const rows=await readCanonicalDataMany<unknown>(dates.flatMap(d=>['reporting-'+d,roomKey(d)]),property);
  const missing=dates.filter(d=>closedDayPicture(d,property,rows,now).data?.occupancyPct==null);
  if(missing.length){
    const saved=await optional(()=>readCanonicalDataMany<unknown>(missing.map(dailyKey),property));
    for(const [key,row] of saved??[])rows.set(key,row);
  }
  return rows;
}
async function liveSales(date:string,now:Date){
  const {sales:s}=await readParrotLivePopulation(date);
  if(s.date!==date||s.coverage.truncated||!(Date.parse(s.asOf)<=now.getTime())||Date.parse(s.asOf)<Date.parse(date+'T07:00:00-06:00')||
    localDate(new Date(s.asOf))!==date||s.hourly.some(h=>!/^([01]\d|2[0-3]):00$/.test(h.hour)||!Number.isFinite(h.revenue))||
    Math.abs(s.hourly.reduce((n,h)=>n+h.revenue,0)-s.summary.revenue)>.02)return null;
  return {date,at:s.asOf,amount:s.hourly.filter(h=>h.hour>='07:00').reduce((n,h)=>n+h.revenue,0)};
}
async function signals(){
  const data=await readStaffGuestSignals(false);
  if(data.sourceStatus!=='CURRENT'||data.attention===null)return null;
  return {attention:data.attention,topics:(data.items??[]).map(row=>row.category||'Guest experience')};
}

// The independent file still supplies Social Rank. Guest Journeys follows
// Overview's verified rolling cohort, never an old snapshot in that file.
async function scorecardReferences(today:string){
  const [reference,journey]=await Promise.all([
    optional(async()=>readIndependent((await getSharedDocumentRaw(scoreReferenceScope))?.state,today)),
    optional(async()=>{
      const report=(await readCanonicalDataMany<unknown>([GUEST_JOURNEYS_DOMAIN],property)).get(GUEST_JOURNEYS_DOMAIN);
      const data=report?.sync.source===GUEST_JOURNEYS_SOURCE?readGuestJourneys(report.data,today):null;
      return data?{from:data.from,through:data.through,guests:data.uniqueCdmx,reached:data.reachedPuebla}:null;
    })
  ]);
  return {...(reference??{social:null}),journey};
}

export async function readScorecard(from:string,to:string,rights:ReviewRights,now=new Date()):Promise<ScoreSource>{
  const today=localDate(now),dates=closedDates(from,to,now),all=barReportDates(from,to,today);
  const prior=previousWeekdays(from,to);
  const previous=dates.map((_,i)=>shiftServiceDate(prior.start,i));
  // Keep the 80-key store bound and preserve the selected period if comparison evidence fails.
  const [rooms,pos,games,dob,tools,reference,hw,cases,earlier,oldSales,oldDob,topics,openSales,weeklyReviews,ledger,inspections,birthdays]=await Promise.all([
    optional(()=>roomRecords(dates,now)),dates.length?optional(()=>sales(dates)):null,
    dates.length?optional(()=>savedBarGame(dates.map(emptyBarDay))):null,
    optional(()=>readDailyDob(all,property,today)),
    optional(()=>readSharedDocumentFields('tools',['calendarEvents','eventPlans',...(rights.schedule?['scheduleAssignments','schedulePublications']:[])])),
    scorecardReferences(today),
    optional(()=>readHostelworldReputation(property)),optional(()=>complaints(from,to,dates)),
    optional(()=>roomRecords(previous,now)),previous.length?optional(()=>sales(previous)):null,
    previous.length?optional(()=>readDailyDob(previous,property,today)):null,optional(signals),
    all.includes(today)?optional(()=>liveSales(today,now)):null,
    optional(async()=>{
      const doc=await getSharedDocumentRaw(scoreReviewsScope);
      return doc?.scope===scoreReviewsScope?readWeeklyReviews(doc.state,today)?.filter(row=>dates.includes(row.date))??null:null;
    }),savedStayLedger(today),
    dates.length&&rights.inspections?optional(()=>inspectionEvidence(dates,now)):null,
    dates.length&&rights.moments?optional(()=>birthdayEvidence(dates)):null
  ]);
  const state=tools?.scope==='tools'?tools.state:null;
  const [operations,dailyScores]=await Promise.all([
    operatingRows(all,state,rights,now),to>=HOUSE_SCORE_START?optional(()=>closedScores(dates,now,rights)):null
  ]);
  function capture(date:string,rows:typeof dob){
    const a=rows?.find(v=>v.date===date);
    return a?.observedAt&&!a.auditUnavailable&&a.guests>0?{guests:a.guests,captured:a.captured,partial:a.partial}:null;
  }
  function measures(date:string,records:typeof rooms,bar:typeof pos,rows:typeof dob){
    const m=records?.get(roomKey(date))?.data as AccommodationPerformance|undefined;
    const saved=ledger?.get(date);
    const privateStay=saved&&(m?.private?.roomsSold==null||saved.sold===m.private.roomsSold)?saved:null;
    const p=bar?.find(v=>v.date===date),rooms=roomValues(date,records,now,privateStay);
    const mix=m&&[1,2,3,4,6].some(i=>rooms[i]!==null)?[
      {sold:finite(m.dorm.soldAccommodations),capacity:finite(m.dorm.sourceCapacity),revenue:finite(m.dorm.revenue)},
      {sold:finite(m.private.roomsSold),capacity:finite(m.private.sourceCapacity),revenue:finite(m.private.revenue)}]:undefined;
    return {date,rooms,mix,...(privateStay?{privateStay}:{}),net:p?.net??null,paid:p?.paid??null,dob:capture(date,rows)};
  }
  const days=dates.map(date=>{
    const closing=operations.find(v=>v.date===date)?.checks?.filed??null;
    return {...measures(date,rooms,pos,dob),drinks:pos?.find(v=>v.date===date)?.drinks??null,entries:games?.find(v=>v.date===date)?.taps??null,
      ...activitiesOn(date,state),closing};
  });
  const pending=all.slice(days.length).map(date=>({date,dob:capture(date,dob),activities:activitiesOn(date,state).activities}));
  const last=hw?.latest;
  const rating=last?.propertyId===property&&last.observedDate<=today&&finite(last.rating)!==null&&last.rating>=0&&last.rating<=10?
    {date:last.observedDate,rating:last.rating,freshness:hw!.freshness}:null;
  const reviews=hw?.state?.snapshots.filter(r=>r.propertyId===property&&r.observedDate<=today&&Number.isSafeInteger(r.reviewCount)&&r.reviewCount>=0)
    .slice(-3).map(r=>({date:r.observedDate,count:r.reviewCount}));
  return {from,to,propertyId:property,today,...(to>=HOUSE_SCORE_START?{dailyScores:dailyScores??[]}:{}),created:now.toISOString(),days,independent:reference,rating,weeklyReviews,
    experience:{cases:cases?.service??null,inspections,birthdays},complaints:cases?.summary??null,operations,pending,signals:topics,reviews,openSales,previous:previous.map(d=>measures(d,earlier,oldSales,oldDob))};
}
