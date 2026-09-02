"use client";

import {useEffect,useMemo,useState} from "react";
import {createPortal} from "react-dom";
import {usePathname} from "next/navigation";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {HouseControlInstrument} from "@/components/HouseControlInstrument";
import {openBedBlockUnitIds} from "@/domain/front-desk-controls";
import {workRisk,type CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";

type LivePms={ok:true;date:string};

export function HouseControlOverviewBridge(){
 const pathname=usePathname();
 const {state}=useHouseRuntime();
 const {state:tools}=useToolsRuntime();
 const [host,setHost]=useState<HTMLElement|null>(null);
 const [pms,setPms]=useState<LivePms|null>(null),[pmsFailed,setPmsFailed]=useState(false);
 const [workQueue,setWorkQueue]=useState<CloudbedsWorkQueue|null>(null);
 const sharedDate=workQueue?.date||state.operatingDate;
 const {work:workState}=useCloudbedsWorkState(sharedDate);
 const blockedUnitIDs=useMemo(()=>openBedBlockUnitIds(state.guestCases),[state.guestCases]);

 useEffect(()=>{
  if(pathname!=="/operations/overview"){setHost(current=>{current?.remove();return null});return;}
  let disposed=false,frame=0;
  const sync=()=>{
   if(disposed)return;
   const grid=document.querySelector<HTMLElement>(".overview311 .grid");
   const first=grid?.querySelector<HTMLElement>(":scope > section.card, :scope > .card");
   if(!grid||!first){frame=window.requestAnimationFrame(sync);return;}
   setHost(current=>{
    if(current?.isConnected&&current.previousElementSibling===first)return current;
    current?.remove();const node=document.createElement("div");node.className="house-control-overview-host311";node.style.gridColumn="1 / -1";first.insertAdjacentElement("afterend",node);return node;
   });
  };
  const observer=new MutationObserver(sync);observer.observe(document.body,{childList:true,subtree:true});sync();
  return()=>{disposed=true;observer.disconnect();if(frame)window.cancelAnimationFrame(frame);setHost(current=>{current?.remove();return null});};
 },[pathname]);

 useEffect(()=>{
  if(pathname!=="/operations/overview")return;
  let active=true;
  const load=()=>{
   fetch("/api/integrations/cloudbeds/today",{cache:"no-store"}).then(async response=>{const body=await response.json() as LivePms|{ok:false};if(!response.ok||!body.ok)throw new Error("pms");return body as LivePms}).then(body=>{if(active){setPms(body);setPmsFailed(false)}}).catch(()=>{if(active){setPms(null);setPmsFailed(true)}});
   fetch("/api/integrations/cloudbeds/operations",{cache:"no-store"}).then(async response=>{const body=await response.json() as CloudbedsWorkQueue|{ok:false};if(!response.ok||!body.ok)throw new Error("work");return body as CloudbedsWorkQueue}).then(body=>{if(active)setWorkQueue(body)}).catch(()=>{if(active)setWorkQueue(null)});
  };
  load();const timer=window.setInterval(load,60000);return()=>{active=false;window.clearInterval(timer)};
 },[pathname]);

 if(pathname!=="/operations/overview"||!host)return null;
 const activeExceptions=state.exceptions.filter(item=>item.status!=="RESOLVED"&&["HIGH","CRITICAL"].includes(item.severity));
 const criticalExceptions=activeExceptions.filter(item=>item.severity==="CRITICAL");
 const activeMaintenance=tools.maintenanceTickets.filter(item=>!["VERIFIED","CLOSED"].includes(item.status)&&["CRITICAL","URGENT"].includes(item.severity));
 const criticalMaintenance=activeMaintenance.filter(item=>item.severity==="CRITICAL");
 const eventRisks=Object.entries(state.eventPreflight).filter(([,value])=>value!=="READY");
 const eventBlockers=eventRisks.filter(([,value])=>value==="BLOCKER").length;
 const eventAtRisk=eventRisks.filter(([,value])=>value==="AT_RISK").length;
 const recordedPreflight=Object.keys(state.eventPreflight).length;
 const turnoverUnits=(workQueue?.turnover??[]).filter(item=>item.kind==="TURNOVER");
 const atRiskTurnovers=turnoverUnits.filter(item=>(item.roomID&&blockedUnitIDs.has(item.roomID))||((workState[item.id]?.status??"OPEN")!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,workState[item.id]?.status??"OPEN")))).length;
 const inspectionDue=turnoverUnits.filter(item=>(workState[item.id]?.status??"OPEN")==="SUBMITTED"&&(!item.roomID||!blockedUnitIDs.has(item.roomID))).length;
 const signalCount=activeExceptions.length+activeMaintenance.length+eventRisks.length+atRiskTurnovers+inspectionDue+blockedUnitIDs.size;
 const hasCritical=criticalExceptions.length>0||criticalMaintenance.length>0||eventBlockers>0;
 const tone=hasCritical?"CRITICAL":signalCount>0?"WATCH":pmsFailed?"INCOMPLETE":"CLEAR";

 return createPortal(<section className="card"><div className="cardhead"><h3>House control</h3><span>MEASURABLE CONTROL · LIVE SIGNAL LOAD</span></div><div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:18,flexWrap:"wrap"}}><div><b style={{fontSize:13}}>Operational control index</b><p className="policy" style={{marginTop:5}}>The ring measures explicit connected controls. The pulse shows current operating signal load. It is not an employee score.</p></div><HouseControlInstrument tone={tone} signalCount={signalCount} pmsStatus={pms?"LIVE":pmsFailed?"FAILED":"LOADING"} exceptions={{active:activeExceptions.length,critical:criticalExceptions.length}} maintenance={{active:activeMaintenance.length,critical:criticalMaintenance.length}} event={{recorded:recordedPreflight,required:15,atRisk:eventAtRisk,blockers:eventBlockers}} turnover={{total:turnoverUnits.length,atRisk:atRiskTurnovers,inspectionDue}} blockedBeds={blockedUnitIDs.size}/></div></section>,host);
}
