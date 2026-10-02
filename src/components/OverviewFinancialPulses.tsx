"use client";

import {useEffect,useState,type CSSProperties} from "react";
import {combineWeeklyRevenueStates} from "@/domain/overview-financial-pulse";
import {BAR_DAILY_AVERAGE_TARGET_MXN,BAR_WEEKLY_TARGET_MXN} from "@/domain/bar-performance";
import type {OverviewFinancialPulse,OverviewRevenuePeriod,OverviewSeriesPoint,WeeklyRevenueComponent,WeeklyRevenuePerformance} from "@/domain/overview-financial-pulse";
import {overviewFreshnessLabel,type OverviewSourceAttempt,type OverviewSourceResult} from "@/domain/overview-source-result";
import {mergeManagementAlertProjections,projectFinancialManagementAlerts,type ManagementAlertProjection} from "@/domain/management-alerts";
import {OVERVIEW_FINANCIAL_REFRESH_MS,useOverviewSource} from "@/lib/use-overview-source";
import styles from "./OverviewFinancialPulses.module.css";

type AttentionReason={label:string;title:string;detail:string;tone:"CRITICAL"|"WATCH"|"CLEAR"|"INFO"};
export type OverviewFinancialPulseState={data:OverviewFinancialPulse|null;error:string;source:OverviewSourceResult<OverviewFinancialPulse>;bedSource?:OverviewSourceResult<OverviewFinancialPulse>;barSource?:OverviewSourceResult<OverviewFinancialPulse>};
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
  if(kind==="BAR")return <BarPeriodCell period={period}/>;
  const visual=Math.max(0,Math.min(100,period.pace.percent??0)),tone=period.pace.state==="ON_PACE"?styles.good:period.pace.state==="WATCH"?styles.watch:period.pace.state==="AT_RISK"?styles.risk:styles.neutral;
  const amount=period.amount===null?"—":money.format(period.amount);
  return <article className={styles.period} data-period={period.key}>
    <div className={styles.periodTop}><div><span>{period.label}</span><b>{amount}</b><small>{stateLabel(period.state)} · {period.coverage.label}</small></div><div className={`${styles.ring} ${tone}`} style={{"--pulse":`${visual}%`} as CSSProperties}><div><b>{period.pace.percent===null?"—":`${pacePercent(period.pace.percent)}%`}</b><span>{period.pace.percent===null?"PACE":period.pace.state.replaceAll("_"," ")}</span></div></div></div>
    <div className={styles.paceCopy}><b>{period.pace.state==="NOT_ESTABLISHED"?"Pace not established":stateLabel(period.pace.state)}</b><span>{period.pace.label}</span>{period.pace.expected!==null&&<span>{kind==="BED"?"Prior-year comparable":"Expected now"} {money.format(period.pace.expected)} · {period.pace.variance===null?"variance unavailable":signedMoney(period.pace.variance)}</span>}</div>
    <Sparkline points={period.series} label={`${kind==="BED"?"Bed":"Bar"} revenue observations for ${period.label}. Gaps are not connected.`}/>
    <p>{period.source}</p><p>{period.basis}</p>{period.comparison.value!==null&&<p>{period.comparison.label} · {money.format(period.comparison.value)}</p>}{period.comparison.fullMonthValue!==undefined&&<p>{period.comparison.fullMonthLabel} · {period.comparison.fullMonthValue===null?"unavailable":money.format(period.comparison.fullMonthValue)}</p>}
  </article>;
}

