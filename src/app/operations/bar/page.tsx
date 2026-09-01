"use client";

import {useEffect,useMemo,useState} from "react";
import {useRouter} from "next/navigation";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {NOT_AVAILABLE_YET} from "@/config/integrations/source-registry";
import {operatingWeek} from "@/domain/operating-week";

type ParrotToday={
 ok:true;source:"parrot";date:string;asOf:string;freshness:"LIVE"|"STALE";warning?:string;
 stores:Array<{uuid:string;name:string}>;
 summary:{revenue:number;grossSales:number;discounts:number;finishedOrders:number;customers:number;itemsSold:number;averageOrder:number};
 hourly:Array<{hour:string;revenue:number;orders:number;items:number}>;
 topItems:Array<{name:string;quantity:number;revenue:number;category:string|null}>;
 coverage:{ordersFetched:number;itemsFetched:number;truncated:boolean;rateLimitRemaining:number|null};
};
type ParrotWeek={
 ok:true;source:"parrot";asOf:string;freshness:"LIVE"|"STALE";warning?:string;
 week:{weekNumber:number;weekYear:number;monday:string;sunday:string;label:string};
 summary:{revenue:number;grossSales:number;discounts:number;orders:number;itemsSold:number;averageOrder:number;bestDay:string|null;bestDayRevenue:number;samePointLastWeekRevenue:number;vsSamePointLastWeekPct:number|null;lastFullWeekRevenue:number};
 days:Array<{date:string;day:string;status:"COMPLETE"|"LIVE"|"FUTURE";revenue:number;grossSales:number;discounts:number;orders:number;itemsSold:number;averageOrder:number}>;
 comparison:{monday:string;sunday:string;through:string;label:string};
 coverage:{ordersFetched:number;itemsFetched:number;previousWeekOrdersFetched:number;truncated:boolean;rateLimitRemaining:number|null};
};

type InventoryItem={
 uuid:string;name:string;category:string|null;lastCountDate:string|null;
 status:"NEGATIVE"|"OUT"|"BELOW_MIN"|"BELOW_IDEAL"|"THRESHOLDS_NOT_SET"|"OK";
};
type InventorySnapshot={
 ok:true;source:"parrot";asOf:string;freshness:"LIVE"|"STALE";warning?:string;
 trust:{status:"BASELINE_REQUIRED"|"WATCH"|"CONTROLLED";message:string};
 summary:{supplies:number;negativeStock:number;zeroStock:number;positiveStock:number;counted:number;neverCounted:number;minConfigured:number;idealConfigured:number;priceConfigured:number;positiveInventoryValue:number;categories:number;suppliers:number;lastPhysicalCountAt:string|null};
 items:InventoryItem[];
};

const money=new Intl.NumberFormat("en-US",{style:"currency",currency:"MXN",maximumFractionDigits:0});
const moneyExact=new Intl.NumberFormat("en-US",{style:"currency",currency:"MXN",minimumFractionDigits:2,maximumFractionDigits:2});
const normalize=(value:string|null)=>value?.trim().toLowerCase()||"";
const beerCategory=(category:string|null)=>["cerveza","beer"].some(term=>normalize(category).includes(term));
const wineCategory=(category:string|null)=>["vino","wine"].some(term=>normalize(category).includes(term));
const spiritCategory=(category:string|null)=>["tequila","mezcal","gin","ginebra","liquor","liqueur","licor","vodka","rum","ron","whiskey","whisky","brandy","cognac"].some(term=>normalize(category).includes(term));

