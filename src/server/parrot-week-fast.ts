import {operatingWeek} from "@/domain/operating-week";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import {getArchivedParrotDays,type ArchivedParrotDay} from "@/server/parrot-history-read";
import {getFastParrotTodaySnapshot} from "@/server/parrot-today-fast";
import type {ParrotTodaySnapshot} from "@/server/parrot";
import type {ParrotWeekDay,ParrotWeekSnapshot} from "@/server/parrot-week";
import {releaseSharedRefreshLease,tryAcquireSharedRefreshLease,waitForSharedSnapshot} from "@/server/shared-refresh-lease";
import {deriveBarPaceModel} from "@/domain/bar-live-pace";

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

export async function getFastParrotWeekSnapshot():Promise<ParrotWeekSnapshot>{
  const now=new Date(),local=mexicoParts(now),week=operatingWeek(local.date),scope=`parrot-week-${week.monday}`,document=await getSharedDocument(scope),cached=candidate(document?.state,week.monday);
  if(cached&&Date.now()-new Date(cached.asOf).getTime()<CACHE_MS)return cached;
  const lease=await tryAcquireSharedRefreshLease(scope,LEASE_MS);
  if(!lease.acquired){if(cached)return{...cached,freshness:"STALE",warning:"Weekly refresh is running; showing the last House OS snapshot."};const concurrent=await waitForSharedSnapshot(scope,value=>candidate(value,week.monday),3000);if(concurrent)return concurrent;throw new Error("Weekly bar snapshot is still starting.")}
  try{
    const dayIndex=Math.max(0,Math.min(6,Math.round((new Date(`${local.date}T12:00:00Z`).getTime()-new Date(`${week.monday}T12:00:00Z`).getTime())/86_400_000))),elapsedDays=dayIndex+1;
    const previousMonday=shiftDate(week.monday,-7),previousSunday=shiftDate(week.sunday,-7),previousDates=Array.from({length:7},(_,index)=>shiftDate(previousMonday,index));
    const archiveEnd=shiftDate(local.date,-1);
    const [archiveResult,todayResult]=await Promise.allSettled([getArchivedParrotDays(previousMonday,archiveEnd),getFastParrotTodaySnapshot()]);
    const archive=archiveResult.status==="fulfilled"?archiveResult.value:new Map<string,ArchivedParrotDay>();
    const today=todayResult.status==="fulfilled"?todayResult.value:null;
    const cachedByDate=new Map((cached?.days??[]).map(day=>[day.date,day]));

    const days:ParrotWeekDay[]=Array.from({length:7},(_,index)=>{
      const date=shiftDate(week.monday,index);if(index>dayIndex)return{date,day:weekday(date),status:"FUTURE",revenue:null,grossSales:null,discounts:null,orders:null,itemsSold:null,averageOrder:null,previousRevenue:null,previousVsPct:null};
      const live=index===dayIndex;
      const archived=archive.get(date),fallback=live&&cachedByDate.get(date)?.status==="LIVE"?cachedNumbers(cachedByDate.get(date)):null;
      const numbers=live?(today?liveNumbers(today):fallback):(archived?archivedNumbers(archived):fallback);
      if(!numbers)return{date,day:weekday(date),status:"INCOMPLETE",sourceStatus:live?"Live source unavailable":"Awaiting complete closed-day archive",revenue:null,grossSales:null,discounts:null,orders:null,itemsSold:null,averageOrder:null,previousRevenue:null,previousVsPct:null};
      const previousDate=shiftDate(date,-7),previousArchive=archive.get(previousDate),cachedPrevious=null;
      const previousRevenue=previousArchive?(live?previousArchive.revenueThrough(local.time):previousArchive.revenue):cachedPrevious;
      const previousVsPct=previousRevenue!==null&&previousRevenue>0?round((numbers.revenue-previousRevenue)/previousRevenue*100):null;
      const liveComplete=Boolean(today&&today.freshness==="LIVE"&&!today.coverage.truncated);
      return{date,day:weekday(date),status:live?(liveComplete?"LIVE":"INCOMPLETE"):"COMPLETE",sourceStatus:live?(today?.coverage.truncated?"Intraday feed truncated":today?.freshness==="LIVE"?"Live intraday Parrot":today?.freshness==="STALE"||fallback?"Cached intraday Parrot · stale":"Live source unavailable"):"Full-day Parrot archive",revenue:numbers.revenue,grossSales:numbers.grossSales,discounts:numbers.discounts,orders:numbers.orders,itemsSold:numbers.itemsSold,averageOrder:numbers.averageOrder,previousRevenue,previousVsPct};
    });

    const elapsed=days.slice(0,elapsedDays),available=elapsed.filter(day=>day.status==="COMPLETE"||day.status==="LIVE"),currentComplete=available.length===elapsedDays;
    const revenue=currentComplete?round(available.reduce((sum,day)=>sum+(day.revenue??0),0)):null;
    const grossSales=currentComplete?round(available.reduce((sum,day)=>sum+(day.grossSales??0),0)):null;
    const discounts=currentComplete?round(available.reduce((sum,day)=>sum+(day.discounts??0),0)):null;
    const orders=currentComplete?available.reduce((sum,day)=>sum+(day.orders??0),0):null;
    const itemsSold=currentComplete?available.reduce((sum,day)=>sum+(day.itemsSold??0),0):null;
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
    
    const missingCurrent=days.slice(0,dayIndex).filter(day=>day.status==="INCOMPLETE").map(day=>day.date);
    const freshness:ParrotWeekSnapshot["freshness"]=!currentComplete?"PARTIAL":todayResult.status==="rejected"||today?.freshness==="STALE"?"STALE":"LIVE";
    const warnings:string[]=[];if(missingCurrent.length)warnings.push(`Closed-day archive missing ${missingCurrent.join(", ")}.`);if(archiveResult.status==="rejected")warnings.push("House OS archive read failed; closed-day totals remain incomplete.");if(todayResult.status==="rejected")warnings.push("Live Parrot today refresh failed; cached live data was used where available.");
    const paceModel=deriveBarPaceModel([...archive.values()].map(day=>({date:day.date,revenue:day.revenue,hourlyRevenue:day.hourlyRevenue})));
    const snapshot:ParrotWeekSnapshot={ok:true,schemaVersion:4,source:"parrot",asOf:now.toISOString(),freshness,warning:warnings.length?warnings.join(" "):undefined,week,summary:{revenue,grossSales,discounts,orders,itemsSold,averageOrder:revenue!==null&&orders!==null&&orders>0?round(revenue/orders):revenue===0?0:null,bestDay:best?.date??null,bestDayRevenue:best?.revenue??null,samePointLastWeekRevenue,vsSamePointLastWeekPct,lastFullWeekRevenue,elapsedDays,availableElapsedDays:available.length,closedRevenue,closedDays,closedDaysAvailable},days,paceModel,comparison:{monday:previousMonday,sunday:previousSunday,through:shiftDate(previousMonday,dayIndex),label:`Previous week Â· ${previousMonday} â†’ ${previousSunday}`},coverage:{ordersFetched:currentArchiveOrders+(today?.coverage.ordersFetched??0),itemsFetched:currentArchiveItems+(today?.coverage.itemsFetched??0),previousWeekOrdersFetched:previousDates.reduce((sum,date)=>sum+(archive.get(date)?.orderRows??0),0),currentDaysAvailable:available.length,previousDaysAvailable:previousDates.filter(date=>archive.has(date)).length,truncated:today?.coverage.truncated??false,rateLimitRemaining:today?.coverage.rateLimitRemaining??null}};
    const latest=await getSharedDocument(scope),saved=await saveSharedDocument(scope,snapshot,latest?.revision||0,"SYSTEM Â· Archive-first Parrot week");if(saved.ok)return snapshot;return candidate((await getSharedDocument(scope))?.state,week.monday)||snapshot;
  }finally{await releaseSharedRefreshLease(lease)}
}
