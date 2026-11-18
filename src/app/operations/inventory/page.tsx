"use client";

import {useEffect,useMemo,useState} from "react";
import Link from "next/link";
import {BarInventoryThresholdPanel} from "@/components/BarInventoryThresholdPanel";
import {BarReplenishmentPanel} from '@/components/BarReplenishmentPanel';
import {BarAlcoholDynamicCost} from '@/components/BarAlcoholDynamicCost';
import {BarManualPurchase} from '@/components/BarManualPurchase';
import {BarStockParBar} from '@/components/BarStockParBar';
import type {PurchasingFact} from '@/domain/bar-alcohol-purchasing';
import {barConfirmedUnit,barUnitLabel} from '@/domain/bar-count-units';
import {useBarInventoryStandard} from "@/lib/use-bar-inventory-standard";
import {barInventoryThresholdMap,evaluateBarInventoryStatus} from "@/domain/bar-inventory-standard";
import styles from "./inventory.module.css";

type InventoryStatus="NEGATIVE"|"OUT"|"BELOW_MIN"|"BELOW_IDEAL"|"THRESHOLDS_NOT_SET"|"OK";
type InventoryItem={
 uuid:string;supplyId:string|null;sku:string|null;name:string;category:string|null;supplier:string|null;supplierUuid?:string|null;
 price:number|null;priceWithTaxes:number|null;currentCountPresentation:number;currentCountRecipe:number;
 presentationName:string|null;presentationUnit:string|null;recipeUnit:string|null;presentationToRecipeMultiplier:number|null;
 minCount:number|null;idealCount:number|null;lastCount:number|null;lastCountDate:string|null;lastPurchaseAt:string|null;updatedAt:string|null;
 sourceStatus:InventoryStatus;houseMinimum:number|null;houseIdeal:number|null;status:InventoryStatus;recordedValue:number;displayUnit?:string|null;
};
type InventorySnapshot={
 ok:true;source:"parrot";propertyId:string;asOf:string;freshness:"LIVE"|"STALE";warning?:string;
 supplyCenter:{uuid:string;name:string};
 trust:{status:"BASELINE_REQUIRED"|"WATCH"|"CONTROLLED";message:string};
 summary:{supplies:number;negativeStock:number;zeroStock:number;positiveStock:number;counted:number;neverCounted:number;minConfigured:number;idealConfigured:number;priceConfigured:number;positiveInventoryValue:number;categories:number;suppliers:number;lastPhysicalCountAt:string|null};
 sourceThresholdSummary:{minConfigured:number;idealConfigured:number};
 standard:{publishedVersion:number|null;publishedAt:string|null;publishedBy:string|null;thresholdsConfigured:number;draftVersion:number|null};
 items:InventoryItem[];
 coverage:{suppliesFetched:number;truncated:boolean;rateLimitRemaining:number|null};
};
type Filter="ALL"|"EXCEPTIONS"|"NEGATIVE"|"COUNT_REQUIRED"|"LOW"|"OK";

const money=new Intl.NumberFormat("en-US",{style:"currency",currency:"MXN",maximumFractionDigits:0});
const moneyExact=new Intl.NumberFormat("en-US",{style:"currency",currency:"MXN",minimumFractionDigits:2,maximumFractionDigits:2});
const qty=new Intl.NumberFormat("en-US",{maximumFractionDigits:2});
const statusLabels:Record<InventoryStatus,string>={NEGATIVE:"NEGATIVE",OUT:"OUT",BELOW_MIN:"BELOW MIN",BELOW_IDEAL:"BELOW PAR",THRESHOLDS_NOT_SET:"NO STANDARD",OK:"OK"};
const filterLabels:Record<Filter,string>={ALL:"All",EXCEPTIONS:"Needs attention",NEGATIVE:"Negative",COUNT_REQUIRED:"Count required",LOW:"Low / out",OK:"Controlled"};

