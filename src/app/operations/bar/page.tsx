"use client";

import {useEffect,useMemo,useState} from "react";
import {useRouter} from "next/navigation";
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {BarGuestYieldRow,BarGuestYieldComparison,useCurrentBarGuestYield} from '@/components/BarGuestYield';
import type {BarGuestYield} from '@/domain/bar-guest-yield';
import {canReadWorldBarActivity} from '@/domain/world-at-bar';
import {useHouseRuntime} from "@/components/HouseRuntime";
import BarMusicSense from "@/components/BarMusicSense";
import {BarDashboardPurchasing} from '@/components/BarDashboardPurchasing';
import type {AlcoholReplenishmentSupply} from '@/domain/bar-alcohol-purchasing';
import type {BarInventoryThreshold} from '@/domain/bar-inventory-standard';
import {NOT_AVAILABLE_YET} from "@/config/integrations/source-registry";
import {operatingWeek} from "@/domain/operating-week";
import {barWeekGoal,confirmedBarWeekFacts,BAR_DAILY_AVERAGE_TARGET_MXN,BAR_WEEKLY_TARGET_MXN} from "@/domain/bar-performance";
import {barClosedDayTargetState,evaluateBarLivePace,type BarPaceModel} from "@/domain/bar-live-pace";
import type {BarSourceState} from "@/domain/bar-source-state";
import styles from "./bar-week.module.css";
import dashboard from "./bar-dashboard.module.css";