function BarPeriodCell({period}:{period:OverviewRevenuePeriod}){
  const today=period.key==="TODAY",pace=period.key==="WEEK"?period.barWeeklyPace:period.barMonthlyPace;
  const format=(value:number|null)=>value===null?"N/A":`MX$${new Intl.NumberFormat("en-US",{maximumFractionDigits:2}).format(value)}`;
  const tone=pace?.status==="ABOVE_TARGET"||pace?.status==="ON_TARGET"?styles.good:pace?.status==="BELOW_TARGET"?styles.risk:styles.neutral;
  return <article className={`${styles.period} ${styles.barPeriod}`} data-period={period.key} data-bar-period="true" data-bar-monthly-pace={period.key==="MONTH"?"true":undefined}>
    <div className={styles.periodTop}><div><span>{stateLabel(period.label.toUpperCase())}</span><b>{format(period.amount)}</b><small>Parrot · {stateLabel(period.state)}{period.state!=="LIVE"&&period.state!=="COMPLETE"?` · ${period.coverage.label}`:""}</small></div></div>
    <dl className={styles.barFacts}>
      {today?<div><dt>CURRENT SALES</dt><dd>{format(period.amount)}</dd></div>:<>
        <div><dt>COMPLETED DAYS</dt><dd>{pace?.completedDays??"N/A"}</dd></div>
        <div><dt>AVG / DAY</dt><dd>{format(pace?.averagePerDay??null)}</dd></div>
      </>}
      <div><dt>TARGET / DAY</dt><dd>{format(BAR_DAILY_AVERAGE_TARGET_MXN)}</dd></div>
      {period.key==="WEEK"&&<div><dt>TARGET THROUGH COMPLETED DAYS</dt><dd>{format(pace?pace.completedDays*pace.targetPerDay:null)}</dd></div>}
      {!today&&<div><dt>PACE</dt><dd>{pace?.percent===null||pace?.percent===undefined?"N/A":`${pace.percent.toFixed(1)}%`}</dd></div>}
      <div><dt>STATUS</dt><dd className={today?styles.neutral:tone}>{today?"LIVE DAY":pace?.status?stateLabel(pace.status):"N/A"}</dd></div>
    </dl>
    <div className={styles.barContext}>
      {today?<p>Current sales · unfinished day</p>:<>
        <p>{period.key==="MONTH"?"MTD":"WTD"} total{period.series.some(point=>point.state==="LIVE"&&point.value!==null)?" includes today":""} · pace uses completed days only</p>
        <p>PACE SOURCE {pace?.sourceState??"UNAVAILABLE"}{pace&&pace.missingCompletedDays>0?` · ${pace.completedDays} of ${pace.requiredCompletedDays} completed days confirmed · ${pace.missingCompletedDays} missing completed day${pace.missingCompletedDays===1?"":"s"} excluded`:pace?.completedDays===0?" · no accepted completed days yet":""}. Today excluded from pace.</p>
      </>}
      {period.amount===null&&<p>N/A · {period.key==="MONTH"?"month-to-date":period.key==="WEEK"?"week-to-date":"current-day"} source unavailable.</p>}
      {period.series.length>0&&<Sparkline points={period.series} label={`Bar daily revenue for ${period.label}. Gaps are not connected.`}/>}
      {period.key==="WEEK"&&<p>FULL WEEK TARGET · {format(BAR_WEEKLY_TARGET_MXN)}</p>}
      {period.comparison.value!==null&&<p>{period.comparison.label} · {format(period.comparison.value)}</p>}
      <p>{period.source}</p>
    </div>
  </article>;
}

