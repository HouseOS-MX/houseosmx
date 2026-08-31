"use client";

import {useEffect,useMemo,useState} from "react";
import {Card,PageHeader} from "@/components/Primitives";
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
type Forecast={current?:{temperature_2m:number;weather_code:number};daily?:{precipitation_probability_max:number[];temperature_2m_max:number[];temperature_2m_min:number[]};hourly?:{time:string[];precipitation_probability:number[];precipitation:number[]}};
type GuestBirthday={guestName:string;birthDate:string|null;checkIn:string|null;checkOut:string|null;status:string;birthdayDate:string|null;birthdayInDays:number|null};
type GuestIntelligence={ok:true;date:string;birthdays:GuestBirthday[];upcomingBirthdays:GuestBirthday[];birthdayHorizonDays:number;birthdayHorizonEnd:string};
type Metric={label:string;value:string;meta:string};
type HouseReason={label:string;title:string;detail:string;tone:"CRITICAL"|"WATCH"|"CLEAR"|"INFO"};
type RoomMapStatus="READY"|"OCCUPIED"|"DIRTY"|"CLEANING"|"INSPECTION_DUE"|"AT_RISK"|"BLOCKED"|"UNKNOWN";
type RooftopArea={id:string;name:string;terms:string[];href:string};

const rooftopAreas:RooftopArea[]=[
 {id:"bar",name:"Bar",terms:["bar","payment","payments"],href:"/operations/bar"},
 {id:"terrace",name:"Terrace",terms:["terrace","rooftop","venue"],href:"/operations/events"},
 {id:"bathrooms",name:"Bathrooms",terms:["bathroom","bathrooms","house"],href:"/tools/maintenance"},
 {id:"kitchen",name:"Kitchen",terms:["kitchen"],href:"/tools/maintenance"},
];
const coverageFunctions=["Front Desk","Cleaning","Bar","Activities","Night"] as const;
const floorDescriptors:Record<number,string>={
 1:"Reception · rooms · bathrooms",
 2:"Coworking · terrace · storage",
 3:"Rooms · bathrooms · storage",
 4:"Rooftop bar · terrace · bathrooms · kitchen",
};

