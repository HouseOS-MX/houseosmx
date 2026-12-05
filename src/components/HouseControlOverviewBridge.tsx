"use client";

import {useEffect,useMemo,useState} from "react";
import {createPortal} from "react-dom";
import {usePathname} from "next/navigation";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {HouseControlInstrument} from "@/components/HouseControlInstrument";
import {exceptionAffectsHouseState} from "@/domain/exception-lifecycle";
import {openBedBlockUnitIds} from "@/domain/front-desk-controls";
import {commissioningUnconfirmedUnitIds} from "@/domain/commissioning-room-move";
import {workRisk,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";
import {requestOverviewSource} from "@/lib/use-overview-source";

type LivePms={ok:true;date:string};

export function HouseControlOverviewBridge(){
 const pathname=usePathname();
 const {state}=useHouseRuntime();
 const {state:tools}=useToolsRuntime();
 const [host,setHost]=useState<HTMLElement|null>(null);
 const [legacyIndicator,setLegacyIndicator]=useState<HTMLElement|null>(null);
 const [pms,setPms]=useState<LivePms|null>(null),[pmsFailed,setPmsFailed]=useState(false);
 const [workQueue,setWorkQueue]=useState<CloudbedsWorkQueue|null>(null);
 const sharedDate=workQueue?.date||state.operatingDate;
 const operatingDate=pms?.date||sharedDate;
 const {work:workState}=useCloudbedsWorkState(sharedDate);
 const blockedUnitIDs=useMemo(()=>openBedBlockUnitIds(state.guestCases),[state.guestCases]);

 useEffect(()=>{
  if(pathname!=="/operations/overview"){
   setLegacyIndicator(current=>{if(current)current.style.display="";return null});
   setHost(current=>{current?.remove();return null});
   return;
  }
  let disposed=false,frame=0;
  const sync=()=>{
   if(disposed)return;
   const grid=document.querySelector<HTMLElement>(".overview311 .grid");
   const houseCard=grid?.querySelector<HTMLElement>(":scope > section.card, :scope > .card");
   const cardHead=houseCard?.querySelector<HTMLElement>(":scope > .cardhead");
   const status=cardHead?.nextElementSibling as HTMLElement|null;
   if(!houseCard||!status){frame=window.requestAnimationFrame(sync);return;}
   const old=status.children.item(1) as HTMLElement|null;
   if(old){old.style.display="none";setLegacyIndicator(current=>current===old?current:(current&&(current.style.display=""),old));}
   setHost(current=>{
    if(current?.isConnected&&current.parentElement===status)return current;
    current?.remove();
    const node=document.createElement("div");
    node.className="house-control-inline-host311";
    node.style.marginLeft="auto";
    node.style.flex="0 0 auto";
    status.appendChild(node);
    return node;
   });
  };
  const observer=new MutationObserver(sync);observer.observe(document.body,{childList:true,subtree:true});sync();
  return()=>{
   disposed=true;observer.disconnect();if(frame)window.cancelAnimationFrame(frame);
   setLegacyIndicator(current=>{if(current)current.style.display="";return null});
   setHost(current=>{current?.remove();return null});
  };
 },[pathname]);

 useEffect(()=>{
  if(pathname!=="/operations/overview")return;
  let active=true;
  const load=()=>{
   requestOverviewSource("overview-pms-today",async()=>{const response=await fetch("/api/integrations/cloudbeds/today",{cache:"no-store"}),body=await response.json() as LivePms|{ok:false};if(!response.ok||!body.ok)throw new Error("pms");return body as LivePms}).then(body=>{if(active){setPms(body);setPmsFailed(false)}}).catch(()=>{if(active)setPmsFailed(true)});
   requestOverviewSource("overview-work-queue",async()=>{const response=await fetch("/api/integrations/cloudbeds/operations",{cache:"no-store"}),body=await response.json() as CloudbedsWorkQueue|{ok:false};if(!response.ok||!body.ok)throw new Error("work");return body as CloudbedsWorkQueue}).then(body=>{if(active)setWorkQueue(body)}).catch(()=>{});
  };
  load();const timer=window.setInterval(load,60000);return()=>{active=false;window.clearInterval(timer)};
 },[pathname]);

 if(pathname!=="/operations/overview"||!host)return null;
 const activeExceptions=state.exceptions.filter(item=>exceptionAffectsHouseState(item,operatingDate)&&["HIGH","CRITICAL"].includes(item.severity));
 const criticalExceptions=activeExceptions.filter(item=>item.severity==="CRITICAL");
 const activeMaintenance=tools.maintenanceTickets.filter(item=>!["VERIFIED","CLOSED"].includes(item.status)&&["CRITICAL","URGENT"].includes(item.severity));
 const criticalMaintenance=activeMaintenance.filter(item=>item.severity==="CRITICAL");
 const eventRisks=Object.entries(state.eventPreflight).filter(([,value])=>value!=="READY");
 const eventBlockers=eventRisks.filter(([,value])=>value==="BLOCKER").length;
 const eventAtRisk=eventRisks.filter(([,value])=>value==="AT_RISK").length;
 const recordedPreflight=Object.keys(state.eventPreflight).length;
 const turnoverUnits=(workQueue?.turnover??[]).filter(item=>item.kind==="TURNOVER");
 const atRiskTurnovers=turnoverUnits.filter(item=>!item.roomBlocked&&!(item.roomID&&blockedUnitIDs.has(item.roomID))&&((workState[item.id]?.status??"OPEN")!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,workState[item.id]?.status??"OPEN")))).length;
 const inspectionDue=turnoverUnits.filter(item=>!item.roomBlocked&&(workState[item.id]?.status??"OPEN")==="SUBMITTED"&&(!item.roomID||!blockedUnitIDs.has(item.roomID))).length;
 const commissioningHistoryBeds=[...commissioningUnconfirmedUnitIds(state.guestCases,turnoverUnits,workState,sharedDate)].filter(id=>!blockedUnitIDs.has(id)).length;
 const signalCount=activeExceptions.length+activeMaintenance.length+eventRisks.length+atRiskTurnovers+inspectionDue;
 const hasCritical=criticalExceptions.length>0||criticalMaintenance.length>0||eventBlockers>0;
 const tone=hasCritical?"CRITICAL":signalCount>0?"WATCH":pmsFailed?"INCOMPLETE":"CLEAR";

 return createPortal(<HouseControlInstrument tone={tone} signalCount={signalCount} pmsStatus={pms?"LIVE":pmsFailed?"FAILED":"LOADING"} exceptions={{active:activeExceptions.length,critical:criticalExceptions.length}} maintenance={{active:activeMaintenance.length,critical:criticalMaintenance.length}} event={{recorded:recordedPreflight,required:15,atRisk:eventAtRisk,blockers:eventBlockers}} turnover={{total:turnoverUnits.length,atRisk:atRiskTurnovers,inspectionDue}} blockedBeds={blockedUnitIDs.size} commissioningHistoryBeds={commissioningHistoryBeds}/>,host);
}
