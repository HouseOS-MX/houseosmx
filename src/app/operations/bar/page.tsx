"use client";
import {pollVisibleJson} from "@/lib/poll-visible-source";

import {useEffect,useMemo,useState} from "react";
import {useRouter} from "next/navigation";
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {canReadWorldBarActivity} from '@/domain/world-at-bar';
import {useHouseRuntime} from "@/components/HouseRuntime";
import BarMusicSense from "@/components/BarMusicSense";
import dynamic from 'next/dynamic';
import {BarAlcoholDashboardBridge} from '@/components/BarAlcoholDashboardBridge';
import BarChecklists from "@/components/BarChecklists";
import {BarDashboardPurchasing} from '@/components/BarDashboardPurchasing';
import type {AlcoholReplenishmentSupply} from '@/domain/bar-alcohol-purchasing';
import type {BarInventoryThreshold} from '@/domain/bar-inventory-standard';

import {operatingWeek} from "@/domain/operating-week";
import {barDailyGoal,barWeeklyGoal} from "@/domain/bar-goals";
import {barWeekGoal,confirmedBarWeekFacts} from "@/domain/bar-performance";
import {barClosedDayTargetState,evaluateBarLivePace,type BarPaceModel} from "@/domain/bar-live-pace";
import {barSourceHasUsableValues,type BarSourceState} from "@/domain/bar-source-state";
import styles from "./bar-week.module.css";
import dashboard from "./bar-dashboard.module.css";

const EventStock=dynamic(()=>import('@/components/EventStock'),{ssr:false,loading:({error,retry})=>error?<button className="btn" onClick={retry}>Retry stock check</button>:null});
const BarEventChecks=dynamic(()=>import('./BarEventChecks').then(module=>module.BarEventChecks),{
 loading:()=> <span>Checking events…</span>
});

type ParrotToday={
 ok:true;source:"parrot";date:string;asOf:string;freshness:"LIVE"|"STALE";warning?:string;
 stores:Array<{uuid:string;name:string}>;
 summary:{revenue:number;grossSales:number;discounts:number;finishedOrders:number;customers:number;itemsSold:number;averageOrder:number};
 hourly:Array<{hour:string;revenue:number;orders:number;items:number}>;
 topItems:Array<{name:string;quantity:number;revenue:number;category:string|null}>;
 coverage:{ordersFetched:number;itemsFetched:number;truncated:boolean;rateLimitRemaining:number|null};
};
type ParrotWeek={
 ok:true;source:"parrot";asOf:string;freshness:"LIVE"|"STALE"|"PARTIAL";warning?:string;
 week:{weekNumber:number;weekYear:number;monday:string;sunday:string;label:string};
 summary:{revenue:number|null;grossSales:number|null;discounts:number|null;orders:number|null;itemsSold:number|null;averageOrder:number|null;bestDay:string|null;bestDayRevenue:number|null;samePointLastWeekRevenue:number|null;vsSamePointLastWeekPct:number|null;lastFullWeekRevenue:number|null;elapsedDays:number;availableElapsedDays:number;closedRevenue:number|null;closedDays:number;closedDaysAvailable:number};
 paceModel?:BarPaceModel|null;
 days:Array<{date:string;day:string;status:"COMPLETE"|"LIVE"|"FUTURE"|"UNAVAILABLE"|"INCOMPLETE";sourceState?:BarSourceState;sourceStatus?:string;revenue:number|null;grossSales:number|null;discounts:number|null;orders:number|null;itemsSold:number|null;averageOrder:number|null;previousRevenue:number|null;previousVsPct:number|null}>;
 comparison:{monday:string;sunday:string;through:string;label:string};
 coverage:{ordersFetched:number;itemsFetched:number;previousWeekOrdersFetched:number;currentDaysAvailable:number;previousDaysAvailable:number;truncated:boolean;rateLimitRemaining:number|null};
};

