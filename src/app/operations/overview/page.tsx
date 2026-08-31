"use client";

import {useEffect,useState} from "react";
import {Card,PageHeader,Status} from "@/components/Primitives";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {NOT_AVAILABLE_YET} from "@/config/integrations/source-registry";
import {workRisk,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";
import styles from "./overview.module.css";

type LivePms={ok:true;date:string;asOf:string;counts:{arrivals:number;departures:number;pendingArrivalUnits:number;pendingDepartureUnits:number;inHouseReservations:number;inHouseGuests:number;occupiedUnits:number;availableUnits:number;bookedUnits:number;occupancyPct:number}};
type YesterdayPms={ok:true;date:string;asOf:string;counts:{occupiedUnits:number;occupancyPct:number;arrivals:number;departures:number;inHouse:number}};
type Forecast={current?:{temperature_2m:number;weather_code:number};daily?:{precipitation_probability_max:number[];temperature_2m_max:number[];temperature_2m_min:number[]}};
type Metric={label:string;value:string;meta:string};

const weatherLabel=(code?:number)=>code===undefined?"Weather unavailable":code===0?"Clear":code<=3?"Partly cloudy":code<=48?"Fog / low visibility":code<=57?"Drizzle":code<=67?"Rain":code<=77?"Wintry precipitation":code<=82?"Rain showers":code<=86?"Heavy showers":"Thunderstorms";

function MetricGrid({items}:{items:Metric[]}){
 return <div className={styles.metricGrid}>{items.map(item=><div className={styles.metric} key={item.label}><span className={styles.metricLabel}>{item.label}</span><b className={styles.metricValue}>{item.value}</b><small className={styles.metricMeta}>{item.meta}</small></div>)}</div>;
}

export default function OverviewPage(){
 const {state}=useHouseRuntime();
 const [pms,setPms]=useState<LivePms|null>(null);
 const [pmsFailed,setPmsFailed]=useState(false);
 const [yesterday,setYesterday]=useState<YesterdayPms|null>(null);
 const [yesterdayFailed,setYesterdayFailed]=useState(false);
 const [workQueue,setWorkQueue]=useState<CloudbedsWorkQueue|null>(null);
 const [weather,setWeather]=useState<Forecast|null>(null);
 const [weatherFailed,setWeatherFailed]=useState(false);
 const sharedDate=workQueue?.date||state.operatingDate;
 const {work:workState,sync:workSync}=useCloudbedsWorkState(sharedDate);

 useEffect(()=>{
  let active=true;
  const load=()=>{
   fetch("/api/integrations/cloudbeds/today",{cache:"no-store"}).then(async response=>{const body=await response.json() as LivePms|{ok:false};if(!response.ok||!body.ok)throw new Error("today");return body as LivePms}).then(data=>{if(active){setPms(data);setPmsFailed(false)}}).catch(()=>{if(active)setPmsFailed(true)});
   fetch("/api/integrations/cloudbeds/yesterday",{cache:"no-store"}).then(async response=>{const body=await response.json() as YesterdayPms|{ok:false};if(!response.ok||!body.ok)throw new Error("yesterday");return body as YesterdayPms}).then(data=>{if(active){setYesterday(data);setYesterdayFailed(false)}}).catch(()=>{if(active)setYesterdayFailed(true)});
   fetch("/api/integrations/cloudbeds/operations",{cache:"no-store"}).then(async response=>{const body=await response.json();if(!response.ok||!body.ok)throw new Error("work");return body as CloudbedsWorkQueue}).then(data=>{if(active)setWorkQueue(data)}).catch(()=>{});
  };
  load();
  const timer=window.setInterval(load,60000);
  return()=>{active=false;window.clearInterval(timer)};
 },[]);

 useEffect(()=>{
  const controller=new AbortController();
  fetch("https://api.open-meteo.com/v1/forecast?latitude=19.4326&longitude=-99.1332&current=temperature_2m,weather_code&daily=precipitation_probability_max,temperature_2m_max,temperature_2m_min&timezone=America%2FMexico_City&forecast_days=1",{signal:controller.signal}).then(response=>{if(!response.ok)throw new Error("weather");return response.json()}).then(data=>{setWeather(data);setWeatherFailed(false)}).catch(error=>{if(error?.name!=="AbortError")setWeatherFailed(true)});
  return()=>controller.abort();
 },[]);

 const activeExceptions=state.exceptions.filter(item=>item.status!=="RESOLVED"&&["HIGH","CRITICAL"].includes(item.severity));
 const recordedEventRisks=Object.entries(state.eventPreflight).filter(([,value])=>value!=="READY");
 const atRiskTurnovers=(workQueue?.turnover??[]).filter(item=>item.kind==="TURNOVER"&&(workState[item.id]?.status??"OPEN")!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,workState[item.id]?.status??"OPEN"))).length;
 const inspectionDue=(workQueue?.turnover??[]).filter(item=>(workState[item.id]?.status??"OPEN")==="SUBMITTED").length;
 const attentionSignals=activeExceptions.length+recordedEventRisks.length+atRiskTurnovers+inspectionDue;
 const hasAttention=attentionSignals>0;
 const todayLabel=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",weekday:"long",day:"2-digit",month:"long",year:"numeric"}).format(new Date()).toUpperCase();
 const rain=weather?.daily?.precipitation_probability_max?.[0];
 const high=weather?.daily?.temperature_2m_max?.[0];
 const low=weather?.daily?.temperature_2m_min?.[0];
 const weatherValue=weatherFailed?"Weather unavailable":weather?`${Math.round(weather.current?.temperature_2m??0)}°C · ${weatherLabel(weather.current?.weather_code)}`:"Loading weather";
 const weatherMeta=weather?`High ${Math.round(high??0)}° · Low ${Math.round(low??0)}° · Rain ${rain??0}%`:weatherFailed?"Manual weather check required":"Open-Meteo · CDMX";

 const todayMetrics:Metric[]=[
  {label:"Occupancy now",value:pms?`${pms.counts.occupancyPct}%`:pmsFailed?NOT_AVAILABLE_YET:"Connecting",meta:pms?`${pms.counts.bookedUnits} booked / ${pms.counts.availableUnits} available · Cloudbeds`:"Live Cloudbeds PMS"},
  {label:"Guests in house",value:pms?String(pms.counts.inHouseGuests):pmsFailed?NOT_AVAILABLE_YET:"Connecting",meta:pms?`${pms.counts.inHouseReservations} active reservations`:"Live Cloudbeds PMS"},
  {label:"Arrivals today",value:pms?String(pms.counts.arrivals):pmsFailed?NOT_AVAILABLE_YET:"Connecting",meta:pms?`${pms.counts.pendingArrivalUnits} arrival units still pending`:"Live Cloudbeds PMS"},
  {label:"Departures today",value:pms?String(pms.counts.departures):pmsFailed?NOT_AVAILABLE_YET:"Connecting",meta:pms?`${pms.counts.pendingDepartureUnits} departure units still in house`:"Live Cloudbeds PMS"},
 ];
 const yesterdayMetrics:Metric[]=[
  {label:"Occupancy",value:yesterday?`${yesterday.counts.occupancyPct}%`:yesterdayFailed?NOT_AVAILABLE_YET:"Connecting",meta:yesterday?`${yesterday.counts.occupiedUnits} occupied units · ${yesterday.date}`:"Cloudbeds daily dashboard"},
  {label:"In house",value:yesterday?String(yesterday.counts.inHouse):yesterdayFailed?NOT_AVAILABLE_YET:"Connecting",meta:yesterday?`Closed service date · ${yesterday.date}`:"Cloudbeds daily dashboard"},
  {label:"Arrivals",value:yesterday?String(yesterday.counts.arrivals):yesterdayFailed?NOT_AVAILABLE_YET:"Connecting",meta:yesterday?`Closed service date · ${yesterday.date}`:"Cloudbeds daily dashboard"},
  {label:"Departures",value:yesterday?String(yesterday.counts.departures):yesterdayFailed?NOT_AVAILABLE_YET:"Connecting",meta:yesterday?`Closed service date · ${yesterday.date}`:"Cloudbeds daily dashboard"},
 ];

 return <div className="page overview311">
  <PageHeader eyebrow="House command · essentials only" title="House overview" right={<>TODAY = LIVE OPERATING STATE<br/>YESTERDAY = CLOSED CONTEXT · {workSync.status}</>}/>
  <div className="grid">
   <section className={styles.commandBar}>
    <div className={styles.commandCell}><span className={styles.commandLabel}>Today · CDMX</span><b className={styles.commandValue}>{todayLabel}</b><small className={styles.commandMeta}>{pms?`Cloudbeds refreshed ${new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit"}).format(new Date(pms.asOf))}`:"Live source connecting"}</small></div>
    <div className={styles.commandCell}><span className={styles.commandLabel}>Weather</span><b className={styles.commandValue}>{weatherValue}</b><small className={styles.commandMeta}>{weatherMeta}</small></div>
    <div className={`${styles.commandCell} ${hasAttention?styles.commandAlert:styles.commandClear}`}><span className={styles.commandLabel}>House status</span><b className={styles.commandValue}>{hasAttention?"Attention required":"No critical exception recorded"}</b><small className={styles.commandMeta}>{hasAttention?`${attentionSignals} active high-priority signal${attentionSignals===1?"":"s"} across House OS`:"Detailed operating modules remain the source of truth"}</small></div>
   </section>

   <Card title="Today" meta={pms?`live · ${pms.date} · refresh 60s`:pmsFailed?"Cloudbeds unavailable":"connecting to Cloudbeds"} className={styles.today}>
    <p className={styles.periodIntro}><strong>What is true now.</strong> The overview stays at management level; room, housekeeping, guest and financial detail remains inside its own module.</p>
    <MetricGrid items={todayMetrics}/>
   </Card>

   <Card title="Needs attention" meta="exceptions only · detail stays in the operating module" className={styles.attention}>
    <div className={styles.attentionSummary}><div><span>Management signal</span><br/><b>{hasAttention?`${attentionSignals} item${attentionSignals===1?"":"s"} need attention`:"No high-priority exception is currently recorded"}</b></div><a className={styles.attentionLink} href="/operations">Open operations →</a></div>
    <div className="rows">
     {activeExceptions.slice(0,6).map(item=><div className="row" key={item.id}><div><b>{item.title}</b><p>{item.detail} · Owner: {item.owner} · Outcome: {item.outcome}</p></div><Status state={item.severity==="CRITICAL"?"BLOCKER":"AT_RISK"}/></div>)}
     {workQueue&&(atRiskTurnovers>0||inspectionDue>0)&&<div className="row"><div><b>Housekeeping readiness</b><p>{atRiskTurnovers} turnover units at risk or overdue · {inspectionDue} awaiting verification. Open Housekeeping for unit-level detail.</p></div><Status state={atRiskTurnovers?"AT_RISK":"INSPECTION_DUE"}/></div>}
     {recordedEventRisks.map(([id,value])=><div className="row" key={id}><div><b>Event preflight · {id.replaceAll("_"," ")}</b><p>Recorded event readiness requires attention. Open Events for the checklist and owner.</p></div><Status state={value}/></div>)}
     {!hasAttention&&<p className={styles.empty}>Nothing high-priority is currently recorded here. This is an exception view, not a replacement for the detailed operating modules.</p>}
    </div>
   </Card>

   <Card title="Yesterday" meta={yesterday?`closed service date · ${yesterday.date}`:yesterdayFailed?"Cloudbeds unavailable":"connecting to Cloudbeds"} className={styles.yesterday}>
    <p className={styles.periodIntro}><strong>Closed context for comparison.</strong> Yesterday is deliberately compact and does not become a second operating dashboard.</p>
    <MetricGrid items={yesterdayMetrics}/>
   </Card>

   <div className={styles.sourceNote}><span>Sources · Cloudbeds PMS + House OS readiness + Open-Meteo</span><span><a href="/operations/rooms">Rooms</a> · <a href="/operations/housekeeping">Housekeeping</a> · <a href="/operations/guest-care">Guest care</a> · <a href="/operations/events">Events</a> · <a href="/operations/money">Money</a></span></div>
  </div>
 </div>;
}