type ParrotToday={
 ok:true;source:"parrot";date:string;asOf:string;freshness:"LIVE"|"STALE";warning?:string;
 stores:Array<{uuid:string;name:string}>;
 summary:{revenue:number;grossSales:number;discounts:number;finishedOrders:number;customers:number;itemsSold:number;averageOrder:number};
 hourly:Array<{hour:string;revenue:number;orders:number;items:number}>;
 topItems:Array<{name:string;quantity:number;revenue:number;category:string|null}>;
 coverage:{ordersFetched:number;itemsFetched:number;truncated:boolean;rateLimitRemaining:number|null};
};
type ParrotWeek={
 guestYield?:BarGuestYield;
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
 const {state,addAudit}=useHouseRuntime();
 const [parrot,setParrot]=useState<ParrotToday|null>(null);
 const [parrotError,setParrotError]=useState("");
 const [weekData,setWeekData]=useState<ParrotWeek|null>(null);
 const [weekError,setWeekError]=useState("");
 const [weekIdentity,setWeekIdentity]=useState<string|null>(null);
 const guestYield=useCurrentBarGuestYield(weekData?.guestYield,Boolean(weekError),Boolean(verification==='AUTHENTICATED'&&profile&&hasPermission(profile,'BAR_VIEW')&&hasPropertyAccess(profile,'8335835769864192')&&sourceIdentity&&weekIdentity===sourceIdentity));
 const [summaryRefresh,setSummaryRefresh]=useState(0);
 const [inventory,setInventory]=useState<InventorySnapshot|null>(null);
 const [inventoryError,setInventoryError]=useState("");
 const pf=state.eventPreflight;
 const entries=Object.entries(pf);
 const ready=entries.filter(([,value])=>value==="READY").length;
 const atRisk=entries.filter(([,value])=>value==="AT_RISK").length;
 const blockers=entries.filter(([,value])=>value==="BLOCKER").length;
 const readiness=entries.length?blockers?"BLOCKED":atRisk?"AT RISK":"READY":NOT_AVAILABLE_YET;
 const quick=(type:string)=>addAudit("BAR",`${type} quick action opened from Bar Dashboard`,"Bar");

 useEffect(()=>{let active=true;const load=()=>{fetch("/api/integrations/parrot/today",{cache:"no-store"}).then(async response=>{const payload=await response.json();if(!response.ok||payload?.ok!==true)throw new Error(payload?.error||"Parrot unavailable.");if(active){setParrot(payload as ParrotToday);setParrotError("")}}).catch(error=>{if(active)setParrotError(error instanceof Error?error.message:"Parrot unavailable.")})};load();const timer=window.setInterval(load,LIVE_POLL_MS);return()=>{active=false;window.clearInterval(timer)}},[]);
 useEffect(()=>{let active=true;const load=()=>{fetch("/api/integrations/parrot/week",{cache:"no-store"}).then(async response=>{const payload=await response.json();if(!response.ok||payload?.ok!==true)throw new Error(payload?.error||"Parrot weekly performance unavailable.");if(active){setWeekData(payload as ParrotWeek);setWeekIdentity(sourceIdentity);setWeekError("")}}).catch(error=>{if(active)setWeekError(error instanceof Error?error.message:"Parrot weekly performance unavailable.")}).finally(()=>{if(active)setSummaryRefresh(value=>value+1)})};load();const timer=window.setInterval(load,WEEK_POLL_MS);return()=>{active=false;window.clearInterval(timer)}},[sourceIdentity]);
 useEffect(()=>{let active=true;const load=()=>{fetch("/api/integrations/parrot/inventory",{cache:"no-store"}).then(async response=>{const payload=await response.json();if(!response.ok||payload?.ok!==true)throw new Error(payload?.error||"Parrot inventory unavailable.");if(active){setInventory(payload as InventorySnapshot);setInventoryError("")}}).catch(error=>{if(active)setInventoryError(error instanceof Error?error.message:"Parrot inventory unavailable.")})};load();const timer=window.setInterval(load,INVENTORY_POLL_MS);return()=>{active=false;window.clearInterval(timer)}},[]);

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
 const liveParrot=parrot?.freshness==="LIVE";

 const sourceLabel=parrot?`PARROT ${parrot.freshness}`:parrotError?"PARROT UNAVAILABLE":"CONNECTING TO PARROT";
 const asOf=parrot?new Date(parrot.asOf).toLocaleTimeString("en-US",{timeZone:"America/Mexico_City",hour:"numeric",minute:"2-digit"}):null;
 const operatingDate=parrot?.date||state.operatingDate;
 const week=weekData?.week||operatingWeek(operatingDate);
 const weekDelta=weekData?.summary.vsSamePointLastWeekPct??null;
 const displayDays=weekData?.days??Array.from({length:7},(_,index)=>{const date=shiftIso(week.monday,index);return{date,day:dayLabel(date),status:(date>operatingDate?"FUTURE":"UNAVAILABLE") as "FUTURE"|"UNAVAILABLE",sourceState:undefined,sourceStatus:undefined,revenue:null,grossSales:null,discounts:null,orders:null,itemsSold:null,averageOrder:null,previousRevenue:null,previousVsPct:null}});
 const currentRevenue=weekData?.summary.revenue??null;
 const confirmedWeek=confirmedBarWeekFacts(displayDays);
 const displayedWeekRevenue=currentRevenue??confirmedWeek.revenue;
 const displayedWeekOrders=weekData?.summary.orders??confirmedWeek.orders;
 const displayedAverageOrder=weekData?.summary.averageOrder??confirmedWeek.averageOrder;
 const partialWeek=currentRevenue===null&&confirmedWeek.days>0;
 const provisionalWeek=displayDays.some(day=>day.sourceState==="PROVISIONAL"||day.sourceState==="LAST CONFIRMED");
 const goal=barWeekGoal({currentRevenue,closedRevenue:weekData?.summary.closedRevenue??null,closedDays:weekData?.summary.closedDays??Math.max(0,displayDays.filter(day=>day.status==="COMPLETE").length),closedDaysAvailable:weekData?.summary.closedDaysAvailable??0,weekComplete:false});
 const todayDay=displayDays.find(day=>day.date===operatingDate&&(day.status==="LIVE"||(day.status==="INCOMPLETE"&&day.revenue!==null)))??null;
 const todayLive=todayDay?.status==="LIVE";
 const paceTime=weekData?mexicoClock(weekData.asOf):null;
 const livePace=todayLive&&todayDay?.revenue!==null&&paceTime?evaluateBarLivePace({revenue:todayDay.revenue,localTime:paceTime,dailyTarget:BAR_DAILY_AVERAGE_TARGET_MXN,model:weekData?.paceModel??null}):null;
 const livePaceLabel=livePace?.state==="ON_PACE"?"ON PACE":livePace?.state==="WATCH"?"WATCH":livePace?.state==="AT_RISK"?"AT RISK":"PACE NOT ESTABLISHED";
 const livePaceClass=livePace?.state==="ON_PACE"?styles.paceGood:livePace?.state==="WATCH"?styles.paceWatch:livePace?.state==="AT_RISK"?styles.paceRisk:styles.paceNeutral;
 const statusLabel=provisionalWeek&&goal.status==="SUCCESS"?"PROVISIONAL TARGET REACHED":goal.status==="IN_PROGRESS"?"WEEK IN PROGRESS":goal.status.replaceAll("_"," ");
 const paceLabel=goal.pace==="ON_PACE"?"CLOSED-DAY AVG ON PACE":goal.pace==="BEHIND_PACE"?"CLOSED-DAY AVG BELOW 17K":"NO CLOSED-DAY PACE YET";
 const paceClass=goal.pace==="ON_PACE"?styles.paceGood:goal.pace==="BEHIND_PACE"?styles.paceRisk:styles.paceNeutral;
 const progress=Math.min(100,goal.progressPct??0);
 const lastWeekResult=weekData?.summary.lastFullWeekRevenue===null||weekData?.summary.lastFullWeekRevenue===undefined?"DATA INCOMPLETE":weekData.summary.lastFullWeekRevenue>=BAR_WEEKLY_TARGET_MXN?"SUCCESS":"BELOW TARGET";

 return <div className="page bar-page"><div className="pagehead"><div><div className="eyebrow">Bar operating console · REAL DATA ONLY</div><h1>Bar dashboard</h1></div><div className="right">{week.label}<br/>{sourceLabel}{asOf?` · ${asOf}`:""} · Apapacho main register + additional register</div></div><div className="grid">
 <section className={`card ${styles.weekCard}`}><div className="cardhead"><h3>Week {week.weekNumber} performance</h3><span>{weekData?`PARROT ${weekData.freshness} · `:""}MONDAY → SUNDAY</span></div>
 <div className={styles.statusRow}><div className={styles.statusMain}><b>{statusLabel}</b><p>{goal.status==="SUCCESS"?(provisionalWeek?`Provisional retained values reach ${money.format(BAR_WEEKLY_TARGET_MXN)}; closed-day archive confirmation is still pending.`:`The ${money.format(BAR_WEEKLY_TARGET_MXN)} weekly target has already been secured.`):`Final success is determined on the full Monday→Sunday result: at least ${money.format(BAR_WEEKLY_TARGET_MXN)}, equivalent to a ${money.format(BAR_DAILY_AVERAGE_TARGET_MXN)} seven-day average.`}</p></div><span className={`${styles.pace} ${paceClass}`}>{paceLabel}</span></div>
 <div className="manager-grid"><div><span>{partialWeek?"Confirmed sales this week":provisionalWeek?"Sales this week · provisional":"Sales this week"}</span><b>{displayedWeekRevenue===null?"—":money.format(displayedWeekRevenue)}</b><small>{partialWeek?`${confirmedWeek.days} usable day${confirmedWeek.days===1?"":"s"} · unsupported days excluded`:provisionalWeek?"includes retained values awaiting closed-day confirmation":"includes today&apos;s live sales"}</small></div><div><span>Closed-day average</span><b>{goal.closedDayAverage===null?"—":money.format(goal.closedDayAverage)}</b><small>{goal.closedDaysAvailable}/{goal.closedDays} closed day{goal.closedDays===1?"":"s"} confirmed · target {money.format(BAR_DAILY_AVERAGE_TARGET_MXN)}</small></div><div><span>{todayLive?"Today so far":"Today — last confirmed"}</span><b>{todayDay?.revenue===null||todayDay?.revenue===undefined?"—":money.format(todayDay.revenue)}</b><small>{todayLive?"live · not included as a closed day":todayDay?"last confirmed · freshness unconfirmed":"today feed unavailable"}</small></div><div><span>Needed / unclosed day</span><b>{goal.remainingDailyNeeded===null?"—":money.format(goal.remainingDailyNeeded)}</b><small>{goal.status==="SUCCESS"?(provisionalWeek?"provisional threshold reached · archive pending":"weekly target already secured"):`${goal.remainingDays} unclosed day${goal.remainingDays===1?"":"s"} remain`}</small></div></div>
 {todayLive?<div className={styles.livePaceBlock}><div><span>Live sales</span><b>{money.format(todayDay.revenue??0)}</b><small>authoritative Parrot · {paceTime} CDMX</small></div><div><span>Expected by now</span><b>{livePace?.expectedRevenue===null||livePace?.expectedRevenue===undefined?"—":money.format(livePace.expectedRevenue)}</b><small>median cumulative share of the {money.format(BAR_DAILY_AVERAGE_TARGET_MXN)} target</small></div><div><span>Variance to pace</span><b>{livePace?.variance===null||livePace?.variance===undefined?"—":signedMoney(livePace.variance)}</b><small>{livePace?.lowerBoundRevenue===null||livePace?.lowerBoundRevenue===undefined?"historical activity has not begun at this hour":`lower-quartile watch line ${money.format(livePace.lowerBoundRevenue)}`}</small></div><div><span>Pace state</span><b className={livePaceClass}>{livePaceLabel}</b><small>{weekData?.paceModel?`general curve · ${weekData.paceModel.sampleDays} complete days · ${weekData.paceModel.firstDate} → ${weekData.paceModel.lastDate}`:"complete-day history unavailable"}</small></div></div>:null}
 <div className={styles.progressBlock}><div className={styles.progressHead}><span>Weekly target progress</span><b>{goal.progressPct===null?"DATA INCOMPLETE":`${goal.progressPct.toFixed(1)}% · ${goal.gapToTarget===0?(provisionalWeek?"PROVISIONAL THRESHOLD REACHED":"TARGET SECURED"):`${money.format(goal.gapToTarget??0)} TO GO`}`}</b></div><div className={styles.progressTrack}><div className={`${styles.progressFill} ${goal.status==="SUCCESS"?styles.success:""}`} style={{width:`${progress}%`}}/></div></div>
 <div className="manager-grid"><div><span>Vs same point last week</span><b>{weekDelta===null?"—":`${weekDelta>=0?"+":""}${weekDelta}%`}</b><small>{weekData?.summary.samePointLastWeekRevenue===null||weekData?.summary.samePointLastWeekRevenue===undefined?"comparison unavailable":`${money.format(weekData.summary.samePointLastWeekRevenue)} equivalent point last week`}</small></div><div><span>Last full week</span><b>{weekData?.summary.lastFullWeekRevenue===null||weekData?.summary.lastFullWeekRevenue===undefined?"—":money.format(weekData.summary.lastFullWeekRevenue)}</b><small>{lastWeekResult} · target {money.format(BAR_WEEKLY_TARGET_MXN)}</small></div><div><span>{partialWeek?"Confirmed orders this week":provisionalWeek?"Orders this week · provisional":"Orders this week"}</span><b>{displayedWeekOrders??"—"}</b><small>{partialWeek?"eligible complete/live Parrot days only":"finished Parrot orders"}</small></div><div><span>{partialWeek?"Confirmed average order":provisionalWeek?"Average order · provisional":"Average order"}</span><b>{displayedAverageOrder===null?"—":money.format(displayedAverageOrder)}</b><small>{partialWeek?"confirmed net revenue / confirmed orders":"week net revenue / finished orders"}</small></div></div>
 <div className="divider"/><div className={styles.dayList}>{displayDays.map(day=>{const sourceState=day.sourceState??(day.status==="COMPLETE"?"CLOSED":day.status==="LIVE"?"LIVE":day.status==="UNAVAILABLE"?"UNAVAILABLE":"INCOMPLETE");const usable=day.revenue!==null&&["LIVE","PROVISIONAL","CLOSED","LAST CONFIRMED"].includes(sourceState);const closedTargetState=barClosedDayTargetState(day.status,day.revenue,BAR_DAILY_AVERAGE_TARGET_MXN);const closedVariance=closedTargetState!=="NOT_APPLICABLE"&&day.revenue!==null?day.revenue-BAR_DAILY_AVERAGE_TARGET_MXN:null;const dayLivePace=sourceState==="LIVE"&&day.date===operatingDate?livePace:null;const variance=closedVariance??dayLivePace?.variance??null;const varianceClass=variance===null?"":variance>=0?styles.positive:styles.negative;const compareClass=day.previousVsPct===null?"":day.previousVsPct>=0?styles.positive:styles.negative;const rowClass=sourceState==="LIVE"?`${styles.live} ${dayLivePace?.state==="ON_PACE"?styles.liveOnPace:dayLivePace?.state==="WATCH"?styles.liveWatch:dayLivePace?.state==="AT_RISK"?styles.liveRisk:""}`:closedTargetState==="BELOW_TARGET"?styles.closedBelow:day.status==="FUTURE"?styles.future:!usable?styles.unavailable:"";const varianceCopy=sourceState==="PROVISIONAL"?"provisional · included in running week, excluded from closed-day average":sourceState==="LAST CONFIRMED"?"last confirmed · freshness unconfirmed":sourceState==="CLOSED"&&closedVariance!==null?`${signedMoney(closedVariance)} vs ${money.format(BAR_DAILY_AVERAGE_TARGET_MXN)}`:dayLivePace?.variance!==null&&dayLivePace?.variance!==undefined?`${signedMoney(dayLivePace.variance)} vs expected by ${paceTime}`:sourceState==="LIVE"?"pace not established at this hour":"";return <div className={`${styles.dayRow} ${rowClass}`} key={day.date}><span className={styles.dayBadge}>{day.day}</span><div className={styles.dayIdentity}><b>{day.date}</b><span>{usable?`${sourceState} · ${day.orders??0} orders · ${day.itemsSold??0} POS items`:day.status==="FUTURE"?"Upcoming":`${sourceState} · source coverage unavailable`}</span>{day.sourceStatus&&<small>{day.sourceStatus}</small>}</div><div className={styles.daySales}>{day.revenue===null?<><b>{day.status==="FUTURE"?money.format(BAR_DAILY_AVERAGE_TARGET_MXN):"—"}</b><span>{day.status==="FUTURE"?"daily reference target":"missing data is never counted as zero"}</span></>:<><b>{money.format(day.revenue)}</b><span className={varianceClass}>{varianceCopy}</span></>}</div>{day.status!=="FUTURE"&&<BarGuestYieldRow date={day.date} metric={guestYield}/>}<div className={styles.dayCompare}>{day.previousRevenue===null?<><b>—</b><span>{day.status==="FUTURE"?"last-week comparison appears when day begins":"last-week comparison unavailable"}</span></>:<><b className={compareClass}>{day.previousVsPct===null?"—":signedPct(day.previousVsPct)}</b><span>vs {money.format(day.previousRevenue)} same {day.day.toLowerCase()} last week</span></>}</div></div>})}</div>
 <p className="policy"><strong>Success rule:</strong> individual days can be above or below {money.format(BAR_DAILY_AVERAGE_TARGET_MXN)}. The week is successful when total Monday→Sunday sales reach {money.format(BAR_WEEKLY_TARGET_MXN)}. The live day is shown separately and is not treated as a completed day when calculating the closed-day average.</p>{weekData?.warning&&<p className="policy">{weekData.warning}</p>}{weekError&&!weekData&&<p className="policy">Weekly Parrot feed: {weekError}. The seven-day frame remains visible while House OS retries.</p>}
 </section>
 <BarGuestYieldComparison metric={guestYield}/>
 <BarDashboardPurchasing refreshKey={String(summaryRefresh)} propertyId={inventory?.propertyId} items={inventory?.items??[]} thresholds={inventory?.standard?.thresholds??[]} freshness={inventoryError&&inventory?'STALE':inventory?.freshness??'UNAVAILABLE'} truncated={inventory?.coverage?.truncated??true} asOf={inventory?.asOf}/>
 <section className="card bar-hero"><div className="lead"><span>Bar readiness</span><b>{readiness}</b><small>{entries.length?`${ready}/${entries.length} recorded preflight items ready`:"No live preflight record"}</small></div><div><span>{liveParrot?"Revenue":"Last known revenue"}</span><b>{parrot?money.format(parrot.summary.revenue):NOT_AVAILABLE_YET}</b><small>{parrot?liveParrot?"Parrot · finished orders · net after discounts":"stale Parrot value · not confirmed current":"Parrot POS connecting"}</small></div><div><span>{liveParrot?"Orders":"Last known orders"}</span><b>{parrot?parrot.summary.finishedOrders:NOT_AVAILABLE_YET}</b><small>{parrot?liveParrot?"finished POS orders":"stale Parrot value":"Parrot POS connecting"}</small></div><div><span>{liveParrot?"Items sold":"Last known items sold"}</span><b>{parrot?parrot.summary.itemsSold:NOT_AVAILABLE_YET}</b><small>{parrot?liveParrot?"active POS item quantity · not assumed to be drinks":"stale Parrot value":"transaction feed required"}</small></div><div><span>{liveParrot?"Avg order":"Last known avg order"}</span><b>{parrot?money.format(parrot.summary.averageOrder):NOT_AVAILABLE_YET}</b><small>{parrot?liveParrot?"net revenue / finished orders":"stale Parrot value":"transaction feed required"}</small></div><div><span>{liveParrot?"Discounts":"Last known discounts"}</span><b>{parrot?money.format(parrot.summary.discounts):NOT_AVAILABLE_YET}</b><small>{parrot?liveParrot?`gross ${money.format(parrot.summary.grossSales)}`:"stale Parrot value":"POS source required"}</small></div></section>

 {parrot?.warning&&<section className="card bar-now"><div className="cardhead"><h3>Parrot sync</h3><span>STALE FALLBACK</span></div><p className="policy">{parrot.warning}. Last successful values remain visible and are explicitly marked stale.</p></section>}
 {parrotError&&!parrot&&<section className="card bar-now"><div className="cardhead"><h3>Parrot sync</h3><span>UNAVAILABLE</span></div><p className="policy">{parrotError}</p></section>}

 <section className="card bar-now"><div className="cardhead"><h3>NOW</h3><span>recorded exceptions + next actions</span></div>{entries.length?<div>{entries.filter(([,value])=>value!=="READY").slice(0,6).map(([key,status])=><div className="now-row" key={key}><span className="markstate">!</span><div><b>{key.replaceAll("_"," ")}</b><p>Recorded event-preflight state requires attention before it can be considered controlled.</p></div><span className="due">{status}</span></div>)}{!entries.some(([,value])=>value!=="READY")&&<div className="now-row"><span className="markstate">✓</span><div><b>No recorded bar preflight exception.</b><p>All currently recorded preflight items are READY.</p></div><span className="due">CONTROLLED</span></div>}</div>:<p className="policy">{NOT_AVAILABLE_YET}. No live bar/event preflight state has been recorded.</p>}<div className="quick-grid"><button onClick={()=>quick("Guest issue")}>+ Guest issue</button><button onClick={()=>quick("Maintenance")}>+ Maintenance</button><button onClick={()=>quick("Stock issue")}>+ Stock issue</button><button onClick={()=>quick("Intoxication / safety")}>+ Intoxication / safety</button></div></section>

 <section className="card bar-event"><div className="cardhead"><h3>Event readiness</h3><span>{entries.length?"HOUSE OS RECORDED STATE":"NOT AVAILABLE YET"}</span></div>{entries.length?<div className={`go-gate ${blockers?"stop":atRisk?"risk":"go"}`}><b>{blockers?"NO-GO":atRisk?"GO WITH MITIGATION":"READY"}</b><p>{blockers?`${blockers} recorded blocker${blockers===1?"":"s"} require resolution or explicit override.`:atRisk?`${atRisk} recorded readiness item${atRisk===1?"":"s"} require mitigation.`:"All recorded preflight items are ready."}</p></div>:<p className="policy">No current event-preflight record exists. House OS will not infer whether the bar is in PREP, LIVE or CLOSE state.</p>}<div className="actions"><button className="btn primary" onClick={()=>router.push("/operations/events")}>Open Event Command</button></div></section>

 <section className="card bar-sales"><div className="cardhead"><h3>Sales / hour</h3><span>{parrot?`PARROT ${parrot.freshness}`:"WAITING FOR POS"}</span></div>{parrot&&parrot.hourly.length?<div>{parrot.hourly.map(row=><div className="now-row" key={row.hour}><span className="markstate">{row.hour}</span><div><b>{moneyExact.format(row.revenue)}</b><p>{row.orders} finished order{row.orders===1?"":"s"} · {row.items} item{row.items===1?"":"s"}</p></div><span className="due">POS</span></div>)}</div>:<p className="policy">{parrot?"No finished Parrot sales have been recorded in today’s hourly window yet.":"Connecting to Parrot transaction data."}</p>}</section>

 <section className="card bar-stock"><div className="cardhead"><h3>Top items today</h3><span>{parrot?`${parrot.summary.itemsSold} POS items`:"PARROT"}</span></div>{parrot&&parrot.topItems.length?<div>{parrot.topItems.map(item=><div className="now-row" key={item.name}><span className="markstate">×{item.quantity}</span><div><b>{item.name}</b><p>{item.category||"No Parrot category"}</p></div><span className="due">{money.format(item.revenue)}</span></div>)}</div>:<p className="policy">{parrot?"No finished-order items recorded yet today.":"Connecting to Parrot order items."}</p>}</section>

 <section className={`card bar-service ${dashboard.guestActivity}`}><div className={dashboard.gameHeader}><div><div className="cardhead"><h3>Guest activity</h3><span>VOLUNTEER GAME · MANUAL · SHARED HOUSE OS</span></div><p className="policy">Manual country drink game.</p></div><div className="actions"><button className="btn primary" onClick={()=>router.push("/operations/bar/drink-counter")}>Open Drink Counter</button>{profile&&canReadWorldBarActivity(profile)&&<button className="btn" onClick={()=>router.push("/operations/bar/activity")}>Management activity report</button>}</div></div><details className={dashboard.details}><summary>Details</summary><p className="policy">Tap a country to record a drink manually. No POS transaction is required. New entries save centrally with the signed-in account. New Game preserves shared history. Existing device-only history is not imported. Game entries do not change Parrot sales.</p></details></section>

 <BarMusicSense/>

 <section className={`card bar-service ${dashboard.inventory}`}><div className="cardhead"><h3>Bar inventory</h3><span>{inventory?`PARROT ${inventory.freshness}`:inventoryError?"INVENTORY UNAVAILABLE":"CONNECTING"}</span></div><div className={dashboard.inventorySummary}>{[["Alcohol products",inventory?inventoryMix.alcohol:"—"],["Beer",inventory?inventoryMix.beer:"—"],["Spirits / liqueurs",inventory?inventoryMix.spirits:"—"],["Wine",inventory?inventoryMix.wine:"—"],["Negative stock",inventory?inventory.summary.negativeStock:"—"],["Low / out",inventory?inventoryMix.lowOrOut:"—"],["Count required",inventory?inventoryMix.countRequired:"—"]].map(([label,value])=><div key={label}><span>{label}</span><b>{value}</b></div>)}<div><span>Physical count / stock trust</span><b className={dashboard.trustBadge}>{inventory?inventory.trust.status.replaceAll("_"," "):"UNCONFIRMED"}</b><small>{inventory?`${inventory.summary.counted}/${inventory.summary.supplies} supplies counted`:"Parrot inventory"}</small></div></div><p className="policy" role="status">{inventory?`Confirmed ${new Date(inventory.asOf).toLocaleString("en-US",{timeZone:"America/Mexico_City"})} CDMX · ${inventory.freshness}`:inventoryError||"Reading inventory source…"}{inventory&&(!inventory.minAlarms?.available||inventoryError)?" · MIN assessment unavailable or last confirmed; existing alarms remain active.":""}</p>{Boolean(inventory?.minAlarms?.active.length)&&<div role="alert"><h4>Below MIN</h4><table className={dashboard.minTable}><thead><tr><th>Product</th><th>Current</th><th>MIN</th><th>Shortage</th></tr></thead><tbody>{inventory!.minAlarms!.active.map(alarm=><tr key={alarm.id}><th scope="row">{alarm.name}{alarm.lastConfirmedAt!==inventory!.minAlarms?.asOf&&<small>Last confirmed {new Date(alarm.lastConfirmedAt).toLocaleString("en-US",{timeZone:"America/Mexico_City"})} CDMX</small>}</th><td>{alarm.current} {alarm.unit}</td><td>{alarm.minimum} {alarm.unit}</td><td>{(alarm.minimum-alarm.current).toLocaleString("en-US",{maximumFractionDigits:6})} {alarm.unit}</td></tr>)}</tbody></table></div>}<details className={dashboard.details}><summary>Details</summary><p className="policy">{inventory?.trust.message} {inventory?.warning}</p><p className="policy">Count required means no physical count date; it does not mean MIN/PAR is missing. Low / out uses recorded stock thresholds. Alcohol products are live supply SKUs; spirits include tequila, mezcal, gin, vodka, rum, whisky and liqueur.</p><p className="policy">PAR is the Tuesday replenishment target. Review the weekly order in Live Inventory; negative stock and missing counts require a physical check. Actual COGS remains gated until physical stock is baselined and purchases, transfers and waste are consistently recorded.</p></details><div className="actions"><button className="btn primary" onClick={()=>router.push("/operations/inventory")}>Open Live Inventory</button></div></section>




 <section className={`card bar-close ${dashboard.closing}`}><details><summary><b>Closing checklist / reference</b><span>STANDARD · NOT LIVE STATUS</span></summary><div className="close-track">{[["LAST CALL","required"],["POS","reconcile"],["INVENTORY","secure"],["CLEAN","bar + terrace"],["DAMAGE","check"],["BASELINE","restore house"]].map(([a,b])=><div className="close-step" key={a}><b>{a}</b><span>{b}</span></div>)}</div><p className="policy">These are operating-standard steps, not claims that today&apos;s close has been completed.</p></details></section>
 </div></div>;
}