type InventoryItem=AlcoholReplenishmentSupply&{
 uuid:string;name:string;category:string|null;lastCountDate:string|null;
 status:"NEGATIVE"|"OUT"|"BELOW_MIN"|"BELOW_IDEAL"|"THRESHOLDS_NOT_SET"|"OK";
};
type InventorySnapshot={
 propertyId?:string;standard?:{thresholds?:BarInventoryThreshold[]};coverage?:{truncated:boolean};
 ok:true;source:"parrot";asOf:string;freshness:"LIVE"|"STALE";warning?:string;
 trust:{status:"BASELINE_REQUIRED"|"WATCH"|"CONTROLLED";message:string};
 summary:{supplies:number;negativeStock:number;zeroStock:number;positiveStock:number;counted:number;neverCounted:number;minConfigured:number;idealConfigured:number;priceConfigured:number;positiveInventoryValue:number;categories:number;suppliers:number;lastPhysicalCountAt:string|null};
 items:InventoryItem[];
 minAlarms?:{active:Array<{id:string;name:string;current:number;minimum:number;unit:string;lastConfirmedAt:string}>;asOf:string|null;available:boolean};
};

const money=new Intl.NumberFormat("en-US",{style:"currency",currency:"MXN",maximumFractionDigits:0});
const moneyExact=new Intl.NumberFormat("en-US",{style:"currency",currency:"MXN",minimumFractionDigits:2,maximumFractionDigits:2});
const normalize=(value:string|null)=>value?.trim().toLowerCase()||"";
const beerCategory=(category:string|null)=>["cerveza","beer"].some(term=>normalize(category).includes(term));
const wineCategory=(category:string|null)=>["vino","wine"].some(term=>normalize(category).includes(term));
const spiritCategory=(category:string|null)=>["tequila","mezcal","gin","ginebra","liquor","liqueur","licor","vodka","rum","ron","whiskey","whisky","brandy","cognac"].some(term=>normalize(category).includes(term));
const shiftIso=(date:string,days:number)=>{const [y,m,d]=date.split("-").map(Number);return new Date(Date.UTC(y,m-1,d+days,12)).toISOString().slice(0,10)};
const dayLabel=(date:string)=>new Intl.DateTimeFormat("en-US",{timeZone:"UTC",weekday:"short"}).format(new Date(`${date}T12:00:00Z`)).toUpperCase();
const signedMoney=(value:number)=>`${value>=0?"+":"-"}${money.format(Math.abs(value))}`;
const signedPct=(value:number)=>`${value>=0?"+":""}${value.toFixed(1)}%`;
const mexicoClock=(iso:string)=>new Intl.DateTimeFormat("en-GB",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(iso));
const LIVE_POLL_MS=30_000;
const WEEK_POLL_MS=5*60_000;
const INVENTORY_POLL_MS=5*60_000;