export default function BarPage(){
 const router=useRouter();
 const {state,addAudit}=useHouseRuntime();
 const [parrot,setParrot]=useState<ParrotToday|null>(null);
 const [parrotError,setParrotError]=useState("");
 const [weekData,setWeekData]=useState<ParrotWeek|null>(null);
 const [weekError,setWeekError]=useState("");
 const [inventory,setInventory]=useState<InventorySnapshot|null>(null);
 const [inventoryError,setInventoryError]=useState("");
 const pf=state.eventPreflight;
 const entries=Object.entries(pf);
 const ready=entries.filter(([,value])=>value==="READY").length;
 const atRisk=entries.filter(([,value])=>value==="AT_RISK").length;
 const blockers=entries.filter(([,value])=>value==="BLOCKER").length;
 const readiness=entries.length?blockers?"BLOCKED":atRisk?"AT RISK":"READY":NOT_AVAILABLE_YET;
 const quick=(type:string)=>addAudit("BAR",`${type} quick action opened from Bar Dashboard`,"Bar");

 useEffect(()=>{let active=true;const load=()=>{fetch("/api/integrations/parrot/today",{cache:"no-store"}).then(async response=>{const payload=await response.json();if(!response.ok||payload?.ok!==true)throw new Error(payload?.error||"Parrot unavailable.");if(active){setParrot(payload as ParrotToday);setParrotError("")}}).catch(error=>{if(active)setParrotError(error instanceof Error?error.message:"Parrot unavailable.")})};load();const timer=window.setInterval(load,60_000);return()=>{active=false;window.clearInterval(timer)}},[]);
 useEffect(()=>{let active=true;const load=()=>{fetch("/api/integrations/parrot/week",{cache:"no-store"}).then(async response=>{const payload=await response.json();if(!response.ok||payload?.ok!==true)throw new Error(payload?.error||"Parrot weekly performance unavailable.");if(active){setWeekData(payload as ParrotWeek);setWeekError("")}}).catch(error=>{if(active)setWeekError(error instanceof Error?error.message:"Parrot weekly performance unavailable.")})};load();const timer=window.setInterval(load,5*60_000);return()=>{active=false;window.clearInterval(timer)}},[]);
 useEffect(()=>{let active=true;const load=()=>{fetch("/api/integrations/parrot/inventory",{cache:"no-store"}).then(async response=>{const payload=await response.json();if(!response.ok||payload?.ok!==true)throw new Error(payload?.error||"Parrot inventory unavailable.");if(active){setInventory(payload as InventorySnapshot);setInventoryError("")}}).catch(error=>{if(active)setInventoryError(error instanceof Error?error.message:"Parrot inventory unavailable.")})};load();const timer=window.setInterval(load,60_000);return()=>{active=false;window.clearInterval(timer)}},[]);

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

 const sourceLabel=parrot?`PARROT ${parrot.freshness}`:parrotError?"PARROT UNAVAILABLE":"CONNECTING TO PARROT";
 const asOf=parrot?new Date(parrot.asOf).toLocaleTimeString("en-US",{timeZone:"America/Mexico_City",hour:"numeric",minute:"2-digit"}):null;
 const week=weekData?.week||operatingWeek(parrot?.date||state.operatingDate);
 const weekDelta=weekData?.summary.vsSamePointLastWeekPct??null;

 return <div className="page bar-page"><div className="pagehead"><div><div className="eyebrow">Bar operating console · REAL DATA ONLY</div><h1>Bar dashboard</h1></div><div className="right">{week.label}<br/>{sourceLabel}{asOf?` · ${asOf}`:""} · Apapacho main register + additional register</div></div><div className="grid">
 <section className="card bar-service"><div className="cardhead"><h3>{weekData?`Week ${week.weekNumber} performance`:"Current bar week"}</h3><span>{weekData?`PARROT ${weekData.freshness} · MONDAY → SUNDAY`:"MONDAY → SUNDAY"}</span></div>{weekData?<><div className="manager-grid"><div><span>Sales this week</span><b>{money.format(weekData.summary.revenue)}</b><small>{week.monday} → now · net finished-order revenue</small></div><div><span>Vs same point last week</span><b>{weekDelta===null?"—":`${weekDelta>=0?"+":""}${weekDelta}%`}</b><small>{money.format(weekData.summary.samePointLastWeekRevenue)} at the equivalent point last week</small></div><div><span>Orders this week</span><b>{weekData.summary.orders}</b><small>finished Parrot orders</small></div><div><span>Average order</span><b>{money.format(weekData.summary.averageOrder)}</b><small>week net revenue / finished orders</small></div></div><div className="divider"/><div className="manager-grid"><div><span>POS items sold</span><b>{weekData.summary.itemsSold}</b><small>active item quantity · not assumed to equal drinks</small></div><div><span>Last full week</span><b>{money.format(weekData.summary.lastFullWeekRevenue)}</b><small>{weekData.comparison.monday} → {weekData.comparison.sunday}</small></div><div><span>Best day so far</span><b>{weekData.summary.bestDay?money.format(weekData.summary.bestDayRevenue):"—"}</b><small>{weekData.summary.bestDay||"No finished sales yet"}</small></div><div><span>Discounts this week</span><b>{money.format(weekData.summary.discounts)}</b><small>gross {money.format(weekData.summary.grossSales)}</small></div></div><div className="divider"/><div>{weekData.days.map(day=><div className="now-row" key={day.date}><span className="markstate">{day.day}</span><div><b>{day.date}</b><p>{day.status==="FUTURE"?"Week has not reached this day yet.":`${day.orders} finished order${day.orders===1?"":"s"} · ${day.itemsSold} POS item${day.itemsSold===1?"":"s"}`}</p></div><span className="due">{day.status==="FUTURE"?"—":money.format(day.revenue)} · {day.status}</span></div>)}</div><p className="policy"><strong>Comparison rule:</strong> the percentage compares this week only to the same elapsed point last week. Last full week is shown separately so a partial current week is never compared to seven completed days.</p>{weekData.warning&&<p className="policy">{weekData.warning}</p>}</>:<p className="policy">{weekError||`Loading Parrot performance for ${week.label}.`}</p>}</section>
 <section className="card bar-hero"><div className="lead"><span>Bar readiness</span><b>{readiness}</b><small>{entries.length?`${ready}/${entries.length} recorded preflight items ready`:"No live preflight record"}</small></div><div><span>Revenue</span><b>{parrot?money.format(parrot.summary.revenue):NOT_AVAILABLE_YET}</b><small>{parrot?"Parrot · finished orders · net after discounts":"Parrot POS connecting"}</small></div><div><span>Orders</span><b>{parrot?parrot.summary.finishedOrders:NOT_AVAILABLE_YET}</b><small>{parrot?"finished POS orders":"Parrot POS connecting"}</small></div><div><span>Items sold</span><b>{parrot?parrot.summary.itemsSold:NOT_AVAILABLE_YET}</b><small>{parrot?"active POS item quantity · not assumed to be drinks":"transaction feed required"}</small></div><div><span>Avg order</span><b>{parrot?money.format(parrot.summary.averageOrder):NOT_AVAILABLE_YET}</b><small>{parrot?"net revenue / finished orders":"transaction feed required"}</small></div><div><span>Discounts</span><b>{parrot?money.format(parrot.summary.discounts):NOT_AVAILABLE_YET}</b><small>{parrot?`gross ${money.format(parrot.summary.grossSales)}`:"POS source required"}</small></div></section>

 {parrot?.warning&&<section className="card bar-now"><div className="cardhead"><h3>Parrot sync</h3><span>STALE FALLBACK</span></div><p className="policy">{parrot.warning}. Last successful values remain visible and are explicitly marked stale.</p></section>}
 {parrotError&&!parrot&&<section className="card bar-now"><div className="cardhead"><h3>Parrot sync</h3><span>UNAVAILABLE</span></div><p className="policy">{parrotError}</p></section>}

 <section className="card bar-now"><div className="cardhead"><h3>NOW</h3><span>recorded exceptions + next actions</span></div>{entries.length?<div>{entries.filter(([,value])=>value!=="READY").slice(0,6).map(([key,status])=><div className="now-row" key={key}><span className="markstate">!</span><div><b>{key.replaceAll("_"," ")}</b><p>Recorded event-preflight state requires attention before it can be considered controlled.</p></div><span className="due">{status}</span></div>)}{!entries.some(([,value])=>value!=="READY")&&<div className="now-row"><span className="markstate">✓</span><div><b>No recorded bar preflight exception.</b><p>All currently recorded preflight items are READY.</p></div><span className="due">CONTROLLED</span></div>}</div>:<p className="policy">{NOT_AVAILABLE_YET}. No live bar/event preflight state has been recorded.</p>}<div className="quick-grid"><button onClick={()=>quick("Guest issue")}>+ Guest issue</button><button onClick={()=>quick("Maintenance")}>+ Maintenance</button><button onClick={()=>quick("Stock issue")}>+ Stock issue</button><button onClick={()=>quick("Intoxication / safety")}>+ Intoxication / safety</button></div></section>

 <section className="card bar-event"><div className="cardhead"><h3>Event readiness</h3><span>{entries.length?"HOUSE OS RECORDED STATE":"NOT AVAILABLE YET"}</span></div>{entries.length?<div className={`go-gate ${blockers?"stop":atRisk?"risk":"go"}`}><b>{blockers?"NO-GO":atRisk?"GO WITH MITIGATION":"READY"}</b><p>{blockers?`${blockers} recorded blocker${blockers===1?"":"s"} require resolution or explicit override.`:atRisk?`${atRisk} recorded readiness item${atRisk===1?"":"s"} require mitigation.`:"All recorded preflight items are ready."}</p></div>:<p className="policy">No current event-preflight record exists. House OS will not infer whether the bar is in PREP, LIVE or CLOSE state.</p>}<div className="actions"><button className="btn primary" onClick={()=>router.push("/operations/events")}>Open Event Command</button></div></section>

 <section className="card bar-sales"><div className="cardhead"><h3>Sales / hour</h3><span>{parrot?`PARROT ${parrot.freshness}`:"WAITING FOR POS"}</span></div>{parrot&&parrot.hourly.length?<div>{parrot.hourly.map(row=><div className="now-row" key={row.hour}><span className="markstate">{row.hour}</span><div><b>{moneyExact.format(row.revenue)}</b><p>{row.orders} finished order{row.orders===1?"":"s"} · {row.items} item{row.items===1?"":"s"}</p></div><span className="due">POS</span></div>)}</div>:<p className="policy">{parrot?"No finished Parrot sales have been recorded in today’s hourly window yet.":"Connecting to Parrot transaction data."}</p>}</section>

 <section className="card bar-stock"><div className="cardhead"><h3>Top items today</h3><span>{parrot?`${parrot.summary.itemsSold} POS items`:"PARROT"}</span></div>{parrot&&parrot.topItems.length?<div>{parrot.topItems.map(item=><div className="now-row" key={item.name}><span className="markstate">×{item.quantity}</span><div><b>{item.name}</b><p>{item.category||"No Parrot category"}</p></div><span className="due">{money.format(item.revenue)}</span></div>)}</div>:<p className="policy">{parrot?"No finished-order items recorded yet today.":"Connecting to Parrot order items."}</p>}</section>

 <section className="card bar-service"><div className="cardhead"><h3>Guest activity</h3><span>VOLUNTEER GAME · PARROT CONNECTED</span></div><p className="policy"><strong>World at the Bar.</strong> Parrot now supplies the live drink-count signal, pace and peak-hour information. The volunteer only assigns detected drinks to nationalities; Reset / New Game starts a fresh game baseline without changing Parrot sales.</p><div className="actions"><button className="btn primary" onClick={()=>router.push("/world-at-the-bar.html")}>Open Drink Counter</button></div></section>

 <section className="card bar-service"><div className="cardhead"><h3>Bar inventory mix</h3><span>{inventory?`PARROT ${inventory.freshness}`:inventoryError?"INVENTORY UNAVAILABLE":"CONNECTING"}</span></div><div className="manager-grid"><div><span>Alcohol products</span><b>{inventory?inventoryMix.alcohol:"—"}</b><small>live supply SKUs</small></div><div><span>Beer</span><b>{inventory?inventoryMix.beer:"—"}</b><small>Parrot beer supplies</small></div><div><span>Spirits / liqueurs</span><b>{inventory?inventoryMix.spirits:"—"}</b><small>tequila · mezcal · gin · vodka · rum · whisky · liqueur</small></div><div><span>Wine</span><b>{inventory?inventoryMix.wine:"—"}</b><small>Parrot wine supplies</small></div></div><div className="divider"/><div className="manager-grid"><div><span>Negative stock</span><b>{inventory?inventory.summary.negativeStock:"—"}</b><small>inventory exception</small></div><div><span>Low / out</span><b>{inventory?inventoryMix.lowOrOut:"—"}</b><small>threshold-driven once configured</small></div><div><span>Count required</span><b>{inventory?inventoryMix.countRequired:"—"}</b><small>no physical count date</small></div><div><span>Inventory trust</span><b>{inventory?inventory.trust.status.replaceAll("_"," "):"—"}</b><small>{inventory?`${inventory.summary.counted}/${inventory.summary.supplies} supplies counted`:"Parrot inventory"}</small></div></div><div className="actions"><button className="btn primary" onClick={()=>router.push("/operations/inventory")}>Open Live Inventory</button></div></section>

 <section className="card bar-service"><div className="cardhead"><h3>Stock attention</h3><span>PARROT INVENTORY CONNECTED</span></div><p className="policy">House OS reads current supplies, recorded costs, suppliers, physical-count dates, recipe-unit quantities and Parrot stock thresholds. Inventory exceptions are shown as recorded; negative stock is never normalized away.</p><div className="actions"><button className="btn primary" onClick={()=>router.push("/operations/inventory")}>Open Live Inventory</button></div></section>

 <section className="card bar-manager"><div className="cardhead"><h3>Bar Manager lens</h3><span>{sourceLabel}</span></div><div className="manager-grid"><div><span>Net revenue</span><b>{parrot?money.format(parrot.summary.revenue):NOT_AVAILABLE_YET}</b><small>Parrot finished orders</small></div><div><span>Gross sales</span><b>{parrot?money.format(parrot.summary.grossSales):NOT_AVAILABLE_YET}</b><small>before discounts</small></div><div><span>Discounts</span><b>{parrot?money.format(parrot.summary.discounts):NOT_AVAILABLE_YET}</b><small>Parrot order discounts</small></div><div><span>COGS</span><b>{NOT_AVAILABLE_YET}</b><small>physical baseline + movement control required</small></div></div><div className="divider"/><p className="policy"><strong>Truth rule:</strong> sales and current Parrot inventory quantities are connected. Actual COGS remains gated until physical stock is baselined and purchases, transfers and waste are consistently recorded.</p>{parrot&&<p className="policy">Sales coverage: {parrot.coverage.ordersFetched} orders fetched · {parrot.coverage.itemsFetched} order items fetched{parrot.coverage.truncated?" · API page cap reached":""}.</p>}</section>

 <section className="card bar-close"><div className="cardhead"><h3>Close / return to baseline</h3><span>STANDARD · NOT LIVE STATUS</span></div><div className="close-track">{[["LAST CALL","required"],["POS","reconcile"],["INVENTORY","secure"],["CLEAN","bar + terrace"],["DAMAGE","check"],["BASELINE","restore house"]].map(([a,b])=><div className="close-step" key={a}><b>{a}</b><span>{b}</span></div>)}</div><p className="policy">These are operating-standard steps, not claims that today&apos;s close has been completed.</p></section>
 </div></div>;
}
