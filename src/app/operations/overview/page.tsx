"use client";

import {useEffect,useMemo,useState} from "react";
import {Card,PageHeader,Status} from "@/components/Primitives";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {apapacho} from "@/config/properties/apapacho";
import {mapCloudbedsUnit} from "@/config/integrations/cloudbeds-apapacho";
import {NOT_AVAILABLE_YET} from "@/config/integrations/source-registry";
import {workRisk,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";
import styles from "./overview.module.css";

type HousekeepingUnit={roomID:string;roomName:string;roomOccupied:boolean;roomCondition:string;roomBlocked:boolean};
type LivePms={ok:true;date:string;asOf:string;counts:{arrivals:number;departures:number;pendingArrivalUnits:number;pendingDepartureUnits:number;inHouseReservations:number;inHouseGuests:number;occupiedUnits:number;availableUnits:number;bookedUnits:number;configuredBedCapacity:number;occupancyPct:number;housekeepingAvailable:boolean};housekeeping:HousekeepingUnit[]};
type YesterdayPms={ok:true;date:string;asOf:string;counts:{occupiedUnits:number;occupancyPct:number;arrivals:number;departures:number;inHouse:number}};
type FinancialPulse={ok:true;date:string;accounting:{status:string;message:string};revenueReporting:{status:string;today:{adr:number|null;revpar:number|null};forecastToday:{roomRevenue:number|null}};financial:null|{currency:string;collected:number;refunds:number;netCollected:number}};
type ManagementDay={date:string;status:string;occupancyPct:number|null;adr:number|null;revpar:number|null;roomRevenue:number|null;totalRevenue:number|null;collected:number|null;refunds:number|null};
type ManagementView={ok:true;currency:string;yesterday:ManagementDay};
type Forecast={current?:{temperature_2m:number;weather_code:number};daily?:{precipitation_probability_max:number[];temperature_2m_max:number[];temperature_2m_min:number[]}};
type Metric={label:string;value:string;meta:string};
type BriefItem={label:string;title:string;body:string};
type RoomMapStatus="READY"|"OCCUPIED"|"DIRTY"|"CLEANING"|"INSPECTION_DUE"|"AT_RISK"|"BLOCKED"|"UNKNOWN";

const weatherLabel=(code?:number)=>code===undefined?"Weather unavailable":code===0?"Clear":code<=3?"Partly cloudy":code<=48?"Fog / low visibility":code<=57?"Drizzle":code<=67?"Rain":code<=77?"Wintry precipitation":code<=82?"Rain showers":code<=86?"Heavy showers":"Thunderstorms";
const statusText=(value:string)=>value.replaceAll("_"," ");
const manualRoomStatus=(status?:string):RoomMapStatus|null=>status==="READY"?"READY":status==="OCCUPIED"?"OCCUPIED":status==="CLEANING"?"CLEANING":status==="INSPECTION_DUE"?"INSPECTION_DUE":status==="AT_RISK"?"AT_RISK":["BLOCKED","BED_BUG_CONTAINMENT","SPECIAL_HOLD"].includes(status??"")?"BLOCKED":null;
const roomClass=(status:RoomMapStatus)=>status==="READY"?styles.roomReady:status==="OCCUPIED"?styles.roomOccupied:status==="DIRTY"?styles.roomDirty:status==="CLEANING"?styles.roomCleaning:status==="INSPECTION_DUE"?styles.roomInspection:status==="AT_RISK"?styles.roomRisk:status==="BLOCKED"?styles.roomBlocked:styles.roomUnknown;
const formatMoney=(value:number|null|undefined,currency="MXN")=>value===null||value===undefined?NOT_AVAILABLE_YET:new Intl.NumberFormat("en-US",{style:"currency",currency,maximumFractionDigits:0}).format(value);

function MetricGrid({items}:{items:Metric[]}){
 return <div className={`${styles.metricGrid} ${items.length===6?styles.metricGridSix:""}`}>{items.map(item=><div className={styles.metric} key={item.label}><span className={styles.metricLabel}>{item.label}</span><b className={styles.metricValue}>{item.value}</b><small className={styles.metricMeta}>{item.meta}</small></div>)}</div>;
}

export default function OverviewPage(){
 const {state}=useHouseRuntime();
 const {state:tools}=useToolsRuntime();
 const [pms,setPms]=useState<LivePms|null>(null);
 const [pmsFailed,setPmsFailed]=useState(false);
 const [yesterday,setYesterday]=useState<YesterdayPms|null>(null);
 const [yesterdayFailed,setYesterdayFailed]=useState(false);
 const [finance,setFinance]=useState<FinancialPulse|null>(null);
 const [financeFailed,setFinanceFailed]=useState(false);
 const [management,setManagement]=useState<ManagementView|null>(null);
 const [managementFailed,setManagementFailed]=useState(false);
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
   fetch("/api/integrations/cloudbeds/finance",{cache:"no-store"}).then(async response=>{const body=await response.json() as FinancialPulse|{ok:false};if(!response.ok||!body.ok)throw new Error("finance");return body as FinancialPulse}).then(data=>{if(active){setFinance(data);setFinanceFailed(false)}}).catch(()=>{if(active){setFinance(null);setFinanceFailed(true)}});
   fetch("/api/integrations/cloudbeds/management",{cache:"no-store"}).then(async response=>{const body=await response.json() as ManagementView|{ok:false};if(!response.ok||!body.ok)throw new Error("management");return body as ManagementView}).then(data=>{if(active){setManagement(data);setManagementFailed(false)}}).catch(()=>{if(active){setManagement(null);setManagementFailed(true)}});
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

 const operatingDate=pms?.date||sharedDate;
 const activeExceptions=state.exceptions.filter(item=>item.status!=="RESOLVED"&&["HIGH","CRITICAL"].includes(item.severity));
 const criticalExceptions=activeExceptions.filter(item=>item.severity==="CRITICAL");
 const activeMaintenance=tools.maintenanceTickets.filter(item=>!["VERIFIED","CLOSED"].includes(item.status)&&["CRITICAL","URGENT"].includes(item.severity));
 const criticalMaintenance=activeMaintenance.filter(item=>item.severity==="CRITICAL");
 const recordedEventRisks=Object.entries(state.eventPreflight).filter(([,value])=>value!=="READY");
 const eventBlockers=recordedEventRisks.filter(([,value])=>value==="BLOCKER").length;
 const eventAtRisk=recordedEventRisks.filter(([,value])=>value==="AT_RISK").length;
 const recordedPreflight=Object.keys(state.eventPreflight).length;
 const requiredPreflightChecks=15;
 const eventReadiness=recordedPreflight===0?"NOT RECORDED":eventBlockers?"BLOCKER":eventAtRisk?"AT RISK":recordedPreflight<requiredPreflightChecks?"PARTIAL":"READY";
 const atRiskTurnovers=(workQueue?.turnover??[]).filter(item=>item.kind==="TURNOVER"&&(workState[item.id]?.status??"OPEN")!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,workState[item.id]?.status??"OPEN"))).length;
 const inspectionDue=(workQueue?.turnover??[]).filter(item=>(workState[item.id]?.status??"OPEN")==="SUBMITTED").length;
 const attentionSignals=activeExceptions.length+activeMaintenance.length+recordedEventRisks.length+atRiskTurnovers+inspectionDue;
 const hasAttention=attentionSignals>0;
 const hasCritical=criticalExceptions.length>0||criticalMaintenance.length>0||eventBlockers>0;

 const todayEvents=useMemo(()=>tools.calendarEvents.filter(event=>event.date===operatingDate&&["EVENT","ACTIVITY"].includes(event.type)&&event.status==="PUBLISHED").sort((a,b)=>a.start.localeCompare(b.start)),[tools.calendarEvents,operatingDate]);
 const activeEvent=todayEvents[0];
 const activeEventPlan=activeEvent?tools.eventPlans.find(plan=>plan.eventId===activeEvent.id&&plan.status==="PUBLISHED"):undefined;
 const houseLabel=hasCritical?"Critical attention":hasAttention?"Attention required":pmsFailed?"Live state incomplete":"House stable";
 const houseCopy=hasCritical?"A critical operating condition is recorded and requires ownership now.":hasAttention?`${attentionSignals} high-priority operating signal${attentionSignals===1?"":"s"} require management visibility.`:pmsFailed?"Cloudbeds is unavailable, so the house cannot be presented as fully clear.":"No high-priority exception is currently recorded across the connected overview sources.";

 const roomMap=useMemo(()=>apapacho.rooms.map(room=>{
  const manual=manualRoomStatus(state.roomControls[room.id]?.status);
  const units=(pms?.housekeeping??[]).filter(unit=>mapCloudbedsUnit(unit.roomID,unit.roomName).houseRoomId===room.id);
  const turnover=(workQueue?.turnover??[]).filter(item=>item.kind==="TURNOVER"&&item.houseRoomId===room.id);
  let status:RoomMapStatus=manual??"UNKNOWN";
  if(!manual&&pms?.counts.housekeepingAvailable){
   if(units.some(unit=>unit.roomBlocked))status="BLOCKED";
   else if(turnover.some(item=>{const workStatus=workState[item.id]?.status??"OPEN";return workStatus==="REJECTED"||["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,workStatus))}))status="AT_RISK";
   else if(turnover.some(item=>(workState[item.id]?.status??"OPEN")==="SUBMITTED"))status="INSPECTION_DUE";
   else if(turnover.some(item=>(workState[item.id]?.status??"OPEN")==="IN_PROGRESS"))status="CLEANING";
   else if(units.some(unit=>!unit.roomOccupied&&unit.roomCondition==="dirty"))status="DIRTY";
   else if(units.some(unit=>unit.roomOccupied))status="OCCUPIED";
   else if(units.length)status="READY";
  }
  return{room,status};
 }),[pms,workQueue,workState,state.roomControls]);
 const floorNumbers=useMemo(()=>Array.from(new Set(apapacho.rooms.map(room=>room.floor))).sort((a,b)=>a-b),[]);
 const mapKnown=roomMap.filter(item=>item.status!=="UNKNOWN").length;

 const todayLabel=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",weekday:"long",day:"2-digit",month:"long",year:"numeric"}).format(new Date()).toUpperCase();
 const rain=weather?.daily?.precipitation_probability_max?.[0];
 const high=weather?.daily?.temperature_2m_max?.[0];
 const low=weather?.daily?.temperature_2m_min?.[0];
 const weatherValue=weatherFailed?"Weather unavailable":weather?`${Math.round(weather.current?.temperature_2m??0)}°C · ${weatherLabel(weather.current?.weather_code)}`:"Loading weather";
 const weatherMeta=weather?`High ${Math.round(high??0)}° · Low ${Math.round(low??0)}° · Rain ${rain??0}%`:weatherFailed?"Manual weather check required":"Open-Meteo · CDMX";
 const bedOccupancyPct=pms&&pms.counts.configuredBedCapacity?Math.min(100,Math.round((pms.counts.inHouseGuests/pms.counts.configuredBedCapacity)*1000)/10):null;
 const currency=management?.currency||finance?.financial?.currency||"MXN";
 const closed=management?.yesterday;

 const todayMetrics:Metric[]=[
  {label:"Bed occupancy now",value:bedOccupancyPct!==null?`${bedOccupancyPct}%`:pmsFailed?NOT_AVAILABLE_YET:"Connecting",meta:pms?`${pms.counts.inHouseGuests} checked-in guests / ${pms.counts.configuredBedCapacity} configured beds`:"Live Cloudbeds PMS + House OS capacity"},
  {label:"Guests in house",value:pms?String(pms.counts.inHouseGuests):pmsFailed?NOT_AVAILABLE_YET:"Connecting",meta:pms?`${pms.counts.inHouseReservations} active reservations`:"Live Cloudbeds PMS"},
  {label:"Arrivals today",value:pms?String(pms.counts.arrivals):pmsFailed?NOT_AVAILABLE_YET:"Connecting",meta:pms?`${pms.counts.pendingArrivalUnits} arrival units still pending`:"Live Cloudbeds PMS"},
  {label:"Departures today",value:pms?String(pms.counts.departures):pmsFailed?NOT_AVAILABLE_YET:"Connecting",meta:pms?`${pms.counts.pendingDepartureUnits} departure units still in house`:"Live Cloudbeds PMS"},
 ];
 const todayFinancialMetrics:Metric[]=[
  {label:"ADR",value:finance?formatMoney(finance.revenueReporting.today.adr,currency):financeFailed?NOT_AVAILABLE_YET:"Connecting",meta:"Cloudbeds Daily Financial · room revenue / rooms sold"},
  {label:"RevPAR",value:finance?formatMoney(finance.revenueReporting.today.revpar,currency):financeFailed?NOT_AVAILABLE_YET:"Connecting",meta:"Cloudbeds Daily Financial · room revenue / available rooms"},
  {label:"Money collected",value:finance?.financial?formatMoney(finance.financial.collected,currency):financeFailed?NOT_AVAILABLE_YET:"Connecting",meta:finance?.financial?`${formatMoney(finance.financial.netCollected,currency)} net after ${formatMoney(finance.financial.refunds,currency)} refunds`:finance?.accounting.message||"Cloudbeds Accounting cash movements"},
  {label:"Expected revenue",value:finance?formatMoney(finance.revenueReporting.forecastToday.roomRevenue,currency):financeFailed?NOT_AVAILABLE_YET:"Connecting",meta:"Forecast room revenue · Cloudbeds 14-day forecast"},
 ];
 const yesterdayMetrics:Metric[]=[
  {label:"Occupancy",value:closed?.occupancyPct!==null&&closed?.occupancyPct!==undefined?`${closed.occupancyPct}%`:yesterday?`${yesterday.counts.occupancyPct}%`:managementFailed||yesterdayFailed?NOT_AVAILABLE_YET:"Connecting",meta:closed?`Closed Daily Financial · ${closed.date}`:yesterday?`Cloudbeds dashboard · ${yesterday.date}`:"Closed-day Cloudbeds reporting"},
  {label:"ADR",value:closed?formatMoney(closed.adr,currency):managementFailed?NOT_AVAILABLE_YET:"Connecting",meta:"Cloudbeds Daily Financial · closed service date"},
  {label:"RevPAR",value:closed?formatMoney(closed.revpar,currency):managementFailed?NOT_AVAILABLE_YET:"Connecting",meta:"Cloudbeds Daily Financial · closed service date"},
  {label:"Money collected",value:closed?formatMoney(closed.collected,currency):managementFailed?NOT_AVAILABLE_YET:"Connecting",meta:closed?.refunds?`${formatMoney(closed.refunds,currency)} refunds recorded`:"Cloudbeds Accounting · transaction-time collections"},
  {label:"Revenue",value:closed?formatMoney(closed.totalRevenue,currency):managementFailed?NOT_AVAILABLE_YET:"Connecting",meta:"Cloudbeds Daily Financial · total revenue"},
  {label:"Bar sales",value:NOT_AVAILABLE_YET,meta:"Parrot POS sales feed not connected yet"},
 ];

 const briefing:BriefItem[]=[];
 if(activeExceptions[0]) briefing.push({label:"Protect now",title:activeExceptions[0].title,body:`${activeExceptions[0].detail} Owner: ${activeExceptions[0].owner}. Required outcome: ${activeExceptions[0].outcome}`});
 if(pms?.counts.pendingArrivalUnits) briefing.push({label:"Arrival window",title:`${pms.counts.pendingArrivalUnits} arrival unit${pms.counts.pendingArrivalUnits===1?"":"s"} still pending`,body:`${pms.counts.arrivals} arrivals are recorded for today. Keep reception and room readiness aligned until the remaining arrivals are released.`});
 if(atRiskTurnovers||inspectionDue) briefing.push({label:"Verify",title:"Housekeeping readiness",body:`${atRiskTurnovers} turnover unit${atRiskTurnovers===1?"":"s"} at risk or overdue; ${inspectionDue} await verification.`});
 if(activeEvent) briefing.push({label:"Today’s event",title:activeEvent.title,body:`${activeEvent.start}–${activeEvent.end} · ${activeEvent.location}. Current recorded event readiness: ${eventReadiness}.`});
 if(rain!==undefined&&rain>=30) briefing.push({label:"Weather posture",title:rain>=60?"Rain plan active":"Weather watch",body:rain>=60?"Protect rooftop programming, entrance slip control, umbrellas and indoor common-area capacity.":"Keep rooftop contingency and wet-floor controls ready."});

 return <div className="page overview311">
  <PageHeader eyebrow="House command · live context + exceptions + closed comparison" title="House overview" right={<>TODAY = OPERATE · YESTERDAY = LEARN<br/>Cloudbeds + House OS + House Calendar · {workSync.status}</>}/>
  <div className="grid">
   <Card title="House state" meta="now · management condition" className={styles.houseState}>
    <div className={styles.houseStatus}><div><h2>{houseLabel}</h2><p>{houseCopy}</p></div><span className={`${styles.signal} ${hasAttention?styles.signalAlert:""}`}>{hasCritical?"CRITICAL":hasAttention?"WATCH":"CLEAR"}</span></div>
    <div className={styles.stateGrid}>
     <div className={styles.stateCell}><span>Bed occupancy</span><b>{bedOccupancyPct!==null?`${bedOccupancyPct}%`:pmsFailed?"—":"…"}</b><small>{pms?`${pms.counts.inHouseGuests}/${pms.counts.configuredBedCapacity} guests / beds`:"Cloudbeds live state"}</small></div>
     <div className={styles.stateCell}><span>Guests</span><b>{pms?String(pms.counts.inHouseGuests):pmsFailed?"—":"…"}</b><small>{pms?`${pms.counts.inHouseReservations} active reservations`:"Cloudbeds live state"}</small></div>
     <div className={styles.stateCell}><span>Attention</span><b>{attentionSignals}</b><small>{attentionSignals?"high-priority signals":"none recorded"}</small></div>
    </div>
   </Card>

   <Card title="Today · context" meta="CDMX" className={styles.context}>
    <div className={styles.contextGrid}>
     <div className={styles.contextCell}><span>Date</span><b>{todayLabel}</b><small>Operating date · {operatingDate}</small></div>
     <div className={styles.contextCell}><span>Weather</span><b>{weatherValue}</b><small>{weatherMeta}</small></div>
     <div className={styles.contextCell}><span>Data freshness</span><b>{pms?new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit"}).format(new Date(pms.asOf)):pmsFailed?"PMS unavailable":"Connecting"}</b><small>Cloudbeds refreshes every 60 seconds</small></div>
    </div>
   </Card>

   <section className={`card ${styles.eventCard}`}>
    <div className={styles.eventDay}>TODAY · HOUSE CALENDAR{activeEvent&&todayEvents.length>1?` · +${todayEvents.length-1} MORE`:""}</div>
    <h2>{activeEvent?activeEvent.title:"No published event today"}</h2>
    <p>{activeEvent?(activeEventPlan?.guestPromise||activeEvent.promise||activeEventPlan?.intention||"Published house event. Open Event Command for operating detail."):"This orange House Calendar position remains visible every day. Publish an Event or Activity and its operating context will appear here."}</p>
    <div className={styles.eventMeta}>
     <div><span>Time</span><b>{activeEvent?`${activeEvent.start}–${activeEvent.end}`:"—"}</b></div>
     <div><span>Location</span><b>{activeEvent?activeEvent.location:"—"}</b></div>
     <div><span>Owner</span><b>{activeEvent?activeEvent.owner:"—"}</b></div>
     <div><span>Readiness</span><b>{activeEvent?eventReadiness:"—"}</b></div>
    </div>
    <a className={styles.eventLink} href={activeEvent?"/operations/events":"/tools/calendar"}>{activeEvent?"Open Event Command →":"Open House Calendar →"}</a>
   </section>

   <Card title="Today" meta={pms?`live · ${pms.date} · refresh 60s`:pmsFailed?"Cloudbeds unavailable":"connecting to Cloudbeds"} className={styles.today}>
    <p className={styles.periodIntro}><strong>Live operating + financial pulse.</strong> The Overview keeps only the numbers needed to orient the house; detailed operating and financial analysis stays in the source modules.</p>
    <MetricGrid items={todayMetrics}/>
    <div className={styles.financialHeading}><span>Today · money</span><a href="/operations/money">Open Money →</a></div>
    <MetricGrid items={todayFinancialMetrics}/>
   </Card>

   <Card title="Yesterday" meta={closed?`closed service date · ${closed.date}`:yesterday?`closed service date · ${yesterday.date}`:managementFailed&&yesterdayFailed?"Cloudbeds closed-day reporting unavailable":"connecting to Cloudbeds"} className={styles.yesterday}>
    <p className={styles.periodIntro}><strong>Closed-day performance.</strong> Yesterday sits directly under Today so management can compare the live house with the most recently completed operating day.</p>
    <MetricGrid items={yesterdayMetrics}/>
   </Card>

   <Card title="Needs attention" meta="exceptions only · detail stays in the operating module" className={styles.attention}>
    <div className={styles.attentionSummary}><div><span>Management signal</span><br/><b>{hasAttention?`${attentionSignals} item${attentionSignals===1?"":"s"} need attention`:"No high-priority exception is currently recorded"}</b></div><a className={styles.attentionLink} href="/operations">Open operations →</a></div>
    <div className="rows">
     {activeExceptions.slice(0,5).map(item=><div className="row" key={item.id}><div><b>{item.title}</b><p>{item.detail} · Owner: {item.owner} · Outcome: {item.outcome}</p></div><Status state={item.severity==="CRITICAL"?"BLOCKER":"AT_RISK"}/></div>)}
     {activeMaintenance.slice(0,3).map(item=><div className="row" key={item.id}><div><b>Maintenance · {item.title}</b><p>{item.detail} · Owner: {item.owner} · Due: {item.due}</p></div><Status state={item.severity==="CRITICAL"?"BLOCKER":"AT_RISK"}/></div>)}
     {workQueue&&(atRiskTurnovers>0||inspectionDue>0)&&<div className="row"><div><b>Housekeeping readiness</b><p>{atRiskTurnovers} turnover units at risk or overdue · {inspectionDue} awaiting verification. Open Housekeeping for unit-level detail.</p></div><Status state={atRiskTurnovers?"AT_RISK":"INSPECTION_DUE"}/></div>}
     {recordedEventRisks.slice(0,4).map(([id,value])=><div className="row" key={id}><div><b>Event preflight · {id.replaceAll("_"," ")}</b><p>Recorded event readiness requires attention. Open Event Command for the checklist, mitigation and owner.</p></div><Status state={value}/></div>)}
     {!hasAttention&&<p className={styles.empty}>Nothing high-priority is currently recorded here. This remains an exception view, not a replacement for the detailed operating modules.</p>}
    </div>
   </Card>

   <Card title="Daily briefing" meta="generated from current house state" className={styles.briefing}>
    <div className={styles.briefList}>
     {briefing.slice(0,5).map(item=><div className={styles.briefItem} key={`${item.label}-${item.title}`}><span>{item.label}</span><b>{item.title}</b><p>{item.body}</p></div>)}
     {!briefing.length&&<p className={styles.briefEmpty}>No material briefing item is currently generated from the connected sources. House OS does not invent a briefing when there is no recorded operating signal.</p>}
    </div>
   </Card>

   <Card title="House map" meta={`${mapKnown}/${apapacho.rooms.length} room states currently known`} className={styles.houseMap}>
    <div className={styles.mapToolbar}><p>Compact visual snapshot of the living house. Full-button color carries the room state; open Rooms for unit-level PMS and housekeeping detail.</p><a href="/operations/rooms">Open living house →</a></div>
    <div className={styles.floorStack}>
     {floorNumbers.map(floor=><div className={styles.floorRow} key={floor}><div className={styles.floorLabel}><b>{floor}F</b><span>{roomMap.filter(item=>item.room.floor===floor).length} rooms</span></div><div className={styles.roomGrid}>{roomMap.filter(item=>item.room.floor===floor).map(({room,status})=><a href="/operations/rooms" className={`${styles.roomTile} ${roomClass(status)}`} title={`${room.name} · ${statusText(status)}`} key={room.id}><span>{room.id.replace("room-","Room ")}</span><b>{room.name}</b><small>{statusText(status)}</small></a>)}</div></div>)}
    </div>
    <div className={styles.mapLegend}><span><i className={styles.roomReady}/>Ready</span><span><i className={styles.roomOccupied}/>Occupied</span><span><i className={styles.roomDirty}/>Dirty</span><span><i className={styles.roomCleaning}/>Cleaning</span><span><i className={styles.roomInspection}/>Inspection</span><span><i className={styles.roomRisk}/>At risk</span><span><i className={styles.roomBlocked}/>Blocked</span><span><i className={styles.roomUnknown}/>Unknown</span></div>
   </Card>

   <div className={styles.sourceNote}><span>Sources · Cloudbeds PMS + Daily Financial + Accounting + 14-day forecast + House OS readiness + House Calendar + Open-Meteo · Bar sales pending Parrot POS</span><span><a href="/operations/rooms">Rooms</a> · <a href="/operations/housekeeping">Housekeeping</a> · <a href="/operations/guest-care">Guest care</a> · <a href="/operations/events">Events</a> · <a href="/tools/maintenance">Maintenance</a> · <a href="/operations/money">Money</a></span></div>
  </div>
 </div>;
}