export default function BarPage(){
 const router=useRouter();
 const {profile,user,verification}=useAccessSession();
 const sourceIdentity=user&&profile?clientSecurityIdentity(user,profile):null;
 const {state,addAudit,sync}=useHouseRuntime();
 const [parrot,setParrot]=useState<ParrotToday|null>(null);
 const [parrotError,setParrotError]=useState("");
 const [weekSnapshot,setWeekData]=useState<ParrotWeek|null>(null);
 const [weekError,setWeekError]=useState("");
 const [summaryRefresh,setSummaryRefresh]=useState(0);
 const [inventory,setInventory]=useState<InventorySnapshot|null>(null);
 const [inventoryError,setInventoryError]=useState("");
 const canViewEvents=verification==='AUTHENTICATED'&&profile&&!profile.frontDeskOnly&&hasPropertyAccess(profile,'8335835769864192')&&hasPermission(profile,'EVENTS_VIEW');
 const quick=(type:string)=>addAudit("BAR",`${type} quick action opened from Bar Dashboard`,"Bar");

 useEffect(()=>pollVisibleJson<ParrotToday>(
  "/api/integrations/parrot/today",LIVE_POLL_MS,"Parrot unavailable.",setParrot,setParrotError
 ),[]);
 useEffect(()=>pollVisibleJson<ParrotWeek>(
  "/api/integrations/parrot/week",WEEK_POLL_MS,"Parrot weekly performance unavailable.",setWeekData,setWeekError,
  ()=>setSummaryRefresh(value=>value+1)
 ),[sourceIdentity]);
 useEffect(()=>pollVisibleJson<InventorySnapshot>(
  "/api/integrations/parrot/inventory",INVENTORY_POLL_MS,"Parrot inventory unavailable.",setInventory,setInventoryError
 ),[]);

 const inventoryMix=useMemo(()=>{
  const items=inventory?.items??[];
  const beer=items.filter(item=>beerCategory(item.category)).length;
  const wine=items.filter(item=>wineCategory(item.category)).length;
  const spirits=items.filter(item=>spiritCategory(item.category)).length;
  const alcohol=beer+wine+spirits;
  const lowOrOut=items.filter(item=>["OUT","BELOW_MIN","BELOW_IDEAL"].includes(item.status)).length;
  const countRequired=items.filter(item=>!item.lastCountDate).length;
  return{beer,wine,spirits,alcohol,lowOrOut,countRequired};
 },[inventory]);


 const sourceLabel=parrot?`PARROT ${parrotError?"LAST CONFIRMED":parrot.freshness}`:parrotError?"PARROT UNAVAILABLE":"CONNECTING TO PARROT";
 const asOf=parrot?new Date(parrot.asOf).toLocaleTimeString("en-US",{timeZone:"America/Mexico_City",hour:"numeric",minute:"2-digit"}):null;
 const weeklyLiveDate=weekSnapshot?.days.find(day=>day.status==="LIVE")?.date;
 const operatingDate=weeklyLiveDate&&(!parrot||weeklyLiveDate>parrot.date)?weeklyLiveDate:parrot?.date??state.operatingDate;
 const weekData=weekSnapshot&&weekSnapshot.week.monday<=operatingDate&&operatingDate<=weekSnapshot.week.sunday?weekSnapshot:null;
 const week=weekData?.week||operatingWeek(operatingDate);
 const weekDelta=weekData?.summary.vsSamePointLastWeekPct??null;
 // Keep the published weekly totals and same-time comparisons at their own cutoff.
 // Today's faster feed can advance between five-minute week reads.
 const useToday=parrot&&parrot.date===operatingDate&&!parrot.coverage.truncated&&(
  !weekData||!weekData.days.some(d=>d.date===operatingDate&&d.revenue!==null)||
  (parrot.freshness==="LIVE"&&!parrotError&&Date.parse(parrot.asOf)>=Date.parse(weekData.asOf))
 );
 const displayDays=Array.from({length:7},(_,index):ParrotWeek["days"][number]=>{
  const date=shiftIso(week.monday,index);
  const day=weekData?.days.find(row=>row.date===date)??{
   date,day:dayLabel(date),status:date>operatingDate?"FUTURE":"UNAVAILABLE",revenue:null,grossSales:null,
   discounts:null,orders:null,itemsSold:null,averageOrder:null,previousRevenue:null,previousVsPct:null
  };
  if(date!==operatingDate)return day;
  if(useToday&&parrot){
   const revenue=parrot.summary.revenue;
   const {grossSales,discounts,finishedOrders,itemsSold,averageOrder}=parrot.summary;
   const live=parrot.freshness==="LIVE"&&!parrotError;
   return {...day,revenue,grossSales,discounts,orders:finishedOrders,itemsSold,averageOrder,
    status:live?"LIVE":"INCOMPLETE",sourceState:live?"LIVE":"LAST CONFIRMED"};
  }
  if((weekError||parrotError||parrot?.freshness==="STALE")&&day.status==="LIVE")return {...day,status:"INCOMPLETE",sourceState:"LAST CONFIRMED"};
  return day;
 });
 const currentRevenue=weekData?.summary.revenue??null;
 const confirmedWeek=confirmedBarWeekFacts(displayDays);
 const displayedWeekRevenue=currentRevenue??confirmedWeek.revenue;
 const displayedWeekOrders=weekData?.summary.orders??confirmedWeek.orders;
 const displayedAverageOrder=weekData?.summary.averageOrder??confirmedWeek.averageOrder;
 const partialWeek=currentRevenue===null&&confirmedWeek.days>0;
 const provisionalWeek=!!weekError||displayDays.some(day=>day.sourceState==="PROVISIONAL"||day.sourceState==="LAST CONFIRMED");
 const todayGoal=barDailyGoal(operatingDate),lastWeekGoal=barWeeklyGoal(shiftIso(week.monday,-7));
 const goal=barWeekGoal({weekStart:week.monday,currentRevenue,closedRevenue:weekData?.summary.closedRevenue??null,closedDays:weekData?.summary.closedDays??Math.max(0,displayDays.filter(day=>day.status==="COMPLETE").length),closedDaysAvailable:weekData?.summary.closedDaysAvailable??0,weekComplete:false});
 const todayDay=displayDays.find(day=>day.date===operatingDate&&(day.status==="LIVE"||(day.status==="INCOMPLETE"&&day.revenue!==null)))??null;
 const todayLive=todayDay?.status==="LIVE"&&todayDay.revenue!==null;
 const paceTime=useToday&&parrot?mexicoClock(parrot.asOf):weekData?mexicoClock(weekData.asOf):null;
 const livePace=todayLive&&todayDay.revenue!==null&&paceTime?evaluateBarLivePace({revenue:todayDay.revenue,localTime:paceTime,dailyTarget:todayGoal,model:weekData?.paceModel??null}):null;
 const livePaceLabel=livePace?.state==="ON_PACE"?"ON PACE":livePace?.state==="WATCH"?"WATCH":livePace?.state==="AT_RISK"?"AT RISK":"PACE NOT ESTABLISHED";
 const livePaceClass=livePace?.state==="ON_PACE"?styles.paceGood:livePace?.state==="WATCH"?styles.paceWatch:livePace?.state==="AT_RISK"?styles.paceRisk:styles.paceNeutral;
 const statusLabel=provisionalWeek&&goal.status==="SUCCESS"?"PROVISIONAL TARGET REACHED":goal.status==="IN_PROGRESS"?"WEEK IN PROGRESS":goal.status.replaceAll("_"," ");
 const paceLabel=goal.pace==="ON_PACE"?"CLOSED-DAY AVG ON PACE":goal.pace==="BEHIND_PACE"?"CLOSED-DAY AVG BELOW TARGET":"NO CLOSED-DAY PACE YET";
 const paceClass=goal.pace==="ON_PACE"?styles.paceGood:goal.pace==="BEHIND_PACE"?styles.paceRisk:styles.paceNeutral;
 const progress=Math.min(100,goal.progressPct??0);
 const lastWeekResult=weekData?.summary.lastFullWeekRevenue===null||weekData?.summary.lastFullWeekRevenue===undefined?"DATA INCOMPLETE":weekData.summary.lastFullWeekRevenue>=lastWeekGoal?"SUCCESS":"BELOW TARGET";

 return <div className="page bar-page"><div className="pagehead"><div><div className="eyebrow">Apapacho · Bar</div><h1>Bar overview</h1></div><div className="right">{week.label}<br/>{sourceLabel}{asOf?` · ${asOf}`:""} · Apapacho main register + additional register</div></div><div className="grid">
 <BarChecklists/>
 <section className={`card ${styles.weekCard}`}><div className="cardhead"><h3>Week {week.weekNumber} performance</h3><span>{weekData?`PARROT ${weekError?"LAST CONFIRMED":weekData.freshness} · ${mexicoClock(weekData.asOf)} CDMX · `:""}MONDAY → SUNDAY</span></div>
 <div className={styles.statusRow}><div className={styles.statusMain}><b>{statusLabel}</b><p>Weekly goal {money.format(goal.weeklyTarget)} · {money.format(goal.weeklyTarget/7)} per day on average</p></div><span className={`${styles.pace} ${paceClass}`}>{paceLabel}</span></div>
 <div className={styles.weekMetrics}><div><span>{partialWeek?"Confirmed sales this week":provisionalWeek?"Sales this week · provisional":"Sales this week"}</span><b>{displayedWeekRevenue===null?"—":money.format(displayedWeekRevenue)}</b><small>{partialWeek?`${confirmedWeek.days} usable day${confirmedWeek.days===1?"":"s"} · unsupported days excluded`:provisionalWeek?"includes retained values awaiting closed-day confirmation":"includes live sales at the weekly cutoff"}</small></div><div><span>Closed-day average</span><b>{goal.closedDayAverage===null?"—":money.format(goal.closedDayAverage)}</b><small>{goal.closedDaysAvailable}/{goal.closedDays} closed day{goal.closedDays===1?"":"s"} confirmed{goal.closedDays>0&&<> · avg target {money.format(goal.dailyTarget)}</>}</small></div><div><span>Needed / unclosed day</span><b>{goal.remainingDailyNeeded===null?"—":money.format(goal.remainingDailyNeeded)}</b><small>{goal.status==="SUCCESS"?(provisionalWeek?"provisional threshold reached · archive pending":"weekly target already secured"):`${goal.remainingDays} unclosed day${goal.remainingDays===1?"":"s"} remain`}</small></div></div>
 <div className={styles.progressBlock}><div className={styles.progressHead}><span>Weekly target progress</span><b>{goal.progressPct===null?"DATA INCOMPLETE":`${goal.progressPct.toFixed(1)}% · ${goal.gapToTarget===0?(provisionalWeek?"PROVISIONAL THRESHOLD REACHED":"TARGET SECURED"):`${money.format(goal.gapToTarget??0)} TO GO`}`}</b></div><div className={styles.progressTrack}><div className={`${styles.progressFill} ${goal.status==="SUCCESS"?styles.success:""}`} style={{width:`${progress}%`}}/></div></div>
 <div className="manager-grid"><div><span>Vs same point last week</span><b>{weekDelta===null?"—":`${weekDelta>=0?"+":""}${weekDelta}%`}</b><small>{weekData?.summary.samePointLastWeekRevenue===null||weekData?.summary.samePointLastWeekRevenue===undefined?"comparison unavailable":`${money.format(weekData.summary.samePointLastWeekRevenue)} equivalent point last week`}</small></div><div><span>Last full week</span><b>{weekData?.summary.lastFullWeekRevenue===null||weekData?.summary.lastFullWeekRevenue===undefined?"—":money.format(weekData.summary.lastFullWeekRevenue)}</b><small>{lastWeekResult} · target {money.format(lastWeekGoal)}</small></div><div><span>{partialWeek?"Confirmed orders this week":provisionalWeek?"Orders this week · provisional":"Orders this week"}</span><b>{displayedWeekOrders??"—"}</b><small>{partialWeek?"eligible complete/live Parrot days only":"finished Parrot orders"}</small></div><div><span>{partialWeek?"Confirmed average order":provisionalWeek?"Average order · provisional":"Average order"}</span><b>{displayedAverageOrder===null?"—":money.format(displayedAverageOrder)}</b><small>{partialWeek?"confirmed net revenue / confirmed orders":"week net revenue / finished orders"}</small></div></div>
 <div className={styles.dayList}>{displayDays.map(day=>{
  const isToday=day.date===operatingDate, future=day.status==="FUTURE";
  const source=day.sourceState??(day.status==="COMPLETE"?"CLOSED":day.status==="LIVE"?"LIVE":"UNAVAILABLE");
  const target=barDailyGoal(day.date);
  const usable=!future&&day.revenue!==null&&barSourceHasUsableValues(source);
  const pct=usable&&target>0?Math.max(0,100*day.revenue!/target):null;
  const closed=source==="CLOSED"&&usable?barClosedDayTargetState(day.status,day.revenue,target):"NOT_APPLICABLE";
  const pace=isToday&&source==="LIVE"?livePace:null;
  const fill=closed==="BELOW_TARGET"?styles.behind:pace?.state==="AT_RISK"||pace?.state==="WATCH"?styles.watch:
   closed==="TARGET_MET"||pace?.state==="ON_PACE"||source==="LIVE"&&pct!==null&&pct>=100?styles.onTrack:"";
  const difference=closed!=="NOT_APPLICABLE"?day.revenue!-target:pace?.variance??null;
  const progressLabel=isToday?"Today's bar sales toward goal":day.day+" bar sales toward goal";
  return <div key={day.date} className={styles.dayRow} data-bar-day={day.date}>
   <div className={styles.dayIdentity}>
    <b>{isToday?"Today":day.day} · {day.date}</b>
    <span className={isToday&&source==="LIVE"?styles.positive:undefined}>{future?"Upcoming":source}</span>
    {usable&&!isToday&&<small>{day.orders??"—"} orders · {day.itemsSold??"—"} items</small>}
   </div>
   <div className={styles.daySales}>
    <div className={styles.todayAmounts}>
     <div><span>{isToday?"Revenue":"Net sales"}</span><b>{usable?money.format(day.revenue!):"—"}</b></div>
     <div className={styles.todayMeter}>
      <span>{pct===null?(future?"Upcoming":"Unavailable"):`${pct.toFixed(1)}% of goal`}</span>
      <div className={styles.todayTrack} role={pct===null?undefined:"progressbar"} aria-label={pct===null?undefined:progressLabel}
       aria-valuenow={pct===null?undefined:Math.min(100,pct)} aria-valuetext={pct===null?undefined:`${pct.toFixed(1)}% of ${money.format(target)}`}>
       {pct!==null&&<div className={fill} style={{width:`${Math.min(100,pct)}%`}}/>}
      </div>
     </div>
     <div><span>Goal</span><b>{money.format(target)}</b></div>
    </div>
    {!future&&<div className={styles.todayDetail}>
     {difference!==null?<span className={difference>=0?styles.positive:styles.negative}>{signedMoney(difference)} {pace?`vs expected ${money.format(pace.expectedRevenue!)} by ${paceTime}`:"vs goal"}</span>
      :<span>{source==="PROVISIONAL"?"Archive pending":source==="LAST CONFIRMED"?"Refresh pending":usable?"Pace not established":"No confirmed total"}</span>}
     {pace&&<strong className={livePaceClass}>{livePaceLabel}</strong>}
     <div>{day.previousRevenue===null?"Last week unavailable":<>
      {usable&&day.previousVsPct!==null&&<strong className={day.previousVsPct>=0?styles.positive:styles.negative}>{signedPct(day.previousVsPct)} </strong>}
      vs {money.format(day.previousRevenue)} last {day.day.toLowerCase()}{isToday&&weekData?` at ${mexicoClock(weekData.asOf)}`:""}</>}</div>
    </div>}
   </div>
   {isToday&&usable&&<div className={styles.todayStats}>
    <div><span>gross </span><b>{day.grossSales==null?"—":money.format(day.grossSales)}</b></div>
    <div><span>Discounts</span><b>{day.discounts==null?"—":money.format(day.discounts)}</b></div>
    <div><span>Orders</span><b>{day.orders??"—"}</b></div>
    <div><span>Items sold</span><b>{day.itemsSold??"—"}</b></div>
    <div><span>Avg order</span><b>{day.averageOrder==null?"—":money.format(day.averageOrder)}</b></div>
   </div>}
  </div>
 })}</div>
 <details className={dashboard.details}><summary>Targets and data sources</summary>
  <p className="policy">Revenue is net of discounts. Each day has its own sales target. The week is successful when total Monday→Sunday sales reach {money.format(goal.weeklyTarget)}. The live day is shown separately and is not treated as a completed day when calculating the closed-day average.</p>
  {weekData?.paceModel&&<p className="policy">Pace uses the median of {weekData.paceModel.sampleDays} closed days, {weekData.paceModel.firstDate} to {weekData.paceModel.lastDate}. {livePace?.lowerBoundRevenue!=null&&`Watch line ${money.format(livePace.lowerBoundRevenue)}.`}</p>}
  {weekData?.days.map(day=>day.sourceStatus&&<p key={day.date} className="policy">{day.sourceStatus}</p>)}
 </details>{weekData?.warning&&<p className="policy">{weekData.warning}</p>}{weekError&&<p className="policy">Weekly Parrot feed: {weekError}. The seven-day frame remains visible while House OS retries.</p>}
 </section>
 <section className={`card bar-hero ${dashboard.eventStrip}`}>
  {canViewEvents&&<div className={dashboard.eventInfo}>
   <h3>Event preflight</h3>
   {sync?.status!=="SYNCED"?<span>Saved status unconfirmed</span>:hasPermission(profile,'TOOLS_CALENDAR')?
    <BarEventChecks date={state.operatingDate} preflight={state.eventPreflight}/>:<span>Review checks in Event Command</span>}
   <button className="btn" onClick={()=>router.push("/operations/events")}>Open Event Command</button>
  </div>}
  <div className="quick-grid"><button onClick={()=>quick("Guest issue")}>+ Guest issue</button><button onClick={()=>quick("Maintenance")}>+ Maintenance</button><button onClick={()=>quick("Stock issue")}>+ Stock issue</button><button onClick={()=>quick("Intoxication / safety")}>+ Intoxication / safety</button></div>
 </section>
 {verification==="AUTHENTICATED"&&<BarAlcoholDashboardBridge/>}
 {parrot?.warning&&<section className="card bar-now"><div className="cardhead"><h3>Parrot sync</h3><span>STALE FALLBACK</span></div><p className="policy">{parrot.warning}. Last successful values remain visible and are explicitly marked stale.</p></section>}
 {parrotError&&<section className="card bar-now"><div className="cardhead"><h3>Parrot sync</h3><span>UNAVAILABLE</span></div><p className="policy">{parrotError}</p></section>}

 <section className="card bar-sales"><div className="cardhead"><h3>Sales / hour</h3><span>{sourceLabel}</span></div>{parrot&&parrot.hourly.length?<div>{parrot.hourly.map(row=><div className="now-row" key={row.hour}><span className="markstate">{row.hour}</span><div><b>{moneyExact.format(row.revenue)}</b><p>{row.orders} finished order{row.orders===1?"":"s"} · {row.items} item{row.items===1?"":"s"}</p></div><span className="due">POS</span></div>)}</div>:<p className="policy">{parrot?"No finished Parrot sales have been recorded in today’s hourly window yet.":"Connecting to Parrot transaction data."}</p>}</section>

 <section className="card bar-stock"><div className="cardhead"><h3>Top items today</h3><span>{sourceLabel}</span></div>{parrot&&parrot.topItems.length?<div>{parrot.topItems.map(item=><div className="now-row" key={item.name}><span className="markstate">×{item.quantity}</span><div><b>{item.name}</b><p>{item.category||"No Parrot category"}</p></div><span className="due">{money.format(item.revenue)}</span></div>)}</div>:<p className="policy">{parrot?"No finished-order items recorded yet today.":"Connecting to Parrot order items."}</p>}</section>

 <section className={`card bar-service ${dashboard.guestActivity}`}><div className={dashboard.gameHeader}><div><div className="cardhead"><h3>Guest activity</h3><span>VOLUNTEER GAME · MANUAL · SHARED HOUSE OS</span></div><p className="policy">Manual country drink game.</p></div><div className="actions"><button className="btn primary" onClick={()=>router.push("/operations/bar/drink-counter")}>Open Drink Counter</button>{profile&&canReadWorldBarActivity(profile)&&<button className="btn" onClick={()=>router.push("/operations/bar/activity")}>Management activity report</button>}</div></div><details className={dashboard.details}><summary>Details</summary><p className="policy">Tap a country to record a drink manually. No POS transaction is required. New entries save centrally with the signed-in account. New Game preserves shared history. Existing device-only history is not imported. Game entries do not change Parrot sales.</p></details></section>

 <BarMusicSense/>

 {canViewEvents&&<EventStock key={sourceIdentity}/>}
 <BarDashboardPurchasing refreshKey={String(summaryRefresh)} propertyId={inventory?.propertyId} items={inventory?.items??[]} thresholds={inventory?.standard?.thresholds??[]} freshness={inventoryError&&inventory?'STALE':inventory?.freshness??'UNAVAILABLE'} truncated={inventory?.coverage?.truncated??true} asOf={inventory?.asOf}/>
 <section className={`card bar-service ${dashboard.inventory}`}><div className="cardhead"><h3>Bar inventory</h3><span>{inventory?`PARROT ${inventory.freshness}`:inventoryError?"INVENTORY UNAVAILABLE":"CONNECTING"}</span></div><div className={dashboard.inventorySummary}>{[["Alcohol products",inventory?inventoryMix.alcohol:"—"],["Beer",inventory?inventoryMix.beer:"—"],["Spirits / liqueurs",inventory?inventoryMix.spirits:"—"],["Wine",inventory?inventoryMix.wine:"—"],["Negative stock",inventory?inventory.summary.negativeStock:"—"],["Low / out",inventory?inventoryMix.lowOrOut:"—"],["Count required",inventory?inventoryMix.countRequired:"—"]].map(([label,value])=><div key={label}><span>{label}</span><b>{value}</b></div>)}<div><span>Physical count / stock trust</span><b className={dashboard.trustBadge}>{inventory?inventory.trust.status.replaceAll("_"," "):"UNCONFIRMED"}</b><small>{inventory?`${inventory.summary.counted}/${inventory.summary.supplies} supplies counted`:"Parrot inventory"}</small></div></div><p className="policy" role="status">{inventory?`Confirmed ${new Date(inventory.asOf).toLocaleString("en-US",{timeZone:"America/Mexico_City"})} CDMX · ${inventory.freshness}`:inventoryError||"Reading inventory source…"}{inventory&&(!inventory.minAlarms?.available||inventoryError)?" · MIN assessment unavailable or last confirmed; existing alarms remain active.":""}</p>{Boolean(inventory?.minAlarms?.active.length)&&<div role="alert"><h4>Below MIN</h4><table className={dashboard.minTable}><thead><tr><th>Product</th><th>Current</th><th>MIN</th><th>Shortage</th></tr></thead><tbody>{inventory!.minAlarms!.active.map(alarm=><tr key={alarm.id}><th scope="row">{alarm.name}{alarm.lastConfirmedAt!==inventory!.minAlarms?.asOf&&<small>Last confirmed {new Date(alarm.lastConfirmedAt).toLocaleString("en-US",{timeZone:"America/Mexico_City"})} CDMX</small>}</th><td>{alarm.current} {alarm.unit}</td><td>{alarm.minimum} {alarm.unit}</td><td>{(alarm.minimum-alarm.current).toLocaleString("en-US",{maximumFractionDigits:6})} {alarm.unit}</td></tr>)}</tbody></table></div>}<details className={dashboard.details}><summary>Details</summary><p className="policy">{inventory?.trust.message} {inventory?.warning}</p><p className="policy">Count required means no physical count date; it does not mean MIN/PAR is missing. Low / out uses recorded stock thresholds. Alcohol products are live supply SKUs; spirits include tequila, mezcal, gin, vodka, rum, whisky and liqueur.</p><p className="policy">PAR is the Tuesday replenishment target. Review the weekly order in Live Inventory; negative stock and missing counts require a physical check. Actual COGS remains gated until physical stock is baselined and purchases, transfers and waste are consistently recorded.</p></details><div className="actions"><button className="btn primary" onClick={()=>router.push("/operations/inventory")}>Open Live Inventory</button></div></section>




 <section className={`card bar-close ${dashboard.closing}`}><details><summary><b>Closing checklist / reference</b><span>STANDARD · NOT LIVE STATUS</span></summary><div className="close-track">{[["LAST CALL","required"],["POS","reconcile"],["INVENTORY","secure"],["CLEAN","bar + terrace"],["DAMAGE","check"],["BASELINE","restore house"]].map(([a,b])=><div className="close-step" key={a}><b>{a}</b><span>{b}</span></div>)}</div><p className="policy">These are operating-standard steps, not claims that today&apos;s close has been completed.</p></details></section>
 </div></div>;
}