function localStamp(value:string){return new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"numeric",minute:"2-digit",month:"short",day:"2-digit"}).format(new Date(value))}
function shortDate(value:string|null){if(!value)return"Never";const date=new Date(value);return Number.isNaN(date.getTime())?value:new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",month:"short",day:"2-digit",year:"numeric"}).format(date)}
function statusClass(status:InventoryStatus){return status==="NEGATIVE"||status==="OUT"?styles.statusCritical:status==="BELOW_MIN"||status==="BELOW_IDEAL"?styles.statusWatch:status==="OK"?styles.statusOk:styles.statusUnknown}

export default function InventoryPage(){
 const [purchases,setPurchases]=useState<PurchasingFact|null>(null),[purchaseRefresh,setPurchaseRefresh]=useState(0);
 const [snapshot,setData]=useState<InventorySnapshot|null>(null),[error,setError]=useState("");
 const standard=useBarInventoryStandard(snapshot?.propertyId);
 const data=useMemo(()=>{
  if(!snapshot)return null;
  const thresholds=barInventoryThresholdMap(standard.state.published);
  const items=snapshot.items.map(item=>{const threshold=thresholds.get(item.uuid),confirmation=barConfirmedUnit(item,threshold);return{...item,displayUnit:confirmation?barUnitLabel(confirmation.unit):null,houseMinimum:threshold?.minimum??null,houseIdeal:threshold?.ideal??null,status:evaluateBarInventoryStatus(item.currentCountPresentation,threshold)};});
  const configured=items.filter(item=>item.houseMinimum!==null).length;
  return{...snapshot,items,summary:{...snapshot.summary,minConfigured:configured,idealConfigured:configured}};
 },[snapshot,standard.state.published]);
 const [filter,setFilter]=useState<Filter>("ALL"),[search,setSearch]=useState(""),[category,setCategory]=useState("ALL");
 useEffect(()=>{let active=true;const load=()=>fetch("/api/integrations/parrot/inventory",{cache:"no-store"}).then(async response=>{const payload=await response.json();if(!response.ok||payload?.ok!==true)throw new Error(payload?.error||"Parrot inventory unavailable.");if(active){setData(payload as InventorySnapshot);setError("")}}).catch(e=>{if(active)setError(e instanceof Error?e.message:"Parrot inventory unavailable.")});load();const timer=window.setInterval(load,60_000);return()=>{active=false;window.clearInterval(timer)}},[]);
 const categories=useMemo(()=>[...new Set((data?.items??[]).map(item=>item.category).filter((value):value is string=>Boolean(value)))].sort(),[data]);
 const visible=useMemo(()=>{const q=search.trim().toLowerCase();return(data?.items??[]).filter(item=>{
   if(category!=="ALL"&&item.category!==category)return false;
   if(q&&!`${item.name} ${item.category||""} ${item.supplier||""} ${item.sku||""}`.toLowerCase().includes(q))return false;
   if(filter==="NEGATIVE")return item.status==="NEGATIVE";
   if(filter==="COUNT_REQUIRED")return !item.lastCountDate;
   if(filter==="LOW")return["OUT","BELOW_MIN","BELOW_IDEAL"].includes(item.status);
   if(filter==="OK")return item.status==="OK"&&Boolean(item.lastCountDate);
   if(filter==="EXCEPTIONS")return item.status!=="OK"||!item.lastCountDate;
   return true;
  })},[data,filter,search,category]);
 const s=data?.summary;
 const baseline=data?.trust.status==="BASELINE_REQUIRED";
 return <div className={`page ${styles.page}`}>
  <div className="pagehead"><div><div className="eyebrow">Parrot physical inventory · House OS stock thresholds</div><h1>Inventory</h1></div><div className="right">{data?`PARROT ${data.freshness} · ${localStamp(data.asOf)}`:error?"PARROT UNAVAILABLE":"CONNECTING TO PARROT"}<br/>HOUSE OS MIN / PAR · {standard.sync.status}</div></div>
  <div className="grid">
   <section className={`card ${styles.trustCard} ${baseline?styles.trustCritical:data?.trust.status==="WATCH"?styles.trustWatch:styles.trustControlled}`}>
    <div><span>PHYSICAL INVENTORY TRUST</span><h2>{data?.trust.status.replaceAll("_"," ")||"CONNECTING"}</h2><p>{data?.trust.message||error||"Reading current inventory from Parrot."}</p></div>
    <div className={styles.trustMeta}><b>{data?.freshness||"—"}</b><span>60s managed refresh</span></div>
   </section>

   <section className={`card ${styles.metrics}`}>
    <div><span>Tracked supplies</span><b>{s?.supplies??"—"}</b><small>Apapacho storage center</small></div>
    <div><span>Negative stock</span><b>{s?.negativeStock??"—"}</b><small>must be reconciled by physical count</small></div>
    <div><span>Physical counts</span><b>{s?`${s.counted}/${s.supplies}`:"—"}</b><small>{s?.lastPhysicalCountAt?`last ${shortDate(s.lastPhysicalCountAt)}`:"no completed count date"}</small></div>
    <div><span>House OS minimums</span><b>{s?`${s.minConfigured}/${s.supplies}`:"—"}</b><small>saved intervention thresholds</small></div>
    <div><span>House OS PAR levels</span><b>{s?`${s.idealConfigured}/${s.supplies}`:"—"}</b><small>saved replenishment targets</small></div>
    <div><span>Positive on-hand value</span><b>{s?money.format(s.positiveInventoryValue):"—"}</b><small>positive Parrot counts only · recorded cost</small></div>
   </section>

   {data?.warning&&<section className={`card ${styles.warning}`}><b>STALE FALLBACK</b><p>{data.warning}</p></section>}
   {error&&!data&&<section className={`card ${styles.warning}`}><b>PARROT INVENTORY UNAVAILABLE</b><p>{error}</p></section>}

   <section className={`card ${styles.cogs}`}>
    <div className="cardhead"><h3>COGS readiness</h3><span>CONTROL GATE</span></div>
    <div className={styles.readinessGrid}>
     <div><span>Cost coverage</span><b>{s?`${s.priceConfigured}/${s.supplies}`:"—"}</b><small>Parrot recorded purchase price</small></div>
     <div><span>Physical baseline</span><b>{s?`${s.counted}/${s.supplies}`:"—"}</b><small>must reach 100% before actual COGS</small></div>
     <div><span>Negative balances</span><b>{s?.negativeStock??"—"}</b><small>must be reconciled</small></div>
     <div><span>Movement control</span><b>Next</b><small>purchases · transfers · waste / merma</small></div>
    </div>
    <p className={styles.truthRule}><strong>COGS remains intentionally disabled.</strong> Live cost prices are available, but actual COGS is not trustworthy until the physical baseline is completed and inventory movements are consistently recorded.</p>
   </section>

   <BarManualPurchase propertyId={data?.propertyId} onSaved={fact=>{if(fact.period===new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit'}).format(new Date()).slice(0,7))setPurchases(fact);setPurchaseRefresh(n=>n+1);}} render={(action,form)=><BarAlcoholDynamicCost items={data?.items??[]} thresholds={standard.sync.status==='SYNCED'?(standard.state.published?.thresholds??[]):[]} freshness={error&&data?'STALE':data?.freshness??'UNAVAILABLE'} truncated={data?.coverage?.truncated??true} asOf={data?.asOf} purchases={purchases} purchaseAction={action} purchaseForm={form}/>}/>
   <BarReplenishmentPanel liveDraft propertyId={data?.propertyId} sourceAsOf={data?.asOf} sourceFreshness={error?'STALE':data?.freshness} sourceTruncated={data?.coverage?.truncated??true} standardRevision={standard.sync.status==='SYNCED'?standard.sync.revision:undefined} items={data?.items??[]} thresholds={standard.sync.status==='SYNCED'?(standard.state.published?.thresholds??[]):[]} onPurchasesChange={setPurchases} purchaseRefresh={purchaseRefresh}/>
   <BarInventoryThresholdPanel key={snapshot?.propertyId??"loading"} items={data?.items??[]} standard={standard}/>

   <section className={`card ${styles.inventoryTableCard}`}>
    <div className={styles.tableHead}><div><h3>Live supply ledger</h3><p>{data?`${visible.length} of ${data.items.length} supplies shown · ${data.summary.categories} categories · ${data.summary.suppliers} suppliers`:"Connecting to Parrot"}</p></div><Link href="/operations/bar">← Bar dashboard</Link></div>
    <div className={styles.controls}>
     <div className={styles.filters}>{(Object.keys(filterLabels) as Filter[]).map(key=><button className={filter===key?styles.activeFilter:""} onClick={()=>setFilter(key)} key={key}>{filterLabels[key]}</button>)}</div>
     <select value={category} onChange={e=>setCategory(e.target.value)}><option value="ALL">All categories</option>{categories.map(value=><option value={value} key={value}>{value}</option>)}</select>
     <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search supply, category, supplier…"/>
    </div>
    <div className={styles.tableWrap}><table><thead><tr><th>Supply</th><th>House OS state</th><th>Parrot on hand</th><th>Recipe quantity</th><th>Recorded cost</th><th>Positive value</th><th>House OS min / PAR</th><th>Count / purchase</th><th>Supplier</th></tr></thead><tbody>{visible.map(item=><tr key={item.uuid}>
     <td><b>{item.name}</b><small>{item.category||"Uncategorized"}{item.sku?` · ${item.sku}`:""}</small><BarStockParBar item={item} threshold={standard.state.published?.thresholds.find(threshold=>threshold.supplyUuid===item.uuid)} standardAvailable={standard.sync.status==='SYNCED'} freshness={error?'STALE':data?.freshness??'UNAVAILABLE'}/></td>
     <td><span className={`${styles.status} ${statusClass(item.status)}`}>{statusLabels[item.status]}</span>{!item.lastCountDate&&<small className={styles.countFlag}>COUNT REQUIRED</small>}</td>
     <td><b>{qty.format(item.currentCountPresentation)}</b><small>{item.displayUnit||<>{item.presentationName||"presentations"}{item.presentationUnit?` · ${item.presentationUnit}`:""}</>}</small></td>
     <td><b>{qty.format(item.currentCountRecipe)}</b><small>{item.recipeUnit||"recipe units"}{item.presentationToRecipeMultiplier?` · ×${qty.format(item.presentationToRecipeMultiplier)}`:""}</small></td>
     <td><b>{item.price===null?"—":moneyExact.format(item.price)}</b><small>per Parrot presentation</small></td>
     <td><b>{item.currentCountPresentation>0?moneyExact.format(item.recordedValue):"—"}</b><small>{item.currentCountPresentation>0?"positive count × cost":"not valued while ≤ 0"}</small></td>
     <td><b>{item.houseMinimum===null?"—":qty.format(item.houseMinimum)} / {item.houseIdeal===null?"—":qty.format(item.houseIdeal)}</b><small>{item.houseMinimum===null?"not configured":"House OS saved thresholds"} · Parrot source {item.minCount===null?"—":qty.format(item.minCount)} / {item.idealCount===null?"—":qty.format(item.idealCount)}</small></td>
     <td><b>{shortDate(item.lastCountDate)}</b><small>purchase: {shortDate(item.lastPurchaseAt)}</small></td>
     <td><b>{item.supplier||"—"}</b><small>{item.supplyId||"Parrot supply"}</small></td>
    </tr>)}{data&&visible.length===0&&<tr><td colSpan={9} className={styles.empty}>No supplies match the current filters.</td></tr>}</tbody></table></div>
    <div className={styles.footer}><span>Current stock source · Parrot `/v1/supplies` · 60 second managed refresh</span><span>Low-stock policy source · saved House OS MIN/PAR</span></div>
   </section>
  </div>
 </div>;
}
