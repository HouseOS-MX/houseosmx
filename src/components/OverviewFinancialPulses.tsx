"use client";

import {useEffect,useState,type CSSProperties} from "react";
import type {DiscountReview,OverviewFinancialPulse,OverviewRevenuePeriod,OverviewSeriesPoint,WeeklyRevenueComponent,WeeklyRevenuePerformance} from "@/domain/overview-financial-pulse";
import styles from "./OverviewFinancialPulses.module.css";

type AttentionReason={label:string;title:string;detail:string;tone:"CRITICAL"|"WATCH"|"CLEAR"|"INFO"};
export type OverviewFinancialPulseState={data:OverviewFinancialPulse|null;error:string};
const money=new Intl.NumberFormat("en-US",{style:"currency",currency:"MXN",maximumFractionDigits:0});
const signedMoney=(value:number)=>`${value>=0?"+":"−"}${money.format(Math.abs(value))}`;
const pacePercent=(value:number)=>value<100&&value>=99.95?value.toFixed(3):value.toFixed(0);
const stateLabel=(value:string)=>value.replaceAll("_"," ");
const pointEligible=(point:OverviewSeriesPoint)=>point.value!==null&&["LIVE","COMPLETE"].includes(point.state);
const attentionHref=(reason:AttentionReason)=>reason.label.includes("maintenance")?"/tools/maintenance":reason.label==="Event readiness"?"/operations/events":reason.label==="Physical bed truth"||reason.label==="Housekeeping readiness"?"/operations/rooms":reason.label==="Live PMS"?"/operations/cloudbeds":"/operations/automation";

function Sparkline({points,label}:{points:OverviewSeriesPoint[];label:string}){
  const values=points.filter(pointEligible).map(point=>point.value as number);
  if(values.length<2)return <div className={styles.sparkUnavailable}>Trend unavailable · fewer than 2 retained observations</div>;
  const min=Math.min(...values),max=Math.max(...values),range=max-min||1,width=120,height=28;
  const segments:Array<Array<{x:number;y:number}>>=[];let current:Array<{x:number;y:number}>=[];
  points.forEach((point,index)=>{if(!pointEligible(point)){if(current.length)segments.push(current);current=[];return}current.push({x:points.length===1?0:index/(points.length-1)*width,y:height-((point.value as number)-min)/range*(height-4)-2})});if(current.length)segments.push(current);
  return <svg className={styles.spark} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>{segments.map((segment,index)=><polyline key={index} points={segment.map(point=>`${point.x},${point.y}`).join(" ")}/>)}</svg>;
}

function PeriodCell({period,kind}:{period:OverviewRevenuePeriod;kind:"BED"|"BAR"}){
  const visual=Math.max(0,Math.min(100,period.pace.percent??0)),tone=period.pace.state==="ON_PACE"?styles.good:period.pace.state==="WATCH"?styles.watch:period.pace.state==="AT_RISK"?styles.risk:styles.neutral;
  const amount=period.amount===null?"—":money.format(period.amount);
  return <article className={styles.period} data-period={period.key}>
    <div className={styles.periodTop}><div><span>{period.label}</span><b>{amount}</b><small>{stateLabel(period.state)} · {period.coverage.label}</small></div><div className={`${styles.ring} ${tone}`} style={{"--pulse":`${visual}%`} as CSSProperties}><div><b>{period.pace.percent===null?"—":`${pacePercent(period.pace.percent)}%`}</b><span>{period.pace.percent===null?"PACE":period.pace.state.replaceAll("_"," ")}</span></div></div></div>
    <div className={styles.paceCopy}><b>{period.pace.state==="NOT_ESTABLISHED"?"Pace not established":stateLabel(period.pace.state)}</b><span>{period.pace.label}</span>{period.pace.expected!==null&&<span>{kind==="BED"?"Prior-year comparable":"Expected now"} {money.format(period.pace.expected)} · {period.pace.variance===null?"variance unavailable":signedMoney(period.pace.variance)}</span>}</div>
    <Sparkline points={period.series} label={`${kind==="BED"?"Bed":"Bar"} revenue observations for ${period.label}. Gaps are not connected.`}/>
    <p>{period.source}</p><p>{period.basis}</p>{period.comparison.value!==null&&<p>{period.comparison.label} · {money.format(period.comparison.value)}</p>}{period.comparison.fullMonthValue!==undefined&&<p>{period.comparison.fullMonthLabel} · {period.comparison.fullMonthValue===null?"unavailable":money.format(period.comparison.fullMonthValue)}</p>}
  </article>;
}