function RevenuePanel({title,meta,kind,available,reason,periods,href}:{title:string;meta:string;kind:"BED"|"BAR";available:boolean;reason?:string;periods:OverviewRevenuePeriod[];href:string}){
  return <section className={`card ${styles.pulseCard}`} data-overview-pulse={kind.toLowerCase()}><div className="cardhead"><h3>{title}</h3><span>{meta}</span></div>{!available||!periods.length?<div className={styles.unavailable}><b>{available?"Source unavailable":"Restricted"}</b><span>{reason||"No canonical period data is available."}</span></div>:<div className={styles.periodGrid}>{periods.map(period=><PeriodCell key={period.key} period={period} kind={kind}/>)}</div>}<div className={styles.footer}><span>{kind==="BED"?"DFR roomRevenue only · no collections, DRR, total revenue or House Revenue":"Parrot finished-order facts · open and completed dates remain distinct"}</span>{available&&<a href={href}>Open canonical source →</a>}</div></section>;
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

function financialAttempt(kind:"bed"|"bar",value:OverviewFinancialPulse,at:string):OverviewSourceAttempt<OverviewFinancialPulse>{
 const section=value[kind];
 if(!section.available)return{outcome:"SUCCESS",at,value};
 if(!section.periods.some(p=>p.amount!==null))return{outcome:"FAILED",at,error:section.reason||"No confirmed value available."};
 if(section.periods.some(p=>p.state==="STALE"))return{outcome:"PARTIAL",at,value,confirmedAt:section.confirmedAt,error:"Last confirmed · provider refresh pending or incomplete"};
 if(section.periods.some(p=>["PARTIAL","INCOMPLETE","UNAVAILABLE"].includes(p.state)))return{outcome:"PARTIAL",at,value,error:"Latest refresh has incomplete financial coverage"};
 return{outcome:"SUCCESS",at,value};
}
const classifyBed=(v:OverviewFinancialPulse,at:string)=>financialAttempt("bed",v,at);
const classifyBar=(v:OverviewFinancialPulse,at:string)=>financialAttempt("bar",v,at);
export function useOverviewFinancialPulse():OverviewFinancialPulseState{
 const bed=useOverviewSource<OverviewFinancialPulse>({key:"overview-financial-bed",url:"/api/operations/overview-financial-pulse?section=bed",retainedUrl:"/api/operations/overview-financial-pulse?section=bed&view=retained",refreshMs:OVERVIEW_FINANCIAL_REFRESH_MS,classify:classifyBed});
 const bar=useOverviewSource<OverviewFinancialPulse>({key:"overview-financial-bar",url:"/api/operations/overview-financial-pulse?section=bar",retainedUrl:"/api/operations/overview-financial-pulse?section=bar&view=retained",refreshMs:OVERVIEW_FINANCIAL_REFRESH_MS,classify:classifyBar});
 const base=bed.value??bar.value;let data=base;
 if(base){
  const b=bed.value?.weeklyRevenuePerformance.bed??base.weeklyRevenuePerformance.bed,r=bar.value?.weeklyRevenuePerformance.bar??base.weeklyRevenuePerformance.bar;
  data={...base,bed:bed.value?.bed??{available:true,periods:[],reason:bed.error||"Refreshing · no confirmed value available"},bar:bar.value?.bar??{available:true,periods:[],reason:bar.error||"Refreshing · no confirmed value available"},discountReview:bar.value?.discountReview??null,weeklyRevenuePerformance:{...base.weeklyRevenuePerformance,...combineWeeklyRevenueStates(b.state,r.state,base.weeklyRevenuePerformance.week.completedDays),bed:b,bar:r,provisional:{...base.weeklyRevenuePerformance.provisional,bedRevenue:bed.value?.weeklyRevenuePerformance.provisional.bedRevenue??null,bedState:bed.value?.weeklyRevenuePerformance.provisional.bedState??"UNAVAILABLE",barRevenue:bar.value?.weeklyRevenuePerformance.provisional.barRevenue??null,barState:bar.value?.weeklyRevenuePerformance.provisional.barState??"UNAVAILABLE"}}};
 }
 const source=bed.state!=="CURRENT"?bed:bar;
 return{data,error:[bed.error,bar.error].filter(Boolean).join(" · "),source,bedSource:bed,barSource:bar};
}

function HeroPulse({kind,period,reason,freshness}:{freshness?:string;kind:"BED"|"BAR";period:OverviewRevenuePeriod|null;reason:string}){
  const pace=period?.pace??null,visual=Math.max(0,Math.min(100,pace?.percent??0)),tone=pace?.state==="ON_PACE"?styles.good:pace?.state==="WATCH"?styles.watch:pace?.state==="AT_RISK"?styles.risk:styles.neutral;
  const paceLabel=pace?.state&&pace.state!=="NOT_ESTABLISHED"?stateLabel(pace.state):"PACE NOT ESTABLISHED";
  const statusCopy=kind==="BED"&&pace?.percent!==null&&pace?.percent!==undefined?`${stateLabel(period!.state)} · MTD · ${pacePercent(pace.percent)}% OF LY PACE · ${paceLabel}`:period?`${stateLabel(period.state)} · ${paceLabel}`:reason;
  return <article className={styles.heroPulse} data-overview-hero-pulse={kind.toLowerCase()}>
    <div className={`${styles.heroRing} ${tone}`} style={{"--pulse":`${visual}%`} as CSSProperties}><div><b>{pace?.percent===null||pace?.percent===undefined?"—":`${pacePercent(pace.percent)}%`}</b><span>PACE</span></div></div>
    <div className={styles.heroCopy}><span>{kind==="BED"?"Bed Revenue Pulse":"Bar Revenue Pulse"}</span><b>{period?.amount===null||period?.amount===undefined?"—":money.format(period.amount)}</b><small>{freshness?`${freshness} · `:""}{statusCopy}</small></div>
  </article>;
}

export function OverviewHeroRevenuePulses({data,error,bedSource,barSource}:OverviewFinancialPulseState){
  const bed=data?.bed.periods.find(period=>period.key==="MONTH")??null,bar=data?.bar.periods.find(period=>period.key==="TODAY")??null;
  return <div className={styles.heroPulses} data-overview-hero-revenue-pulses="true">
    <HeroPulse kind="BED" freshness={bedSource?overviewFreshnessLabel(bedSource):undefined} period={bed} reason={data?.bed.reason||error||"Refreshing · no confirmed DFR value available."}/>
    <HeroPulse kind="BAR" freshness={barSource?overviewFreshnessLabel(barSource):undefined} period={bar} reason={data?.bar.reason||error||"Refreshing · no confirmed Parrot value available."}/>
  </div>;
}

function useManagementAlerts(){
  const [data,setData]=useState<ManagementAlertProjection|null>(null),[error,setError]=useState("");
  useEffect(()=>{let active=true,inFlight=false;const load=()=>{if(inFlight)return;inFlight=true;fetch("/api/operations/management-alerts?scope=secondary",{cache:"no-store"}).then(async response=>{const body=await response.json();if(!response.ok||body?.ok!==true)throw new Error(body?.error||"Management alert projection unavailable.");return body as ManagementAlertProjection}).then(body=>{if(active){setData(body);setError("")}}).catch(reason=>{if(active)setError(reason instanceof Error?reason.message:"Management alert projection unavailable.")}).finally(()=>{inFlight=false})};load();const timer=window.setInterval(load,60_000);return()=>{active=false;window.clearInterval(timer)}},[]);
  return{data,error};
}

function ManagementAttention({attention,financial}:{attention:AttentionReason[];financial:OverviewFinancialPulse|null}){
  const {data,error}=useManagementAlerts(),financialProjection=financial?projectFinancialManagementAlerts({asOf:financial.asOf,bed:financial.bed,bar:financial.bar,weekly:financial.weeklyRevenuePerformance,discountReview:financial.discountReview,visibility:{bed:financial.bed.available,bar:financial.bar.available}}):null;
  const projection=mergeManagementAlertProjections(financial?.asOf??data?.asOf??new Date().toISOString(),[financialProjection,data]),alerts=projection.alerts,conditions=projection.conditions,facts=alerts.filter(alert=>alert.source==="REQUIREMENT").map(alert=>alert.fact.toLowerCase());
  const existing=attention.filter(reason=>!facts.some(fact=>fact.includes(reason.title.toLowerCase())));
  return <section className={`card ${styles.attention}`} data-management-attention="true"><div className="cardhead"><h3>Management alerts &amp; attention</h3><span>derived projection · no second alert record</span></div>
    <div className={styles.attentionGrid}>
      {alerts.map(alert=><article className={`${styles.attentionItem} ${alert.severity==="CRITICAL"?styles.attentionCritical:alert.severity==="HIGH_PRIORITY"||alert.severity==="AT_RISK"||alert.severity==="WATCH"?styles.attentionAlert:styles.attentionInfo}`} data-management-alert={alert.id} key={alert.id}><div><span>{alert.severity.replaceAll("_"," ")} · {stateLabel(alert.source)}</span><b>{alert.fact}</b><small>{alert.freshness} · Owner: {alert.owner}</small></div><p><strong>Impact:</strong> {alert.impact}</p><p><strong>Action:</strong> {alert.action}</p><a href={alert.href}>Open canonical source →</a></article>)}
      {existing.map(reason=><article className={`${styles.attentionItem} ${reason.tone==="CRITICAL"?styles.attentionCritical:reason.tone==="WATCH"?styles.attentionAlert:styles.attentionInfo}`} key={`${reason.label}-${reason.title}`}><div><span>{reason.label}</span><b>{reason.title}</b></div><p>{reason.detail}</p><a href={attentionHref(reason)}>Open canonical source →</a></article>)}
    </div>
    {(conditions.length>0||error)&&<div className={styles.conditions} data-management-alert-conditions="true"><b>Source readiness · conditions, not management alerts</b>{conditions.map(condition=><span key={condition.id}><a href={condition.href}>{condition.label}</a> · {condition.freshness} · {condition.reason}</span>)}{error&&<span>Management alert projection unavailable · {error}</span>}</div>}
    {!alerts.length&&!existing.length&&!conditions.length&&!error&&<p className={styles.clear}>No management-review condition is currently established.</p>}
    <div className={styles.footer}><span>Projection only · acknowledgement is unavailable in v1 · canonical resolution removes the alert</span><a href="/operations/automation">Open Control Queue →</a></div>
  </section>;
}

export function OverviewFinancialPulses({attention,data,error,source,bedSource,barSource}:{attention:AttentionReason[]}&OverviewFinancialPulseState){
  const fallback={available:true,periods:[],reason:error||"Refreshing · no confirmed value available."};
  return <>
    <div className={styles.financialFreshness} data-financial-freshness={source.state}><b>{overviewFreshnessLabel(source)}</b><span>Passive financial refresh · 10 minutes</span></div>
    {data?.weeklyRevenuePerformance&&<WeeklyRevenuePerformanceCard value={data.weeklyRevenuePerformance}/>}
    <RevenuePanel title="Bed Revenue Pulse" meta={`Cloudbeds DFR · roomRevenue · ${overviewFreshnessLabel(bedSource??source)}`} kind="BED" {...(data?.bed??fallback)} href="/operations/cloudbeds/finance"/>
    <RevenuePanel title="Bar Pulse" meta={`Parrot · current reporting policy · ${overviewFreshnessLabel(barSource??source)}`} kind="BAR" {...(data?.bar??fallback)} href="/operations/bar"/>
    <ManagementAttention attention={attention} financial={data}/>
  </>;
}
