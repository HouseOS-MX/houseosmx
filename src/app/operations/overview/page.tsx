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
type Metric={label:string;value:string;meta:string};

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

 const manualExceptions=Object.entries(state.roomControls).filter(([,control])=>["AT_RISK","BLOCKED","BED_BUG_CONTAINMENT","INSPECTION_DUE"].includes(control.status));
 const recordedEventRisks=Object.entries(state.eventPreflight).filter(([,value])=>value!=="READY");
 const atRiskTurnovers=(workQueue?.turnover??[]).filter(item=>item.kind==="TURNOVER"&&(workState[item.id]?.status??"OPEN")!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,workState[item.id]?.status??"OPEN"))).length;
 const inspectionDue=(workQueue?.turnover??[]).filter(item=>(workState[item.id]?.status??"OPEN")==="SUBMITTED").length;
 const hasAttention=manualExceptions.length>0||recordedEventRisks.length>0||atRiskTurnovers>0||inspectionDue>0;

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
   <section className={styles.periodGrid}>
    <Card title="Today" meta={pms?`live · ${pms.date} · refresh 60s`:pmsFailed?"Cloudbeds unavailable":"connecting to Cloudbeds"} className={styles.periodCard}>
     <p className={styles.periodIntro}><strong>What is true now and what still has to happen today.</strong> Detailed room, housekeeping, guest and financial metrics remain inside their operating modules.</p>
     <MetricGrid items={todayMetrics}/>
    </Card>
    <Card title="Yesterday" meta={yesterday?`closed service date · ${yesterday.date}`:yesterdayFailed?"Cloudbeds unavailable":"connecting to Cloudbeds"} className={styles.periodCard}>
     <p className={styles.periodIntro}><strong>A closed comparison point, not a second live task list.</strong> This stays deliberately compact so the overview does not become a reporting dashboard.</p>
     <MetricGrid items={yesterdayMetrics}/>
    </Card>
   </section>

   <Card title="Needs attention" meta="exceptions only · detail lives in the operating module" className={styles.attention}>
    <div className="rows">
     {manualExceptions.map(([id,control])=><div className="row" key={id}><div><b>{id.replace("room-","Room ")}</b><p>{control.reason} · recorded by {control.actor}.</p></div><Status state={control.status}/></div>)}
     {workQueue&&(atRiskTurnovers>0||inspectionDue>0)&&<div className="row"><div><b>Housekeeping readiness</b><p>{atRiskTurnovers} turnover units at risk or overdue · {inspectionDue} awaiting verification. Open Housekeeping for unit-level detail.</p></div><Status state={atRiskTurnovers?"AT_RISK":"INSPECTION_DUE"}/></div>}
     {recordedEventRisks.map(([id,value])=><div className="row" key={id}><div><b>Event preflight · {id.replaceAll("_"," ")}</b><p>Recorded event readiness requires attention. Open Events for the checklist and owner.</p></div><Status state={value}/></div>)}
     {!hasAttention&&<p className={styles.empty}>No recorded exception currently requires management attention. House OS does not turn missing source data into a green status.</p>}
    </div>
   </Card>

   <div className={styles.sourceNote}><span>Sources · Cloudbeds PMS + House OS readiness</span><span><a href="/operations/rooms">Rooms</a> · <a href="/operations/housekeeping">Housekeeping</a> · <a href="/operations/guest-care">Guest care</a> · <a href="/operations/money">Money</a></span></div>
  </div>
 </div>;
}