function RevenuePanel({title,meta,kind,available,reason,periods,href}:{title:string;meta:string;kind:"BED"|"BAR";available:boolean;reason?:string;periods:OverviewRevenuePeriod[];href:string}){
  return <section className={`card ${styles.pulseCard}`} data-overview-pulse={kind.toLowerCase()}><div className="cardhead"><h3>{title}</h3><span>{meta}</span></div>{!available||!periods.length?<div className={styles.unavailable}><b>{available?"Source unavailable":"Restricted"}</b><span>{reason||"No canonical period data is available."}</span></div>:<div className={styles.periodGrid}>{periods.map(period=><PeriodCell key={period.key} period={period} kind={kind}/>)}</div>}<div className={styles.footer}><span>{kind==="BED"?"DFR roomRevenue only · no collections, DRR, total revenue or House Revenue":"Parrot finished-order facts · open and completed dates remain distinct"}</span>{available&&<a href={href}>Open canonical source →</a>}</div></section>;
}

function DiscountAttention({review}:{review:DiscountReview}){
  const alert=review.state==="ALERT"||review.state==="LAST_KNOWN_ALERT",stale=review.state.startsWith("LAST_KNOWN");
  return <article className={`${styles.attentionItem} ${alert?styles.attentionAlert:styles.attentionInfo}`} data-discount-review={review.state}><div><span>{review.state==="UNAVAILABLE"?"Discount review unavailable":alert?"Bar discounts above 10%":"Bar discount review"}</span><b>{review.ratePct===null?"Rate unavailable":`${review.ratePct.toFixed(2)}% of sales before discounts`}</b><small>{review.period} · {review.coverage} · Parrot {review.sourceState}{stale?" · last known":""}</small></div><p>{review.salesBeforeDiscounts===null?"Sales before discounts unavailable":`Sales before discounts ${money.format(review.salesBeforeDiscounts)} · discount amount ${money.format(review.discounts??0)}`}</p><p>{review.reason}</p><div className={styles.owners}><span>Responsible area · Jorge</span><span>Oversight · Deanna</span><span>Mario · visibility only</span></div><a href="/operations/bar">Open supporting Bar detail →</a></article>;
}

function WeeklyComponent({label,value,comparisonLabel}:{label:"BED"|"BAR";value:WeeklyRevenueComponent;comparisonLabel:string}){
  const tone=value.state==="ON_PACE"?styles.good:value.state==="WATCH"?styles.watch:value.state==="AT_RISK"?styles.risk:styles.neutral;
  return <article className={styles.weeklyComponent} data-weekly-revenue-component={label.toLowerCase()}>
    <div><span>{label}</span><b className={tone}>{value.percent===null?"NOT ESTABLISHED":`${pacePercent(value.percent)}% · ${stateLabel(value.state)}`}</b></div>
    <p>{value.currentRevenue===null?"Current completed period unavailable":`${money.format(value.currentRevenue)} current`} · {value.comparisonRevenue===null?`${comparisonLabel} unavailable`:`${money.format(value.comparisonRevenue)} ${comparisonLabel}`}</p>
    <small>{value.basis}</small><small>{value.reason}</small>
  </article>;
}

function WeeklyRevenuePerformanceCard({value}:{value:WeeklyRevenuePerformance}){
  const tone=value.state==="ON_PACE"?styles.good:value.state==="WATCH"?styles.watch:value.state==="AT_RISK"?styles.risk:styles.neutral;
  return <section className={`card ${styles.weeklyPerformance}`} data-weekly-revenue-performance={value.state}>
    <div className="cardhead"><h3>Weekly Revenue Performance</h3><span>revenue performance only · ISO Monday–Sunday</span></div>
    <div className={styles.weeklyHeader}><div><span>Overall</span><b className={tone}>{stateLabel(value.state)}</b><p>{value.reason}</p></div><div><span>Completed service days</span><b>{value.week.completedDays}</b><p>{value.week.monday} → {value.week.sunday}{value.week.completedThrough?` · status through ${value.week.completedThrough}`:" · today remains provisional"}</p></div></div>
    <div className={styles.weeklyGrid}><WeeklyComponent label="BED" value={value.bed} comparisonLabel="prior-year equivalent weekdays"/><WeeklyComponent label="BAR" value={value.bar} comparisonLabel="previous-week equivalent weekdays"/></div>
    <div className={styles.provisional}><b>Today live / provisional · excluded from status</b><span>Bed {value.provisional.bedRevenue===null?"unavailable":money.format(value.provisional.bedRevenue)} · {stateLabel(value.provisional.bedState)}</span><span>Bar {value.provisional.barRevenue===null?"unavailable":money.format(value.provisional.barRevenue)} · {stateLabel(value.provisional.barState)}</span></div>
  </section>;
}

