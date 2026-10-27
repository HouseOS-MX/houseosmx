import {apapacho} from '@/config/properties/apapacho';
import {mapCloudbedsUnit} from '@/config/integrations/cloudbeds-apapacho';
import {physicalOccupancyState} from '@/domain/room-physical-state';
import {workRisk,type CloudbedsWorkItem,type CloudbedsWorkState} from '@/domain/cloudbeds-work';
import {effectiveCloudbedsWorkStatus} from '@/domain/cloudbeds-readiness';
export type RoomMapStatus='READY'|'VACANT'|'OCCUPIED'|'TURNOVER_DUE'|'CLEANING'|'INSPECTION_DUE'|'AT_RISK'|'BLOCKED'|'UNKNOWN';
const manualRoomStatus=(status?:string):RoomMapStatus|null=>status==="READY"?"READY":status==="OCCUPIED"?"OCCUPIED":status==="CLEANING"?"CLEANING":status==="INSPECTION_DUE"?"INSPECTION_DUE":status==="AT_RISK"?"AT_RISK":["BLOCKED","BED_BUG_CONTAINMENT","SPECIAL_HOLD"].includes(status??"")?"BLOCKED":null;

export function overviewRoomMap(pms:{housekeeping:Array<{roomID:string;roomName:string;roomOccupied:boolean;roomBlocked:boolean;roomCondition:string;occupancyState?:'OCCUPIED'|'VACANT'|'INCOMPLETE'}>}|null,turnoverUnits:CloudbedsWorkItem[],workState:Record<string,CloudbedsWorkState>,roomControls:Record<string,{status?:string}>,blockedUnitIDs:Set<string>){
 const state={roomControls};return apapacho.rooms.map(room=>{
  const manual=manualRoomStatus(state.roomControls[room.id]?.status);
  const units=(pms?.housekeeping??[]).filter(u=>mapCloudbedsUnit(u.roomID,u.roomName).houseRoomId===room.id);
  const turnover=turnoverUnits.filter(i=>i.houseRoomId===room.id);
  const occupied=units.filter(u=>physicalOccupancyState(u)==="OCCUPIED").length;
  const incomplete=units.filter(u=>physicalOccupancyState(u)==="INCOMPLETE").length;
  const empty=Math.max(0,units.length-occupied);
  const blocked=units.filter(u=>blockedUnitIDs.has(u.roomID)||u.roomBlocked).length;
  const turnoverStates=turnover.map(item=>({item,status:effectiveCloudbedsWorkStatus(item,workState[item.id]?.status??"OPEN",Boolean(item.roomID&&blockedUnitIDs.has(item.roomID)))}));
  const due=turnoverStates.filter(({status})=>status==="OPEN"||status==="REJECTED").length;
  const cleaning=turnoverStates.filter(({status})=>status==="IN_PROGRESS").length;
  const inspection=turnoverStates.filter(({status})=>status==="SUBMITTED").length;
  const verified=turnoverStates.filter(({status})=>status==="VERIFIED").length;
  let readiness:RoomMapStatus=manual??"UNKNOWN";
  if(!manual){
   if(blocked)readiness="BLOCKED";
   else if(incomplete)readiness="AT_RISK";
   else if(turnoverStates.some(({item,status})=>status==="REJECTED"||["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,status))))readiness="AT_RISK";
   else if(inspection)readiness="INSPECTION_DUE";
   else if(cleaning)readiness="CLEANING";
   else if(due)readiness="TURNOVER_DUE";
   else if(turnover.length&&verified===turnover.length)readiness="READY";
  }
  const status:RoomMapStatus=manual??(blocked?"BLOCKED":incomplete?"AT_RISK":occupied>0?"OCCUPIED":readiness==="UNKNOWN"&&units.length?"VACANT":readiness);
  const occupancyLabel=units.length?(incomplete?`${incomplete} unit${incomplete===1?"":"s"} need occupancy reconciliation`:`${occupied}/${units.length} occupied`):"occupancy unknown";
  const readinessLabel=readiness==="BLOCKED"?`${blocked} blocked unit${blocked===1?"":"s"}`:readiness==="TURNOVER_DUE"?`${due} turnover${due===1?"":"s"} due`:readiness==="CLEANING"?`${cleaning} turnover${cleaning===1?"":"s"} in cleaning`:readiness==="INSPECTION_DUE"?`${inspection} awaiting verification`:readiness==="AT_RISK"?"turnover readiness at risk":readiness==="READY"?`${verified} turnover${verified===1?"":"s"} verified ready`:units.length?(empty?`${empty} empty bed${empty===1?"":"s"} · no turnover due today`:"fully occupied · no turnover due today"):"readiness unknown";
  return{room,status,readiness,occupancyLabel,readinessLabel};

 });
}
export type RoomMapRow=ReturnType<typeof overviewRoomMap>[number];

import type {ToolsState} from "@/domain/tools";
import type {RuntimeState} from "@/domain/types";
type RooftopArea={id:string;name:string;terms:string[];href:string};

const rooftopAreas:RooftopArea[]=[
 {id:"bar",name:"Bar",terms:["bar","payment","payments"],href:"/operations/bar"},
 {id:"terrace",name:"Terrace",terms:["terrace","rooftop","venue"],href:"/operations/events"},
 {id:"bathrooms",name:"Bathrooms",terms:["bathroom","bathrooms","house"],href:"/tools/maintenance"},
 {id:"kitchen",name:"Kitchen",terms:["kitchen"],href:"/tools/maintenance"},
];

export function overviewRooftopMap(tools:Pick<ToolsState,"maintenanceTickets">,state:Pick<RuntimeState,"eventPreflight">){return rooftopAreas.map(area=>{const matches=(v:string)=>area.terms.some(t=>v.toLowerCase().includes(t));const maintenance=tools.maintenanceTickets.filter(t=>!["VERIFIED","CLOSED"].includes(t.status)&&matches(`${t.area} ${t.title} ${t.detail}`));const preflight=Object.entries(state.eventPreflight).filter(([id])=>matches(id));let status:RoomMapStatus="UNKNOWN";if(maintenance.some(t=>t.severity==="CRITICAL")||preflight.some(([,v])=>v==="BLOCKER"))status="BLOCKED";else if(maintenance.some(t=>t.severity==="URGENT")||preflight.some(([,v])=>v==="AT_RISK"))status="AT_RISK";else if(preflight.length&&preflight.every(([,v])=>v==="READY"))status="READY";return{...area,status,note:maintenance[0]?.title||(preflight.length?"Event preflight":"No live area state")}});}
