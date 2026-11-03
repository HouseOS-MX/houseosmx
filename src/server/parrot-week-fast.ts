import {operatingWeek} from "@/domain/operating-week";
import {liveSourceRefreshAllowed,sourceAge,LIVE_RETAIN_MS,LIVE_REFRESH_MS} from './live-source-policy';
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {getArchivedParrotDays,type ArchivedParrotDay} from "@/server/parrot-history-read";
import {getFastParrotTodaySnapshot,getRetainedParrotDaySnapshot} from "@/server/parrot-today-fast";
import type {ParrotTodaySnapshot} from "@/server/parrot";
import type {ParrotWeekDay,ParrotWeekSnapshot} from "@/server/parrot-week";
import {releaseSharedRefreshLease,tryAcquireSharedRefreshLease,waitForSharedSnapshot} from "@/server/shared-refresh-lease";
import {deriveBarPaceModel} from "@/domain/bar-live-pace";
import {barSourceHasUsableValues,barSourceStateMessage,resolveBarSourceState} from "@/domain/bar-source-state";

const CACHE_MS=60_000;
const LEASE_MS=15_000;
const TZ="America/Mexico_City";
const round=(value:number)=>Math.round((value+Number.EPSILON)*100)/100;
const shiftDate=(date:string,days:number)=>{const [y,m,d]=date.split("-").map(Number);return new Date(Date.UTC(y,m-1,d+days,12)).toISOString().slice(0,10)};
const weekday=(date:string)=>new Intl.DateTimeFormat("en-US",{timeZone:"UTC",weekday:"short"}).format(new Date(`${date}T12:00:00Z`)).toUpperCase();
function mexicoParts(value=new Date()){const parts=new Intl.DateTimeFormat("en-CA",{timeZone:TZ,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(value);const get=(type:Intl.DateTimeFormatPartTypes)=>parts.find(p=>p.type===type)?.value||"00";return{date:`${get("year")}-${get("month")}-${get("day")}`,time:`${get("hour")}:${get("minute")}:${get("second")}`}}
function candidate(value:unknown,monday:string):ParrotWeekSnapshot|null{if(!value||typeof value!=="object"||Array.isArray(value))return null;const row=value as Partial<ParrotWeekSnapshot>;return row.schemaVersion===4&&row.ok===true&&row.source==="parrot"&&row.week?.monday===monday?value as ParrotWeekSnapshot:null}

type DayNumbers={revenue:number;grossSales:number;discounts:number;orders:number;itemsSold:number;averageOrder:number;orderRows:number;itemRows:number};
const archivedNumbers=(day:ArchivedParrotDay):DayNumbers=>({revenue:day.revenue,grossSales:day.grossSales,discounts:day.discounts,orders:day.orders,itemsSold:day.itemsSold,averageOrder:day.averageOrder,orderRows:day.orderRows,itemRows:day.itemRows});
const liveNumbers=(today:ParrotTodaySnapshot):DayNumbers=>({revenue:today.summary.revenue,grossSales:today.summary.grossSales,discounts:today.summary.discounts,orders:today.summary.finishedOrders,itemsSold:today.summary.itemsSold,averageOrder:today.summary.averageOrder,orderRows:today.coverage.ordersFetched,itemRows:today.coverage.itemsFetched});
function cachedNumbers(day:ParrotWeekDay|undefined):DayNumbers|null{if(!day||day.revenue===null||day.grossSales===null||day.discounts===null||day.orders===null||day.itemsSold===null||day.averageOrder===null)return null;return{revenue:day.revenue,grossSales:day.grossSales,discounts:day.discounts,orders:day.orders,itemsSold:day.itemsSold,averageOrder:day.averageOrder,orderRows:day.orders,itemRows:day.itemsSold}}

export async function getFastParrotWeekSnapshot(options:{archive?:Promise<Map<string,ArchivedParrotDay>>;requireRefreshOutcome?:boolean}={}):Promise<ParrotWeekSnapshot>{
  const now=new Date(),local=mexicoParts(now),week=operatingWeek(local.date),scope=`parrot-week-${week.monday}`,document=await getSharedDocument(scope),cached=candidate(document?.state,week.monday);
  if(!liveSourceRefreshAllowed('PARROT')){
    if(!cached||sourceAge(cached.asOf)>LIVE_RETAIN_MS)throw new Error('Saved weekly Bar view is unavailable or expired. Current state is unknown.');
    return sourceAge(cached.asOf)<=LIVE_REFRESH_MS?cached:{...cached,freshness:'STALE',warning:'LAST CONFIRMED · scheduled Parrot refresh pending. Original source time retained.'};
  }
  if(cached&&Date.now()-new Date(cached.asOf).getTime()<CACHE_MS&&(!options.requireRefreshOutcome||typeof cached.refreshSucceeded==='boolean'))return cached;
  const lease=await tryAcquireSharedRefreshLease(scope,LEASE_MS);
  if(!lease.acquired){if(cached)return{...cached,freshness:"STALE",warning:"Weekly refresh is running; showing the last House OS snapshot."};const concurrent=await waitForSharedSnapshot(scope,value=>candidate(value,week.monday),3000);if(concurrent)return concurrent;throw new Error("Weekly bar snapshot is still starting.")}
  try{
    const dayIndex=Math.max(0,Math.min(6,Math.round((new Date(`${local.date}T12:00:00Z`).getTime()-new Date(`${week.monday}T12:00:00Z`).getTime())/86_400_000))),elapsedDays=dayIndex+1;
    const previousMonday=shiftDate(week.monday,-7),previousSunday=shiftDate(week.sunday,-7),previousDates=Array.from({length:7},(_,index)=>shiftDate(previousMonday,index));
    const archiveEnd=shiftDate(local.date,-1);
    const currentClosedDates=Array.from({length:dayIndex},(_,index)=>shiftDate(week.monday,index));
    const [archiveResult,todayResult,retainedResult]=await Promise.allSettled([options.archive??getArchivedParrotDays(previousMonday,archiveEnd),getFastParrotTodaySnapshot(),Promise.all(currentClosedDates.map(async date=>[date,await getRetainedParrotDaySnapshot(date)] as const))]);
    const archive=archiveResult.status==="fulfilled"?archiveResult.value:new Map<string,ArchivedParrotDay>();
    const today=todayResult.status==="fulfilled"?todayResult.value:null;
    const retainedByDate=new Map(retainedResult.status==="fulfilled"?retainedResult.value.filter((row):row is readonly[string,ParrotTodaySnapshot]=>Boolean(row[1])):[]);
    const cachedByDate=new Map((cached?.days??[]).map(day=>[day.date,day]));

    const days:ParrotWeekDay[]=Array.from({length:7},(_,index)=>{
      const date=shiftDate(week.monday,index);if(index>dayIndex)return{date,day:weekday(date),status:"FUTURE",revenue:null,grossSales:null,discounts:null,orders:null,itemsSold:null,averageOrder:null,previousRevenue:null,previousVsPct:null};
      const live=index===dayIndex,archived=archive.get(date),retained=retainedByDate.get(date),cachedDay=cachedByDate.get(date),cachedFallback=cachedNumbers(cachedDay);
      const retainedNumbers=retained?liveNumbers(retained):null;
      const latestRefreshSucceeded=live?todayResult.status==="fulfilled"&&today?.freshness==="LIVE":archiveResult.status==="fulfilled";
      const numbers=live?(today?liveNumbers(today):cachedFallback):(archived?archivedNumbers(archived):retainedNumbers??cachedFallback);
      const sourceState=resolveBarSourceState({serviceDate:date,today:local.date,hasValues:Boolean(numbers),archiveConfirmed:Boolean(archived),latestRefreshSucceeded,latestRefreshComplete:live?Boolean(today&&today.freshness==="LIVE"&&!today.coverage.truncated):undefined,retainedSnapshot:Boolean(retained),sourceAvailable:archiveResult.status==="rejected"&&todayResult.status==="rejected"?false:undefined});
      if(!numbers)return{date,day:weekday(date),status:"INCOMPLETE",sourceState,sourceStatus:barSourceStateMessage(sourceState,date),revenue:null,grossSales:null,discounts:null,orders:null,itemsSold:null,averageOrder:null,previousRevenue:null,previousVsPct:null};
      const previousDate=shiftDate(date,-7),previousArchive=archive.get(previousDate),cachedPrevious=null;
      const previousRevenue=previousArchive?(live?previousArchive.revenueThrough(local.time):previousArchive.revenue):cachedPrevious;
      const previousVsPct=previousRevenue!==null&&previousRevenue>0?round((numbers.revenue-previousRevenue)/previousRevenue*100):null;
      return{date,day:weekday(date),status:sourceState==="CLOSED"?"COMPLETE":sourceState==="LIVE"?"LIVE":"INCOMPLETE",sourceState,sourceStatus:barSourceStateMessage(sourceState,date),revenue:numbers.revenue,grossSales:numbers.grossSales,discounts:numbers.discounts,orders:numbers.orders,itemsSold:numbers.itemsSold,averageOrder:numbers.averageOrder,previousRevenue,previousVsPct};
    });

    const elapsed=days.slice(0,elapsedDays),available=elapsed.filter(day=>day.sourceState&&barSourceHasUsableValues(day.sourceState)),allElapsedUsable=available.length===elapsedDays;
    const revenue=allElapsedUsable?round(available.reduce((sum,day)=>sum+(day.revenue??0),0)):null;
    const grossSales=allElapsedUsable?round(available.reduce((sum,day)=>sum+(day.grossSales??0),0)):null;
    const discounts=allElapsedUsable?round(available.reduce((sum,day)=>sum+(day.discounts??0),0)):null;
    const orders=allElapsedUsable?available.reduce((sum,day)=>sum+(day.orders??0),0):null;
    const itemsSold=allElapsedUsable?available.reduce((sum,day)=>sum+(day.itemsSold??0),0):null;
    const best=[...available].filter(day=>day.revenue!==null).sort((a,b)=>(b.revenue??0)-(a.revenue??0))[0]??null;
    const closedDays=dayIndex,closedRows=days.slice(0,closedDays),closedAvailable=closedRows.filter(day=>day.status==="COMPLETE"),closedDaysAvailable=closedAvailable.length;
    const closedRevenue=closedDays===0?0:closedDaysAvailable===closedDays?round(closedAvailable.reduce((sum,day)=>sum+(day.revenue??0),0)):null;
    const previousComplete=previousDates.every(date=>archive.has(date));
    const lastFullWeekRevenue=previousComplete?round(previousDates.reduce((sum,date)=>sum+(archive.get(date)?.revenue??0),0)):null;
    const comparisonRows=days.slice(0,elapsedDays).map(day=>day.previousRevenue);
    const samePointLastWeekRevenue=comparisonRows.every(value=>value!==null)?round(comparisonRows.reduce<number>((sum,value)=>sum+(value??0),0)):null;
    const vsSamePointLastWeekPct=revenue!==null&&samePointLastWeekRevenue!==null&&samePointLastWeekRevenue>0?round((revenue-samePointLastWeekRevenue)/samePointLastWeekRevenue*100):null;
    const currentArchiveDates=Array.from({length:dayIndex},(_,index)=>shiftDate(week.monday,index));
    const currentArchiveOrders=currentArchiveDates.reduce((sum,date)=>sum+(archive.get(date)?.orderRows??0),0),currentArchiveItems=currentArchiveDates.reduce((sum,date)=>sum+(archive.get(date)?.itemRows??0),0);
    
    const missingCurrent=days.slice(0,dayIndex).filter(day=>day.sourceState==="INCOMPLETE"||day.sourceState==="UNAVAILABLE").map(day=>day.date);
    const provisionalCurrent=days.slice(0,dayIndex).filter(day=>day.sourceState==="PROVISIONAL").map(day=>day.date);
    const lastConfirmed=elapsed.filter(day=>day.sourceState==="LAST CONFIRMED").map(day=>day.date);
    const freshness:ParrotWeekSnapshot["freshness"]=missingCurrent.length||provisionalCurrent.length?"PARTIAL":lastConfirmed.length?"STALE":"LIVE";
    const warnings:string[]=[];if(provisionalCurrent.length)warnings.push(`Provisional retained Parrot values await closed-day archive for ${provisionalCurrent.join(", ")}; they are shown in the running week but excluded from closed-day averages.`);if(missingCurrent.length)warnings.push(`No trustworthy Bar state is available for ${missingCurrent.join(", ")}.`);if(lastConfirmed.length)warnings.push(`Latest refresh failed for ${lastConfirmed.join(", ")}; last-confirmed values remain visible.`);if(archiveResult.status==="rejected")warnings.push("House OS archive read failed; closed-day confirmation is unavailable.");if(todayResult.status==="rejected")warnings.push("Live Parrot today refresh failed; last-confirmed live values were used where available.");
    const paceModel=deriveBarPaceModel([...archive.values()].map(day=>({date:day.date,revenue:day.revenue,hourlyRevenue:day.hourlyRevenue})));
    const snapshot:ParrotWeekSnapshot={ok:true,schemaVersion:4,source:"parrot",asOf:today?.asOf||cached?.asOf||now.toISOString(),freshness,warning:warnings.length?warnings.join(" "):undefined,week,summary:{revenue,grossSales,discounts,orders,itemsSold,averageOrder:revenue!==null&&orders!==null&&orders>0?round(revenue/orders):revenue===0?0:null,bestDay:best?.date??null,bestDayRevenue:best?.revenue??null,samePointLastWeekRevenue,vsSamePointLastWeekPct,lastFullWeekRevenue,elapsedDays,availableElapsedDays:available.length,closedRevenue,closedDays,closedDaysAvailable},days,paceModel,comparison:{monday:previousMonday,sunday:previousSunday,through:shiftDate(previousMonday,dayIndex),label:`Previous week Â· ${previousMonday} â†’ ${previousSunday}`},coverage:{ordersFetched:currentArchiveOrders+(today?.coverage.ordersFetched??0),itemsFetched:currentArchiveItems+(today?.coverage.itemsFetched??0),previousWeekOrdersFetched:previousDates.reduce((sum,date)=>sum+(archive.get(date)?.orderRows??0),0),currentDaysAvailable:available.length,previousDaysAvailable:previousDates.filter(date=>archive.has(date)).length,truncated:today?.coverage.truncated??false,rateLimitRemaining:today?.coverage.rateLimitRemaining??null}};
    if(options.requireRefreshOutcome)snapshot.refreshSucceeded=[archiveResult,todayResult,retainedResult].every(result=>result.status==='fulfilled')&&today?.freshness==='LIVE';
    const latest=await getSharedDocument(scope),saved=await saveSharedDocument(scope,snapshot,latest?.revision||0,"SYSTEM Â· Archive-first Parrot week");if(saved.ok)return snapshot;const retained=candidate((await getSharedDocument(scope))?.state,week.monday)||snapshot;return options.requireRefreshOutcome?{...retained,refreshSucceeded:false}:retained;
  }finally{await releaseSharedRefreshLease(lease)}
}