export function useOverviewFinancialPulse():OverviewFinancialPulseState{
  const [data,setData]=useState<OverviewFinancialPulse|null>(null),[error,setError]=useState("");
  useEffect(()=>{let active=true;const load=()=>fetch("/api/operations/overview-financial-pulse",{cache:"no-store"}).then(async response=>{const body=await response.json();if(!response.ok||body?.ok!==true)throw new Error(body?.error||"Overview financial pulse unavailable.");return body as OverviewFinancialPulse}).then(body=>{if(active){setData(body);setError("")}}).catch(reason=>{if(active)setError(reason instanceof Error?reason.message:"Overview financial pulse unavailable.")});load();const timer=window.setInterval(load,60_000);return()=>{active=false;window.clearInterval(timer)}},[]);
  return{data,error};
}

function HeroPulse({kind,period,reason}:{kind:"BED"|"BAR";period:OverviewRevenuePeriod|null;reason:string}){
  const pace=period?.pace??null,visual=Math.max(0,Math.min(100,pace?.percent??0)),tone=pace?.state==="ON_PACE"?styles.good:pace?.state==="WATCH"?styles.watch:pace?.state==="AT_RISK"?styles.risk:styles.neutral;
  const paceLabel=pace?.state&&pace.state!=="NOT_ESTABLISHED"?stateLabel(pace.state):"PACE NOT ESTABLISHED";
  const statusCopy=kind==="BED"&&pace?.percent!==null&&pace?.percent!==undefined?`MTD · ${pacePercent(pace.percent)}% OF LY PACE · ${paceLabel}`:period?`${stateLabel(period.state)} · ${paceLabel}`:reason;
  return <article className={styles.heroPulse} data-overview-hero-pulse={kind.toLowerCase()}>
    <div className={`${styles.heroRing} ${tone}`} style={{"--pulse":`${visual}%`} as CSSProperties}><div><b>{pace?.percent===null||pace?.percent===undefined?"—":`${pacePercent(pace.percent)}%`}</b><span>PACE</span></div></div>
    <div className={styles.heroCopy}><span>{kind==="BED"?"Bed Revenue Pulse":"Bar Revenue Pulse"}</span><b>{period?.amount===null||period?.amount===undefined?"—":money.format(period.amount)}</b><small>{statusCopy}</small></div>
  </article>;
}

export function OverviewHeroRevenuePulses({data,error}:OverviewFinancialPulseState){
  const bed=data?.bed.periods.find(period=>period.key==="MONTH")??null,bar=data?.bar.periods.find(period=>period.key==="TODAY")??null;
  return <div className={styles.heroPulses} data-overview-hero-revenue-pulses="true">
    <HeroPulse kind="BED" period={bed} reason={data?.bed.reason||error||"Connecting to canonical Cloudbeds DFR."}/>
    <HeroPulse kind="BAR" period={bar} reason={data?.bar.reason||error||"Connecting to canonical Parrot reporting."}/>
  </div>;
}

export function OverviewFinancialPulses({attention,data,error}:{attention:AttentionReason[]}&OverviewFinancialPulseState){
  const fallback={available:true,periods:[],reason:error||"Connecting to canonical sources."};
  return <>
    {data?.weeklyRevenuePerformance&&<WeeklyRevenuePerformanceCard value={data.weeklyRevenuePerformance}/>}
    <RevenuePanel title="Bed Revenue Pulse" meta="Cloudbeds DFR · roomRevenue" kind="BED" {...(data?.bed??fallback)} href="/operations/cloudbeds/finance"/>
    <RevenuePanel title="Bar Pulse" meta="Parrot · current reporting policy" kind="BAR" {...(data?.bar??fallback)} href="/operations/bar"/>
    <section className={`card ${styles.attention}`} data-management-attention="true"><div className="cardhead"><h3>Management attention</h3><span>existing operational truth + review signals</span></div><div className={styles.attentionGrid}>{attention.map(reason=><article className={`${styles.attentionItem} ${reason.tone==="CRITICAL"?styles.attentionCritical:reason.tone==="WATCH"?styles.attentionAlert:styles.attentionInfo}`} key={`${reason.label}-${reason.title}`}><div><span>{reason.label}</span><b>{reason.title}</b></div><p>{reason.detail}</p><a href={attentionHref(reason)}>Open canonical source →</a></article>)}{data?.discountReview&&<DiscountAttention review={data.discountReview}/>}</div>{!attention.length&&!data?.discountReview&&<p className={styles.clear}>No management-review condition is currently established.</p>}<div className={styles.footer}><span>Projection only · canonical owners, blocks and source truth remain unchanged</span><a href="/operations/automation">Open Control Queue →</a></div></section>
  </>;
}