const weatherLabel=(code?:number)=>code===undefined?"Weather unavailable":code===0?"Clear":code<=3?"Partly cloudy":code<=48?"Fog / low visibility":code<=57?"Drizzle":code<=67?"Rain":code<=77?"Wintry precipitation":code<=82?"Rain showers":code<=86?"Heavy showers":"Thunderstorms";
const statusText=(value:string)=>value.replaceAll("_"," ");
const manualRoomStatus=(status?:string):RoomMapStatus|null=>status==="READY"?"READY":status==="OCCUPIED"?"OCCUPIED":status==="CLEANING"?"CLEANING":status==="INSPECTION_DUE"?"INSPECTION_DUE":status==="AT_RISK"?"AT_RISK":["BLOCKED","BED_BUG_CONTAINMENT","SPECIAL_HOLD"].includes(status??"")?"BLOCKED":null;
const roomClass=(status:RoomMapStatus)=>status==="READY"?styles.roomReady:status==="OCCUPIED"?styles.roomOccupied:status==="DIRTY"?styles.roomDirty:status==="CLEANING"?styles.roomCleaning:status==="INSPECTION_DUE"?styles.roomInspection:status==="AT_RISK"?styles.roomRisk:status==="BLOCKED"?styles.roomBlocked:styles.roomUnknown;
const formatMoney=(value:number|null|undefined,currency="MXN")=>value===null||value===undefined?NOT_AVAILABLE_YET:new Intl.NumberFormat("en-US",{style:"currency",currency,maximumFractionDigits:0}).format(value);
const hourLabel=(hour:number)=>hour===24?"24:00":`${String(hour).padStart(2,"0")}:00`;
const timeMinutes=(value:string)=>{const [hour,minute]=value.split(":").map(Number);return Number.isFinite(hour)&&Number.isFinite(minute)?hour*60+minute:0};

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
 const [guestIntel,setGuestIntel]=useState<GuestIntelligence|null>(null);
 const [guestIntelFailed,setGuestIntelFailed]=useState(false);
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
   fetch("/api/integrations/cloudbeds/guest-intelligence",{cache:"no-store"}).then(async response=>{const body=await response.json() as GuestIntelligence|{ok:false};if(!response.ok||!body.ok)throw new Error("guests");return body as GuestIntelligence}).then(data=>{if(active){setGuestIntel(data);setGuestIntelFailed(false)}}).catch(()=>{if(active){setGuestIntel(null);setGuestIntelFailed(true)}});
   fetch("/api/integrations/cloudbeds/operations",{cache:"no-store"}).then(async response=>{const body=await response.json();if(!response.ok||!body.ok)throw new Error("work");return body as CloudbedsWorkQueue}).then(data=>{if(active)setWorkQueue(data)}).catch(()=>{});
  };
  load();
  const timer=window.setInterval(load,60000);
  return()=>{active=false;window.clearInterval(timer)};
 },[]);

 useEffect(()=>{
  const controller=new AbortController();
  fetch("https://api.open-meteo.com/v1/forecast?latitude=19.4326&longitude=-99.1332&current=temperature_2m,weather_code&hourly=precipitation_probability,precipitation&daily=precipitation_probability_max,temperature_2m_max,temperature_2m_min&timezone=America%2FMexico_City&forecast_days=1",{signal:controller.signal}).then(response=>{if(!response.ok)throw new Error("weather");return response.json()}).then(data=>{setWeather(data);setWeatherFailed(false)}).catch(error=>{if(error?.name!=="AbortError")setWeatherFailed(true)});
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
 const turnoverUnits=(workQueue?.turnover??[]).filter(item=>item.kind==="TURNOVER");
 const verifiedTurnovers=turnoverUnits.filter(item=>(workState[item.id]?.status??"OPEN")==="VERIFIED").length;
 const remainingTurnovers=Math.max(0,turnoverUnits.length-verifiedTurnovers);
 const atRiskTurnovers=turnoverUnits.filter(item=>(workState[item.id]?.status??"OPEN")!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,workState[item.id]?.status??"OPEN"))).length;
 const inspectionDue=turnoverUnits.filter(item=>(workState[item.id]?.status??"OPEN")==="SUBMITTED").length;
 const signalCount=activeExceptions.length+activeMaintenance.length+recordedEventRisks.length+atRiskTurnovers+inspectionDue;
 const hasSignal=signalCount>0;
 const hasCritical=criticalExceptions.length>0||criticalMaintenance.length>0||eventBlockers>0;

 const todayCalendarItems=useMemo(()=>tools.calendarEvents.filter(item=>item.date===operatingDate&&["EVENT","ACTIVITY"].includes(item.type)&&item.status==="PUBLISHED").sort((a,b)=>a.start.localeCompare(b.start)),[tools.calendarEvents,operatingDate]);
 const activeActivity=todayCalendarItems.find(item=>item.type==="ACTIVITY");
 const activeEvent=todayCalendarItems.find(item=>item.type==="EVENT");
 const activeEventPlan=activeEvent?tools.eventPlans.find(plan=>plan.eventId===activeEvent.id&&plan.status==="PUBLISHED"):undefined;
 const extraCalendarItems=Math.max(0,todayCalendarItems.length-(activeActivity?1:0)-(activeEvent?1:0));
 const houseLabel=hasCritical?"Critical condition":hasSignal?"Watch":pmsFailed?"Live state incomplete":"House stable";
 const houseCopy=hasCritical?"A critical operating condition is recorded and requires ownership now.":hasSignal?`${signalCount} high-priority operating signal${signalCount===1?"":"s"} are recorded across the connected sources.`:pmsFailed?"Cloudbeds is unavailable, so the house cannot be presented as fully clear.":"No high-priority operating signal is currently recorded across the connected overview sources.";
 const houseTone=hasCritical?"CRITICAL":hasSignal?"WATCH":pmsFailed?"INCOMPLETE":"CLEAR";
 const houseReasons:HouseReason[]=[];
 if(activeExceptions[0])houseReasons.push({label:`${activeExceptions[0].severity} exception`,title:activeExceptions[0].title,detail:`${activeExceptions[0].detail} · Owner: ${activeExceptions[0].owner} · Required outcome: ${activeExceptions[0].outcome}`,tone:activeExceptions[0].severity==="CRITICAL"?"CRITICAL":"WATCH"});
 if(activeMaintenance[0])houseReasons.push({label:`${activeMaintenance[0].severity} maintenance`,title:activeMaintenance[0].title,detail:`${activeMaintenance[0].area} · Owner: ${activeMaintenance[0].owner} · Due: ${activeMaintenance[0].due}`,tone:activeMaintenance[0].severity==="CRITICAL"?"CRITICAL":"WATCH"});
 if(recordedEventRisks.length)houseReasons.push({label:"Event readiness",title:eventBlockers?`${eventBlockers} event blocker${eventBlockers===1?"":"s"}`:`${eventAtRisk} event item${eventAtRisk===1?"":"s"} at risk`,detail:recordedEventRisks.slice(0,3).map(([id,value])=>`${statusText(id)}: ${statusText(value)}`).join(" · "),tone:eventBlockers?"CRITICAL":"WATCH"});
 if(atRiskTurnovers||inspectionDue)houseReasons.push({label:"Housekeeping readiness",title:atRiskTurnovers?`${atRiskTurnovers} turnover${atRiskTurnovers===1?"":"s"} at risk or overdue`:`${inspectionDue} room${inspectionDue===1?"":"s"} awaiting inspection`,detail:`${atRiskTurnovers} at risk / overdue · ${inspectionDue} awaiting verification`,tone:"WATCH"});
 if(pmsFailed)houseReasons.push({label:"Live PMS",title:"Cloudbeds live state unavailable",detail:"House OS cannot confirm the complete current operating picture until the PMS feed returns.",tone:"INFO"});
 if(!houseReasons.length)houseReasons.push({label:"Why the house is clear",title:"No material operating exception recorded",detail:"Connected House OS sources currently report no critical or watch condition requiring management intervention.",tone:"CLEAR"});
 const displayedHouseReasons=houseReasons.slice(0,3);
 const hiddenReasonCount=Math.max(0,houseReasons.length-displayedHouseReasons.length);

 const todayAssignments=tools.scheduleAssignments.filter(assignment=>assignment.date===operatingDate&&assignment.status==="PUBLISHED").sort((a,b)=>a.start.localeCompare(b.start));
 const nowParts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
 const nowMinutes=(Number(nowParts.find(part=>part.type==="hour")?.value||0)*60)+Number(nowParts.find(part=>part.type==="minute")?.value||0);
 const assignmentIsActive=(assignment:(typeof todayAssignments)[number])=>{const start=timeMinutes(assignment.start);const end=timeMinutes(assignment.end);return end>start?nowMinutes>=start&&nowMinutes<end:nowMinutes>=start||nowMinutes<end};
 const leadAssignments=todayAssignments.filter(assignment=>assignment.function==="Management"||/(manager on duty|duty manager|house lead|house manager)/i.test(assignment.position));
 const houseLead=leadAssignments.find(assignmentIsActive)||leadAssignments[0];
 const coverageRows=coverageFunctions.map(fn=>{const rows=todayAssignments.filter(assignment=>assignment.function===fn);const active=rows.filter(assignmentIsActive);return{fn,rows,active};});

 const roomMap=useMemo(()=>apapacho.rooms.map(room=>{
  const manual=manualRoomStatus(state.roomControls[room.id]?.status);
  const units=(pms?.housekeeping??[]).filter(unit=>mapCloudbedsUnit(unit.roomID,unit.roomName).houseRoomId===room.id);
  const turnover=turnoverUnits.filter(item=>item.houseRoomId===room.id);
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
 }),[pms,turnoverUnits,workState,state.roomControls]);

 const rooftopMap=rooftopAreas.map(area=>{
  const matches=(value:string)=>area.terms.some(term=>value.toLowerCase().includes(term));
  const maintenance=tools.maintenanceTickets.filter(ticket=>!["VERIFIED","CLOSED"].includes(ticket.status)&&matches(`${ticket.area} ${ticket.title} ${ticket.detail}`));
  const preflight=Object.entries(state.eventPreflight).filter(([id])=>matches(id));
  let status:RoomMapStatus="UNKNOWN";
  if(maintenance.some(ticket=>ticket.severity==="CRITICAL")||preflight.some(([,value])=>value==="BLOCKER"))status="BLOCKED";
  else if(maintenance.some(ticket=>ticket.severity==="URGENT")||preflight.some(([,value])=>value==="AT_RISK"))status="AT_RISK";
  else if(preflight.length&&preflight.every(([,value])=>value==="READY"))status="READY";
  const note=maintenance[0]?.title||(preflight.length?"Event preflight":"No live area state");
  return{...area,status,note};
 });
 const mapKnown=roomMap.filter(item=>item.status!=="UNKNOWN").length;
 const rooftopKnown=rooftopMap.filter(item=>item.status!=="UNKNOWN").length;

 const todayLabel=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",weekday:"long",day:"2-digit",month:"long",year:"numeric"}).format(new Date()).toUpperCase();
 const rain=weather?.daily?.precipitation_probability_max?.[0];
 const high=weather?.daily?.temperature_2m_max?.[0];
 const low=weather?.daily?.temperature_2m_min?.[0];
 const rainWindow=useMemo(()=>{
  const hourly=weather?.hourly;
  if(!hourly?.time?.length)return null;
  const nowHour=Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",hourCycle:"h23"}).format(new Date()));
  const rows=hourly.time.map((time,index)=>({hour:Number(time.slice(11,13)),probability:hourly.precipitation_probability?.[index]??0,amount:hourly.precipitation?.[index]??0}));
  const qualifies=(row:{probability:number;amount:number})=>row.amount>=0.1||row.probability>=40;
  const startIndex=rows.findIndex(row=>row.hour>=nowHour&&qualifies(row));
  if(startIndex<0)return null;
  let endIndex=startIndex;
  while(endIndex+1<rows.length&&rows[endIndex+1].hour===rows[endIndex].hour+1&&qualifies(rows[endIndex+1]))endIndex++;
  const window=rows.slice(startIndex,endIndex+1);
  return{start:hourLabel(rows[startIndex].hour),end:hourLabel(Math.min(24,rows[endIndex].hour+1)),peak:Math.max(...window.map(row=>row.probability)),amount:window.reduce((sum,row)=>sum+row.amount,0)};
 },[weather]);
 const weatherValue=weatherFailed?"Weather unavailable":weather?`${Math.round(weather.current?.temperature_2m??0)}°C · ${weatherLabel(weather.current?.weather_code)}`:"Loading weather";
 const weatherMeta=weather?rainWindow?`Rain expected ${rainWindow.start}–${rainWindow.end} · peak ${rainWindow.peak}% · ~${rainWindow.amount.toFixed(1)} mm · High ${Math.round(high??0)}° / Low ${Math.round(low??0)}°`:`No rain window expected from now · max ${rain??0}% · High ${Math.round(high??0)}° / Low ${Math.round(low??0)}°`:weatherFailed?"Manual weather check required":"Open-Meteo · CDMX";
 const birthdaysToday=guestIntel?.birthdays??[];
 const upcomingBirthdays=guestIntel?.upcomingBirthdays??birthdaysToday;
 const birthdaysTomorrow=upcomingBirthdays.filter(guest=>guest.birthdayInDays===1);
 const laterBirthdays=upcomingBirthdays.filter(guest=>(guest.birthdayInDays??-1)>1);
 const birthdayValue=guestIntel?birthdaysToday.length?`${birthdaysToday.length} birthday${birthdaysToday.length===1?"":"s"} today`:birthdaysTomorrow.length?`${birthdaysTomorrow.length} birthday${birthdaysTomorrow.length===1?"":"s"} tomorrow`:laterBirthdays.length?`${laterBirthdays.length} upcoming birthday${laterBirthdays.length===1?"":"s"}`:"No birthday alert":guestIntelFailed?"Birthday data unavailable":"Checking birthdays";
 const birthdayMeta=guestIntel?birthdaysToday.length?`${birthdaysToday.slice(0,3).map(guest=>guest.guestName).join(" · ")}${birthdaysToday.length>3?` · +${birthdaysToday.length-3} more`:""}${birthdaysTomorrow.length?` · ${birthdaysTomorrow.length} tomorrow`:""} · Cloudbeds DOB`:birthdaysTomorrow.length?`${birthdaysTomorrow.slice(0,3).map(guest=>guest.guestName).join(" · ")} · prepare today${laterBirthdays.length?` · ${laterBirthdays.length} later this week`:""}`:laterBirthdays.length?`${laterBirthdays[0].guestName} · in ${laterBirthdays[0].birthdayInDays} days${laterBirthdays.length>1?` · +${laterBirthdays.length-1} later`:""} · ${guestIntel.birthdayHorizonDays}-day scan`: `No birthday during stay in the next ${guestIntel.birthdayHorizonDays} days`:guestIntelFailed?"Guest Intelligence permission or Cloudbeds profile data unavailable":"Cloudbeds Guest Intelligence";
 const freshnessValue=pms?new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit"}).format(new Date(pms.asOf)):pmsFailed?"PMS unavailable":"Connecting";
 const currency=management?.currency||finance?.financial?.currency||"MXN";
 const closed=management?.yesterday;

 const todayMetrics:Metric[]=[
  {label:"Occupancy",value:pms?`${pms.counts.occupancyPct}%`:pmsFailed?NOT_AVAILABLE_YET:"Connecting",meta:pms?`Cloudbeds dashboard · ${pms.counts.bookedUnits} occupied/booked units`:"Live Cloudbeds PMS"},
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

 return <div className="page overview311">
  <PageHeader eyebrow="House command · live context + closed comparison" title="House overview" right={<>TODAY = OPERATE · YESTERDAY = LEARN<br/>Cloudbeds + House OS + House Calendar · {workSync.status}</>}/>
  <div className="grid">
   <Card title="House state" meta="now · management condition" className={styles.houseState}>
    <div className={styles.houseStatus}>
     <div><h2>{houseLabel}</h2><p>{houseCopy}</p></div>
     <div className={styles.stateIndicator}><i className={`${styles.stateDot} ${hasCritical?styles.stateDotCritical:hasSignal?styles.stateDotWatch:pmsFailed?styles.stateDotUnknown:styles.stateDotClear}`}/><span>{houseTone}</span></div>
    </div>
    <div className={`${styles.reasonGrid} ${displayedHouseReasons.length===1?styles.reasonGridSingle:""}`}>
     {displayedHouseReasons.map((reason,index)=><div className={styles.reasonCell} key={`${reason.label}-${reason.title}`}><span>{reason.label}</span><b>{reason.title}</b><small>{reason.detail}{index===displayedHouseReasons.length-1&&hiddenReasonCount?` · +${hiddenReasonCount} more contributing condition${hiddenReasonCount===1?"":"s"}`:""}</small></div>)}
    </div>
   </Card>

   <Card title="Today · context" meta="CDMX" className={styles.context}>
    <div className={styles.contextGrid}>
     <div className={styles.contextCell}><span>Date</span><b>{todayLabel}</b><small>Operating date · {operatingDate}</small></div>
     <div className={styles.contextCell}><span>Weather</span><b>{weatherValue}</b><small>{weatherMeta}</small></div>
     <div className={styles.contextCell}><span>Turnover units</span><b>{workQueue?String(turnoverUnits.length):"Connecting"}</b><small>{workQueue?`${remainingTurnovers} remaining · ${verifiedTurnovers} verified · ${inspectionDue} awaiting inspection${atRiskTurnovers?` · ${atRiskTurnovers} at risk`:""}`:"Cloudbeds + House OS housekeeping queue"}</small></div>
     <div className={`${styles.contextCell} ${birthdaysToday.length||birthdaysTomorrow.length?styles.birthdayAlert:""}`}><span>Birthday alert</span><b>{birthdayValue}</b><small>{birthdayMeta}</small></div>
    </div>
    <div className={styles.contextFreshness}><span>Data freshness</span><b>{freshnessValue}</b><small>Cloudbeds · 60s refresh</small></div>
   </Card>

   <section className={`card ${styles.eventCard}`}>
    <div className={styles.eventDay}>TODAY · HOUSE CALENDAR · ACTIVITY + EVENT{extraCalendarItems?` · +${extraCalendarItems} MORE`:""}</div>
    <h2>{activeActivity||activeEvent?"Today’s house programming":"No published activity or event today"}</h2>
    <p>{activeActivity&&activeEvent?"Daily activity and event share this operating space so the house can see both at a glance.":activeActivity?"Today’s daily activity is published. No separate event is currently published.":activeEvent?(activeEventPlan?.guestPromise||activeEvent.promise||activeEventPlan?.intention||"Today’s event is published. No separate daily activity is currently published."):"Publish the daily Activity and any larger Event in House Calendar; both will appear here without competing for the orange card."}</p>
    <div className={styles.eventMeta}>
     <div><span>Daily activity</span><b>{activeActivity?activeActivity.title:"Not published"}</b></div>
     <div><span>Event</span><b>{activeEvent?activeEvent.title:"Not published"}</b></div>
     <div><span>Activity time</span><b>{activeActivity?`${activeActivity.start}–${activeActivity.end}`:"—"}</b></div>
     <div><span>Event time</span><b>{activeEvent?`${activeEvent.start}–${activeEvent.end}`:"—"}</b></div>
     <div><span>Activity location</span><b>{activeActivity?activeActivity.location:"—"}</b></div>
     <div><span>Event location</span><b>{activeEvent?activeEvent.location:"—"}</b></div>
     <div><span>Activity owner</span><b>{activeActivity?activeActivity.owner:"—"}</b></div>
     <div><span>Event owner · readiness</span><b>{activeEvent?`${activeEvent.owner} · ${eventReadiness}`:"—"}</b></div>
    </div>
    <a className={styles.eventLink} href="/tools/calendar">Open House Calendar →</a>
   </section>

   <Card title="House coverage" meta={tools.scheduleStatus==="PUBLISHED"?`today · published schedule · ${operatingDate}`:`today · schedule ${tools.scheduleStatus.toLowerCase()}`} className={styles.coverage}>
    <div className={styles.coverageGrid}>
     <div className={`${styles.coverageCell} ${styles.coverageLead}`}><span>Responsible for house</span><b>{houseLead?houseLead.person:"Not assigned"}</b><small>{houseLead?`${houseLead.position} · ${houseLead.start}–${houseLead.end}${assignmentIsActive(houseLead)?" · on duty now":""}`:"No published House Lead / Manager on Duty assignment yet"}</small></div>
     {coverageRows.map(({fn,rows,active})=><div className={styles.coverageCell} key={fn}><span>{fn}</span><b>{active.length?active.map(row=>row.person).join(" · "):rows.length?`Next: ${rows[0].person}`:"Not assigned"}</b><small>{active.length?active.map(row=>`${row.start}–${row.end}`).join(" · "):rows.length?`${rows[0].start}–${rows[0].end} · not on shift now`:"No published assignment"}</small></div>)}
    </div>
    <div className={styles.coverageFooter}><span>{todayAssignments.length?`${todayAssignments.length} published assignment${todayAssignments.length===1?"":"s"} today`:`No published schedule assignments for ${operatingDate}`}</span><a href="/tools/schedule">Open Schedule →</a></div>
   </Card>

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

   <Card title="House map" meta={`${mapKnown}/${apapacho.rooms.length} room states · ${rooftopKnown}/4 rooftop areas known`} className={styles.houseMap}>
    <div className={styles.mapToolbar}><p>Four-floor house snapshot. The complete tile carries state; rooftop operational areas only show a state when House OS has an actual recorded signal.</p><a href="/operations/rooms">Open living house →</a></div>
    <div className={styles.floorStack}>
     {[1,2,3].map(floor=><section className={styles.floorPanel} key={floor}>
      <div className={styles.floorHead}><b>{floor}F</b><span>{floorDescriptors[floor]}</span></div>
      <div className={styles.roomGrid}>{roomMap.filter(item=>item.room.floor===floor).map(({room,status})=><a href="/operations/rooms" className={`${styles.roomTile} ${roomClass(status)}`} title={`${room.name} · ${statusText(status)}`} key={room.id}><span>{room.id.replace("room-","").padStart(2,"0")}</span><small>{statusText(status)} · {room.name}</small></a>)}</div>
     </section>)}
     <section className={`${styles.floorPanel} ${styles.floorPanelFour}`}>
      <div className={styles.floorHead}><b>4F</b><span>{floorDescriptors[4]}</span></div>
      <div className={styles.rooftopGrid}>{rooftopMap.map(area=><a href={area.href} className={`${styles.roomTile} ${roomClass(area.status)}`} title={`${area.name} · ${statusText(area.status)} · ${area.note}`} key={area.id}><span>{area.name.toUpperCase()}</span><small>{statusText(area.status)} · {area.note}</small></a>)}</div>
     </section>
    </div>
    <div className={styles.mapLegend}><span><i className={styles.roomReady}/>Ready</span><span><i className={styles.roomOccupied}/>Occupied</span><span><i className={styles.roomDirty}/>Dirty</span><span><i className={styles.roomCleaning}/>Cleaning</span><span><i className={styles.roomInspection}/>Inspection</span><span><i className={styles.roomRisk}/>At risk</span><span><i className={styles.roomBlocked}/>Blocked</span><span><i className={styles.roomUnknown}/>Unknown</span></div>
   </Card>

   <div className={styles.sourceNote}><span>Sources · Cloudbeds PMS + Guest Intelligence + Daily Financial + Accounting + 14-day forecast + House OS readiness + House Schedule + House Calendar + Open-Meteo hourly rain · Bar sales pending Parrot POS</span><span><a href="/operations/rooms">Rooms</a> · <a href="/operations/housekeeping">Housekeeping</a> · <a href="/operations/events">Events</a> · <a href="/tools/maintenance">Maintenance</a> · <a href="/operations/money">Money</a></span></div>
  </div>
 </div>;
}
