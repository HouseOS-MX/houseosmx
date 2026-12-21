import type {CloudbedsFinancialPulse} from "@/server/cloudbeds-finance";
import {getCanonicalCloudbedsReporting} from "@/server/cloudbeds-sync";
import {getSharedDocument} from "@/server/house-store";
import type {ParrotWeekSnapshot} from "@/server/parrot-week";
import type {StoredUser} from "@/server/house-store";
import {userHasPermissionResolved} from "@/server/access-control";
import {readCanonicalData,readCanonicalDataMany,type CanonicalResult} from "@/server/canonical-data";
import {type CloudbedsRevenueReporting} from "@/server/cloudbeds-reporting-revenue";
import {getFastParrotWeekSnapshot} from "@/server/parrot-week-fast";
import {getArchivedParrotDays} from "@/server/parrot-history-read";
import {barDailyGoal,barWeeklyGoal} from "@/domain/bar-goals";
import {confirmedBarWeekFacts} from "@/domain/bar-performance";
import {evaluateBarLivePace} from "@/domain/bar-live-pace";
import {evaluateBarMonthlyPace} from "@/domain/bar-monthly-pace";
import {monthlyBarDiscounts,type MonthlyDiscountDay} from '@/domain/bar-monthly-discounts';
import {evaluateBarWeeklyPace} from "@/domain/bar-weekly-pace";
import {combineWeeklyRevenueStates,evaluateBedRevenueYoYPace,evaluateDiscountReview,evaluateWeeklyRevenueComponent,unavailablePace,type OverviewFinancialPulse,type OverviewRevenuePeriod,type OverviewRevenueSection,type OverviewSeriesPoint,type OverviewSourceState,type WeeklyRevenueComponent} from "@/domain/overview-financial-pulse";
import {operatingWeek} from "@/domain/operating-week";
import type {DailyFinancialFact} from "@/domain/financial";
import {ensureCompletedBedFinancialFacts} from "@/server/financial-history";
import {liveSourceRefreshAllowed} from './live-source-policy';

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const PROPERTY_NAME="Apapacho Hostal";
const TZ="America/Mexico_City";
const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
const shiftDate=(date:string,days:number)=>{const [y,m,d]=date.split("-").map(Number);return new Date(Date.UTC(y,m-1,d+days,12)).toISOString().slice(0,10)};
const MAX_COMPARISON_DAYS=31;
export const boundedFinancialDates=(start:string,end:string,maxDays=MAX_COMPARISON_DAYS)=>{const rows:string[]=[];for(let value=start;value<=end;value=shiftDate(value,1)){if(rows.length>=maxDays)throw new Error(`Financial comparison window exceeds ${maxDays} service dates.`);rows.push(value)}return rows};
const local=()=>{const parts=new Intl.DateTimeFormat("en-CA",{timeZone:TZ,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date()),get=(type:Intl.DateTimeFormatPartTypes)=>parts.find(part=>part.type===type)?.value||"00";return{date:`${get("year")}-${get("month")}-${get("day")}`,time:`${get("hour")}:${get("minute")}`}};
const monday=(date:string)=>{const day=new Date(`${date}T12:00:00Z`).getUTCDay();return shiftDate(date,-((day+6)%7))};
const isoWeekMonday=(weekYear:number,weekNumber:number)=>{const jan4=`${weekYear}-01-04`,candidate=shiftDate(monday(jan4),(weekNumber-1)*7),week=operatingWeek(candidate);return week.weekYear===weekYear&&week.weekNumber===weekNumber?candidate:null};
const previousYearDate=(date:string)=>{const [year,month,day]=date.split("-").map(Number),candidate=new Date(Date.UTC(year-1,month-1,day,12));return candidate.getUTCMonth()===month-1?candidate.toISOString().slice(0,10):`${year-1}-02-28`};
const monthEnd=(date:string)=>{const [year,month]=date.split("-").map(Number);return new Date(Date.UTC(year,month,0,12)).toISOString().slice(0,10)};
const restricted=(reason:string):OverviewRevenueSection=>({available:false,reason,periods:[]});
const stateFromCloudbeds=(status:string,amount:number|null):OverviewSourceState=>amount===null?"UNAVAILABLE":status==="LIVE"?"LIVE":status==="PARTIAL"?"PARTIAL":"UNAVAILABLE";

type RetainedFinancialMap=Map<string,CanonicalResult<unknown>>;
const retainedDaily=(retained:RetainedFinancialMap,date:string)=>retained.get(`financial-daily-${date}`) as CanonicalResult<DailyFinancialFact>|undefined;
function retainedRoomSeries(retained:RetainedFinancialMap,startDate:string,endDate:string,todayValue:number|null,todayState:OverviewSourceState){
  return boundedFinancialDates(startDate,endDate).map(date=>{
    if(date===endDate)return{date,value:todayValue,state:todayState} satisfies OverviewSeriesPoint;
    const result=retainedDaily(retained,date),value=result?.data.revenue.roomRevenue??null;
    const state:OverviewSourceState=!result?"MISSING":value===null?"INCOMPLETE":result.data.sources.cloudbeds.status==="LIVE"?"COMPLETE":"PARTIAL";
    return{date,value,state} satisfies OverviewSeriesPoint;
  });
}

function retainedCompletedRoomSeries(retained:RetainedFinancialMap,startDate:string,endDate:string){
  if(endDate<startDate)return[];
  return boundedFinancialDates(startDate,endDate).map(date=>{const result=retainedDaily(retained,date),value=result?.data.revenue.roomRevenue??null;return{date,value,state:result&&value!==null&&result.data.sources.cloudbeds.status==="LIVE"?"COMPLETE":"MISSING"} satisfies OverviewSeriesPoint});
}

function priorYearCompletedMonthReference(retained:RetainedFinancialMap,date:string){
  const priorEnd=monthEnd(previousYearDate(date));
  const result=retained.get(`reporting-${priorEnd}`) as CanonicalResult<CloudbedsRevenueReporting>|undefined;
  return result?.data.status==="LIVE"?result.data.monthToDate.roomRevenue:null;
}

function retainedPeriod(key:"WEEK",label:string,series:OverviewSeriesPoint[],basis:string):OverviewRevenuePeriod{
  const eligible=series.filter(point=>point.value!==null&&["COMPLETE","LIVE"].includes(point.state));
  return{key,label,amount:eligible.length?round(eligible.reduce((sum,point)=>sum+(point.value??0),0)):null,currency:"MXN",state:eligible.length===series.length?"LIVE":eligible.length?"PARTIAL":"UNAVAILABLE",source:"Cloudbeds Daily Financial · retained selected-date facts",basis,coverage:{available:eligible.length,required:series.length,label:`${eligible.length}/${series.length} service dates retained`},pace:unavailablePace("Pace not established · no approved intraperiod lodging expectation curve"),comparison:{value:null,label:"Same-period comparison unavailable"},series};
}

async function retainedBedReport(date:string):Promise<CanonicalResult<CloudbedsRevenueReporting>|null>{
 const documents=await readCanonicalDataMany<unknown>([`reporting-${date}`,"finance-today"],PROPERTY_ID);
 const report=documents.get(`reporting-${date}`) as CanonicalResult<CloudbedsRevenueReporting>|undefined;
 const finance=documents.get("finance-today") as CanonicalResult<CloudbedsFinancialPulse>|undefined;
 const fallback=finance?.data.revenueReporting.date===date?{...finance,data:finance.data.revenueReporting}:null;
 const candidates=[report?.data.date===date?report:null,fallback].filter((value):value is CanonicalResult<CloudbedsRevenueReporting>=>Boolean(value&&(value.data.today.roomRevenue!==null||value.data.monthToDate.roomRevenue!==null)));
 return candidates.sort((a,b)=>Date.parse(b.sync.syncedAt)-Date.parse(a.sync.syncedAt))[0]??null;
}

function bedComparisonScope(date:string){
  const currentWeek=operatingWeek(date),weekStart=currentWeek.monday,monthStart=`${date.slice(0,8)}01`,completedEnd=shiftDate(date,-1),priorMonthStart=previousYearDate(monthStart),priorCompletedEnd=previousYearDate(completedEnd);
  const weeklyCurrentDates=completedEnd>=weekStart?boundedFinancialDates(weekStart,completedEnd,7):[],priorWeekStart=isoWeekMonday(currentWeek.weekYear-1,currentWeek.weekNumber),weeklyComparisonDates=priorWeekStart?weeklyCurrentDates.map((_,index)=>shiftDate(priorWeekStart,index)):[];
  const retainedDates=[...new Set([
    ...boundedFinancialDates(weekStart,date,7),...boundedFinancialDates(monthStart,date),
    ...(completedEnd>=monthStart?boundedFinancialDates(monthStart,completedEnd):[]),
    ...(priorCompletedEnd>=priorMonthStart?boundedFinancialDates(priorMonthStart,priorCompletedEnd):[]),
    ...weeklyCurrentDates,...weeklyComparisonDates,
  ])];
  return {currentWeek,weekStart,monthStart,completedEnd,priorMonthStart,priorCompletedEnd,weeklyCurrentDates,weeklyComparisonDates,retainedDates};
}

/** Uses the original bounded recovery mechanism only under the shared producer. */
export async function refreshOverviewBedFinancialFacts(){
  if(!liveSourceRefreshAllowed('CLOUDBEDS',PROPERTY_ID))throw new Error('Shared Cloudbeds refresh ownership is required.');
  const date=local().date,{retainedDates,weeklyCurrentDates,weeklyComparisonDates}=bedComparisonScope(date),dates=[...new Set([...weeklyCurrentDates,...weeklyComparisonDates,...retainedDates.filter(day=>day<date)])];
  const retained=await readCanonicalDataMany<unknown>(dates.map(day=>`financial-daily-${day}`),PROPERTY_ID) as RetainedFinancialMap;
  await ensureCompletedBedFinancialFacts(dates,retained);
  return {required:dates.length,confirmed:dates.filter(day=>{const fact=retainedDaily(retained,day)?.data;return fact?.date===day&&fact.property.id===PROPERTY_ID&&fact.sources.cloudbeds.status==='LIVE'&&typeof fact.revenue.roomRevenue==='number'&&Number.isFinite(fact.revenue.roomRevenue)}).length};
}

async function bedSection(retainedOnly=false){
  const now=local(),{currentWeek,weekStart,monthStart,completedEnd,priorMonthStart,priorCompletedEnd,weeklyCurrentDates,weeklyComparisonDates,retainedDates}=bedComparisonScope(now.date),stored=retainedOnly?await retainedBedReport(now.date):await getCanonicalCloudbedsReporting(now.date);
  if(!stored)throw new Error("No confirmed DFR value for this date.");
  const report=stored.data;
  const todayValue=report.today.roomRevenue,todayState=retainedOnly||stored.sync.freshness==="STALE"?"STALE":stateFromCloudbeds(report.status,todayValue);
  const priorReportDomain=`reporting-${monthEnd(previousYearDate(now.date))}`;
  const retained=await readCanonicalDataMany<unknown>([...retainedDates.map(date=>`financial-daily-${date}`),priorReportDomain],PROPERTY_ID) as RetainedFinancialMap;
  const weekSeries=retainedRoomSeries(retained,weekStart,now.date,todayValue,todayState),monthSeries=retainedRoomSeries(retained,monthStart,now.date,todayValue,todayState);
  const currentComparable=completedEnd>=monthStart?retainedCompletedRoomSeries(retained,monthStart,completedEnd):[],previousComparable=priorCompletedEnd>=priorMonthStart?retainedCompletedRoomSeries(retained,priorMonthStart,priorCompletedEnd):[];
  const priorFullMonth=priorYearCompletedMonthReference(retained,now.date),weeklyCurrent=weeklyCurrentDates.length?retainedCompletedRoomSeries(retained,weeklyCurrentDates[0],weeklyCurrentDates.at(-1)!):[],weeklyComparison=weeklyComparisonDates.length?retainedCompletedRoomSeries(retained,weeklyComparisonDates[0],weeklyComparisonDates.at(-1)!):[];
  const today:OverviewRevenuePeriod={key:"TODAY",label:"Today",amount:todayValue,currency:"MXN",state:todayState,source:"Cloudbeds Daily Financial Report · roomRevenue",basis:`Selected service date ${now.date} · current-day result is provisional`,coverage:{available:todayValue===null?0:1,required:1,label:todayValue===null?"Selected-date roomRevenue unavailable":"Selected-date roomRevenue available"},pace:unavailablePace("Pace not established · current-day lodging pace is not approved"),comparison:{value:null,label:"Same-date comparison unavailable"},series:[{date:now.date,value:todayValue,state:todayState}]};
  const week=retainedPeriod("WEEK","This week",weekSeries,`Service dates ${weekStart} → ${now.date}; missing retained dates stay missing`);
  const monthValue=report.monthToDate.roomRevenue;
  const pace=evaluateBedRevenueYoYPace({current:currentComparable,previous:previousComparable,currentLabel:`${monthStart} → ${completedEnd}`,previousLabel:`${priorMonthStart} → ${priorCompletedEnd}`});
  const priorComparableValue=pace.expected;
  const month:OverviewRevenuePeriod={key:"MONTH",label:"This month",amount:monthValue,currency:"MXN",state:retainedOnly||stored.sync.freshness==="STALE"?"STALE":stateFromCloudbeds(report.status,monthValue),source:"Cloudbeds Daily Financial Report · month_to_date.room_revenue",basis:`Displayed MTD includes provisional ${now.date}; YoY pace compares completed service dates ${monthStart} → ${completedEnd} only`,coverage:{available:monthSeries.filter(point=>point.value!==null).length,required:monthSeries.length,label:`${monthSeries.filter(point=>point.value!==null).length}/${monthSeries.length} daily facts retained for the sparkline; total is direct Cloudbeds MTD`},pace,comparison:{value:priorComparableValue,label:`Prior-year comparable completed dates ${priorMonthStart} → ${priorCompletedEnd}`,fullMonthValue:priorFullMonth,fullMonthLabel:`Completed prior-year month through ${monthEnd(priorMonthStart)}`},series:monthSeries};
  const weekly=evaluateWeeklyRevenueComponent({current:weeklyCurrent,comparison:weeklyComparison,source:"Cloudbeds Daily Financial Report · roomRevenue",basis:`ISO week ${currentWeek.weekNumber} completed weekdays ${weeklyCurrentDates[0]??"none"} → ${weeklyCurrentDates.at(-1)??"none"} versus prior-year ISO week ${currentWeek.weekNumber} equivalent weekdays ${weeklyComparisonDates[0]??"none"} → ${weeklyComparisonDates.at(-1)??"none"}`});
  return{section:{available:true,periods:[today,week,month],confirmedAt:stored.sync.syncedAt} satisfies OverviewRevenueSection,weekly};
}

function barState(value:string):OverviewSourceState{return value==="LIVE"?"LIVE":value==="COMPLETE"||value==="CLOSED"?"COMPLETE":value==="STALE"||value==="LAST CONFIRMED"?"STALE":value==="PARTIAL"||value==="PROVISIONAL"?"PARTIAL":value==="INCOMPLETE"?"INCOMPLETE":"UNAVAILABLE"}

function barMonthPeriod(date:string,series:OverviewSeriesPoint[]):OverviewRevenuePeriod{
  const eligible=series.filter(point=>point.value!==null&&["COMPLETE","LIVE"].includes(point.state));
  const monthlyPace=evaluateBarMonthlyPace(series,date);
  return{key:"MONTH",label:"This month",amount:eligible.length?round(eligible.reduce((sum,point)=>sum+(point.value??0),0)):null,currency:"MXN",state:eligible.length===series.length?"LIVE":eligible.length?"PARTIAL":"UNAVAILABLE",source:"Parrot closed-day archive + current live day",basis:`${date.slice(0,8)}01 → ${date} · partial subtotal retained when gaps exist`,coverage:{available:eligible.length,required:series.length,label:`${eligible.length}/${series.length} dates eligible`},pace:{state:monthlyPace.status??"NOT_ESTABLISHED",percent:monthlyPace.percent,expected:monthlyPace.targetPerDay,variance:monthlyPace.averagePerDay===null?null:monthlyPace.averagePerDay-monthlyPace.targetPerDay,label:"Accepted completed-day average versus those dates’ average goal · today excluded"},barMonthlyPace:monthlyPace,comparison:{value:null,label:"Same-period comparison unavailable"},series};
}

async function barSection(retainedOnly=false){
  const now=local(),monthStart=`${now.date.slice(0,8)}01`,currentWeek=operatingWeek(now.date),previousMonday=shiftDate(currentWeek.monday,-7),archiveEnd=shiftDate(now.date,-1),archiveStart=monthStart<previousMonday?monthStart:previousMonday;
  const archiveRequest=retainedOnly?Promise.resolve(new Map<string,import("@/server/parrot-history-read").ArchivedParrotDay>()):getArchivedParrotDays(archiveStart,archiveEnd,false,{reuseConfirmed:true});
  // The month stays readable when a broader weekly comparison refresh fails.
  const monthArchiveRequest=!retainedOnly&&archiveStart===monthStart?archiveRequest:getArchivedParrotDays(monthStart,archiveEnd,false,{reuseConfirmed:true});
  const [archiveResult,weekResult,monthArchiveResult]=await Promise.allSettled([archiveRequest,retainedOnly?readRetainedWeek(currentWeek.monday):getFastParrotWeekSnapshot({archive:archiveRequest}),monthArchiveRequest]);
  const monthDates=boundedFinancialDates(monthStart,now.date),monthArchive=monthArchiveResult.status==="fulfilled"?monthArchiveResult.value:null;
  const archivedMonthPoint=(date:string):OverviewSeriesPoint=>{const row=date<now.date?monthArchive?.get(date):null;return{date,value:row?.revenue??null,state:row?"COMPLETE":monthArchive?"MISSING":"UNAVAILABLE"}};
  const archivedDiscountPoint=(date:string):MonthlyDiscountDay=>({...archivedMonthPoint(date),discounts:date<now.date?monthArchive?.get(date)?.discounts??null:null});
  if(weekResult.status==="rejected"){const month=barMonthPeriod(now.date,monthDates.map(archivedMonthPoint));month.monthlyDiscounts=monthlyBarDiscounts(now.date,monthDates.map(archivedDiscountPoint));return{section:{available:true,periods:[month],reason:"Daily / weekly source unavailable; monthly closed-day facts remain independent."} satisfies OverviewRevenueSection,discountReview:null,weekly:unavailableWeekly("Parrot weekly canonical report","Daily / weekly source unavailable.")};}
  const week=weekResult.value,todayDay=week.days.find(day=>day.date===now.date)??null;
  const completedDates=archiveEnd>=week.week.monday?boundedFinancialDates(week.week.monday,archiveEnd,7):[],comparisonDates=completedDates.map((_,index)=>shiftDate(previousMonday,index));
  const archive=archiveResult.status==="fulfilled"?archiveResult.value:null;
  const monthSeries:OverviewSeriesPoint[]=monthDates.map(date=>date===now.date?{date,value:todayDay?.revenue??null,state:todayDay?barState(todayDay.status):"UNAVAILABLE"}:archivedMonthPoint(date));
  const livePace=!retainedOnly&&todayDay?.status==="LIVE"&&todayDay.revenue!==null?evaluateBarLivePace({revenue:todayDay.revenue,localTime:now.time,dailyTarget:barDailyGoal(now.date),model:week.paceModel??null}):null;
  const currentRevenue=todayDay?.revenue??null,pacePercent=livePace?.expectedRevenue&&currentRevenue!==null?round(currentRevenue/livePace.expectedRevenue*100):null;
  const today:OverviewRevenuePeriod={key:"TODAY",barDate:now.date,label:"Today",amount:todayDay?.revenue??null,currency:"MXN",state:todayDay?(retainedOnly?"STALE":barState(todayDay.sourceState||todayDay.status)):"UNAVAILABLE",source:"Parrot · finished-order net sales",basis:`Current Bar date ${now.date} · live pace uses the accepted general completed-day curve`,coverage:{available:todayDay&&todayDay.revenue!==null?1:0,required:1,label:todayDay?.sourceStatus||"Current-day Parrot source unavailable"},pace:livePace?{state:livePace.state,percent:pacePercent,expected:livePace.expectedRevenue,variance:livePace.variance,label:livePace.state==="NOT_ESTABLISHED"?"Pace not established":"Actual / expected by this time"}:unavailablePace("Pace not established · current source is not LIVE"),comparison:{value:todayDay?.previousRevenue??null,label:"Same point last week"},series:[]};
  const confirmed=confirmedBarWeekFacts(week.days),weekEligible=confirmed.days;
  const weekSeries:OverviewSeriesPoint[]=week.days.filter(day=>day.date<=now.date).map(day=>({date:day.date,value:day.revenue,state:barState(day.sourceState||day.status)}));
  const weeklyPace=evaluateBarWeeklyPace(weekSeries,now.date);
  const thisWeek:OverviewRevenuePeriod={key:"WEEK",barDate:week.week.monday,label:"This week",amount:confirmed.revenue,currency:"MXN",state:week.summary.availableElapsedDays===week.summary.elapsedDays?barState(week.freshness):confirmed.days?"PARTIAL":"UNAVAILABLE",source:"Parrot weekly canonical report",basis:`${week.week.monday} → ${week.week.sunday} · MX$${barWeeklyGoal(week.week.monday).toLocaleString("en-US")} full week target`,coverage:{available:weekEligible,required:week.summary.elapsedDays,label:`${weekEligible}/${week.summary.elapsedDays} elapsed days with usable source state`},pace:{state:weeklyPace.status??"NOT_ESTABLISHED",percent:weeklyPace.percent,expected:weeklyPace.targetPerDay,variance:weeklyPace.averagePerDay===null?null:weeklyPace.averagePerDay-weeklyPace.targetPerDay,label:"Accepted completed-day average versus those dates’ average goal · today excluded"},barWeeklyPace:weeklyPace,comparison:{value:week.summary.samePointLastWeekRevenue,label:"Same point last week"},series:weekSeries};
  const month=barMonthPeriod(now.date,monthSeries);
  if((retainedOnly||week.freshness==="STALE")&&month.amount!==null&&monthSeries.some(point=>point.date===now.date&&point.state==="LIVE"))month.state="STALE";
  month.monthlyDiscounts=monthlyBarDiscounts(now.date,monthDates.map(date=>date===now.date?{...monthSeries.find(point=>point.date===date)!,discounts:todayDay?.discounts??null}:archivedDiscountPoint(date)),{stale:month.state==='STALE',truncated:week.coverage.truncated});
  const discountReview=evaluateDiscountReview({propertyId:PROPERTY_ID,period:`${week.week.monday} → ${now.date}`,revenue:week.summary.revenue,salesBeforeDiscounts:week.summary.grossSales,discounts:week.summary.discounts,finishedOrders:week.summary.orders,eligibleDays:week.summary.availableElapsedDays,requiredDays:week.summary.elapsedDays,sourceState:week.freshness==="LIVE"?"LIVE":week.freshness==="STALE"?"STALE":"PARTIAL",truncated:week.coverage.truncated});
  const archivedPoint=(date:string):OverviewSeriesPoint=>{const row=archive?.get(date);return{date,value:row?.revenue??null,state:row?"COMPLETE":archive?"MISSING":"UNAVAILABLE"}};
  if(retainedOnly&&thisWeek.amount!==null)thisWeek.state="STALE";
  const weekly=evaluateWeeklyRevenueComponent({current:completedDates.map(archivedPoint),comparison:comparisonDates.map(archivedPoint),source:"Parrot complete closed-day archive · finished-order net sales",basis:`ISO week completed weekdays ${completedDates[0]??"none"} → ${completedDates.at(-1)??"none"} versus previous week equivalent weekdays ${comparisonDates[0]??"none"} → ${comparisonDates.at(-1)??"none"}`});
  return{section:{available:true,periods:[today,thisWeek,month],confirmedAt:week.asOf} satisfies OverviewRevenueSection,discountReview,weekly};
}

const unavailableWeekly=(source:string,reason:string):WeeklyRevenueComponent=>({state:"NOT_ESTABLISHED",percent:null,currentRevenue:null,comparisonRevenue:null,currentDates:[],comparisonDates:[],source,basis:"Comparison unavailable",reason});

async function readRetainedWeek(monday:string):Promise<ParrotWeekSnapshot>{
 const value=(await getSharedDocument(`parrot-week-${monday}`))?.state as ParrotWeekSnapshot|undefined;
 if(!value||value.schemaVersion!==4||!value.ok||value.source!=="parrot"||value.week.monday!==monday)throw new Error("No confirmed Parrot week available.");
 return {...value,freshness:"STALE"};
}
export async function getOverviewFinancialPulse(user:StoredUser,options:{section?:"bed"|"bar";retainedOnly?:boolean}={}):Promise<OverviewFinancialPulse>{
  const permissions=await Promise.all(["ROOM_REVENUE_VIEW","FINANCIAL_HISTORY","OWNER_FINANCIAL_PULSE","BAR_VIEW","BAR_PERFORMANCE_VIEW","REPORT_FINANCE_VIEW"].map(permission=>userHasPermissionResolved(user,permission as Parameters<typeof userHasPermissionResolved>[1])));
  const canBed=permissions.slice(0,3).some(Boolean),canBar=permissions.slice(3).some(Boolean);
  const [bedResult,barResult]=await Promise.allSettled([canBed&&options.section!=="bar"?bedSection(options.retainedOnly):Promise.resolve(null),canBar&&options.section!=="bed"?barSection(options.retainedOnly):Promise.resolve(null)]);
  const bed=bedResult.status==="fulfilled"&&bedResult.value?bedResult.value.section:canBed?{available:true,reason:bedResult.status==="rejected"&&bedResult.reason instanceof Error?bedResult.reason.message:"Bed revenue unavailable.",periods:[]}:restricted("Room revenue permission is required.");
  const bar=barResult.status==="fulfilled"&&barResult.value?barResult.value.section:canBar?{available:true,reason:barResult.status==="rejected"&&barResult.reason instanceof Error?barResult.reason.message:"Bar reporting unavailable.",periods:[]}:restricted("Bar reporting permission is required.");
  const today=local(),currentWeek=operatingWeek(today.date),completedEnd=shiftDate(today.date,-1),completedDays=completedEnd>=currentWeek.monday?boundedFinancialDates(currentWeek.monday,completedEnd,7).length:0;
  const weeklyBed=bedResult.status==="fulfilled"&&bedResult.value?bedResult.value.weekly:unavailableWeekly("Cloudbeds Daily Financial Report · roomRevenue",canBed?"Cloudbeds weekly comparison is unavailable.":"Room revenue permission is required.");
  const weeklyBar=barResult.status==="fulfilled"&&barResult.value?barResult.value.weekly:unavailableWeekly("Parrot complete closed-day archive",canBar?"Parrot weekly comparison is unavailable.":"Bar reporting permission is required.");
  const overall=combineWeeklyRevenueStates(weeklyBed.state,weeklyBar.state,completedDays),bedToday=bed.periods.find(period=>period.key==="TODAY"),barToday=bar.periods.find(period=>period.key==="TODAY");
  return{ok:true,property:{id:PROPERTY_ID,name:PROPERTY_NAME},asOf:new Date().toISOString(),bed,bar,weeklyRevenuePerformance:{...overall,week:{monday:currentWeek.monday,sunday:currentWeek.sunday,completedThrough:completedDays?completedEnd:null,completedDays},bed:weeklyBed,bar:weeklyBar,provisional:{date:today.date,bedRevenue:bedToday?.amount??null,bedState:bedToday?.state??"UNAVAILABLE",barRevenue:barToday?.amount??null,barState:barToday?.state??"UNAVAILABLE"}},discountReview:barResult.status==="fulfilled"&&barResult.value?barResult.value.discountReview:null};
}
