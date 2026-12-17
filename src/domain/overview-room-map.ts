import {trainingCheckoutBed,turnoverTrainingPhase,type TurnoverTrainingContext} from './turnover-training';
import {apapacho} from '@/config/properties/apapacho';
import {mapCloudbedsUnit} from '@/config/integrations/cloudbeds-apapacho';
import {operatingDateFor} from './operating-day';
import {turnoverAcceptanceRecord} from './turnover-acceptance';
import {physicalOccupancyState} from '@/domain/room-physical-state';
import {workRisk,type CloudbedsWorkItem,type CloudbedsWorkState} from '@/domain/cloudbeds-work';
import {effectiveCloudbedsWorkStatus} from '@/domain/cloudbeds-readiness';
import {CONTROL_CONFIRMATION_MAX_MS} from '@/domain/overview-display-continuity';
export type RoomMapStatus='READY'|'VACANT'|'OCCUPIED'|'TURNOVER_DUE'|'CLEANING'|'INSPECTION_DUE'|'AT_RISK'|'BLOCKED'|'UNKNOWN';
const manualRoomStatus=(status?:string):RoomMapStatus|null=>status==="READY"?"READY":status==="OCCUPIED"?"OCCUPIED":status==="CLEANING"?"CLEANING":status==="INSPECTION_DUE"?"INSPECTION_DUE":status==="AT_RISK"?"AT_RISK":["BLOCKED","BED_BUG_CONTAINMENT","SPECIAL_HOLD"].includes(status??"")?"BLOCKED":null;

export type MapBedFact={id:string;name:string;occupancy:ReturnType<typeof physicalOccupancyState>;verified:boolean|null};
export function overviewRoomMap(pms:{housekeeping:Array<{roomID:string;roomName:string;roomOccupied:boolean;roomBlocked:boolean;roomCondition:string;occupancyState?:'OCCUPIED'|'VACANT'|'INCOMPLETE'}>}|null,turnoverUnits:CloudbedsWorkItem[],workState:Record<string,CloudbedsWorkState>,roomControls:Record<string,{status?:string}>,blockedUnitIDs:Set<string>,options:{inspectionDay?:{date:string;work:Record<string,CloudbedsWorkState>};houseHoldsUnavailable?:boolean;readinessAvailable?:boolean;verifiedOnly?:boolean;unconfirmedUnitIds?:ReadonlySet<string>;training?:TurnoverTrainingContext|null;trainingUnavailableWorkIds?:ReadonlySet<string>;now?:number}={}){
 const readinessAvailable=options.readinessAvailable!==false;
 const state={roomControls};return apapacho.rooms.map(room=>{
  const units=(pms?.housekeeping??[]).filter(u=>mapCloudbedsUnit(u.roomID,u.roomName).houseRoomId===room.id);
  const unconfirmed=units.some(u=>options.unconfirmedUnitIds?.has(u.roomID));
  const recorded=manualRoomStatus(state.roomControls[room.id]?.status),manual=(options.verifiedOnly&&recorded!=='BLOCKED')||(unconfirmed&&recorded==='READY')?null:recorded;
  const turnover=readinessAvailable?turnoverUnits.filter(i=>i.houseRoomId===room.id):[];
  const occupied=units.filter(u=>physicalOccupancyState(u)==="OCCUPIED").length;
  const incomplete=units.filter(u=>physicalOccupancyState(u)==="INCOMPLETE").length;
  const empty=Math.max(0,units.length-occupied);
  const inventoryBlocks=new Set(units.filter(unit=>unit.roomBlocked).map(unit=>unit.roomID));
  const houseHolds=new Map(units.filter(unit=>blockedUnitIDs.has(unit.roomID)).map(unit=>[unit.roomID,unit]));
  const blocked=inventoryBlocks.size>0||houseHolds.size>0;
  const blockDetails:string[]=[];
  if(inventoryBlocks.size)blockDetails.push(inventoryBlocks.size+' Cloudbeds block'+(inventoryBlocks.size===1?'':'s'));
  if(houseHolds.size&&!options.houseHoldsUnavailable){
   const beds=[...houseHolds.values()].map(unit=>mapCloudbedsUnit(unit.roomID,unit.roomName).bedNumber);
   const names=beds.every((bed):bed is number=>bed!==null)?' · '+(beds.length===1?'Bed ':'Beds ')+beds.sort((a,b)=>a-b).join(', '):'';
   blockDetails.push('House OS hold'+(beds.length===1?'':'s')+names);
  }
  if(recorded==='BLOCKED')blockDetails.push('House OS room hold');
  if(houseHolds.size&&options.houseHoldsUnavailable)blockDetails.push('House OS hold status unavailable');
  const houseBlocked=recorded==='BLOCKED'||units.some(u=>blockedUnitIDs.has(u.roomID));
  const turnoverStates=turnover.map(item=>({item,status:effectiveCloudbedsWorkStatus(item,workState[item.id]?.status??"OPEN",Boolean(item.roomID&&blockedUnitIDs.has(item.roomID)),workState[item.id])}));
  const due=turnoverStates.filter(({status})=>status==="OPEN"||status==="REJECTED").length;
  const cleaning=turnoverStates.filter(({status})=>status==="IN_PROGRESS").length;
  const inspection=turnoverStates.filter(({status})=>status==="SUBMITTED").length;
  const verified=turnoverStates.filter(({status})=>status==="VERIFIED").length;
  let readiness:RoomMapStatus=manual??"UNKNOWN";
  if(!manual&&readinessAvailable){
   if(blocked)readiness="BLOCKED";
   else if(incomplete)readiness="AT_RISK";
   else if(turnoverStates.some(({item,status})=>status==="REJECTED"||["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,status))))readiness="AT_RISK";
   else if(inspection)readiness="INSPECTION_DUE";
   else if(cleaning)readiness="CLEANING";
   else if(due)readiness="TURNOVER_DUE";
   else if(turnover.length&&verified===turnover.length)readiness="READY";
  }
  if(options.verifiedOnly&&readiness==='READY'&&(!turnover.length||turnoverStates.some(({item,status})=>status!=='VERIFIED'||!workState[item.id]?.acceptance||item.roomOccupied||item.roomBlocked||item.workReleased===false||!units.some(u=>u.roomID===item.roomID&&physicalOccupancyState(u)==='VACANT'))))readiness='UNKNOWN';
  if(unconfirmed&&readiness==='READY')readiness='UNKNOWN';
  if(blocked||houseBlocked)readiness='BLOCKED';
  const status:RoomMapStatus=options.verifiedOnly?(blocked||houseBlocked?'BLOCKED':incomplete?'AT_RISK':occupied?'OCCUPIED':units.length?(readiness==='UNKNOWN'?'VACANT':readiness):'UNKNOWN'):manual??(blocked?"BLOCKED":incomplete?"AT_RISK":occupied>0?"OCCUPIED":readiness==="UNKNOWN"&&units.length?"VACANT":readiness);
  const occupancyLabel=units.length?(incomplete?`${incomplete} unit${incomplete===1?"":"s"} need occupancy reconciliation`:`${occupied}/${units.length} occupied`):"occupancy unknown";
  const readinessLabel=readiness==="BLOCKED"?[...blockDetails,'release prohibited'].join(' · '):readiness==="TURNOVER_DUE"?`${due} turnover${due===1?"":"s"} due`:readiness==="CLEANING"?`${cleaning} turnover${cleaning===1?"":"s"} in cleaning`:readiness==="INSPECTION_DUE"?`${inspection} awaiting verification`:readiness==="AT_RISK"?"turnover readiness at risk":readiness==="READY"?`${verified} turnover${verified===1?"":"s"} verified ready`:options.verifiedOnly?`Verified readiness unavailable${readinessAvailable?'':' · dated work unavailable'}`:units.length?(empty?`${empty} empty bed${empty===1?"":"s"} · no turnover due today`:"fully occupied · no turnover due today"):"readiness unknown";
  const at=new Date(options.now??Date.now());
  const pendingTraining=turnoverStates.filter(({item,status})=>['OPEN','IN_PROGRESS','SUBMITTED'].includes(status)&&!options.trainingUnavailableWorkIds?.has(item.id)&&trainingCheckoutBed(item,options.training,at,Boolean(item.roomID&&blockedUnitIDs.has(item.roomID)))).length;
  const trainingHandoff=pendingTraining&&options.training?{context:options.training,count:pendingTraining,normalStatus:status,normalReadiness:readiness,normalReadinessLabel:readinessLabel,canOverride:!blocked&&!houseBlocked&&!incomplete&&recorded!=='AT_RISK'&&!turnoverStates.some(({item,status})=>status==='REJECTED'||!trainingCheckoutBed(item,options.training,at)&&['OVERDUE','CRITICAL','AT_RISK'].includes(workRisk(item,status)))}:undefined;
  // A dated inspection is a saved fact even after check-in removes the bed from the live queue.
  const day=options.inspectionDay;
  const beds:MapBedFact[]=units.map(unit=>{
   const number=mapCloudbedsUnit(unit.roomID,unit.roomName).bedNumber;
   const saved=day?.work['turnover-'+day.date+'-'+unit.roomID]??day?.work['turnover-'+day.date+'-'+unit.roomID+'_prior'];
   const receipt=saved?.status==='VERIFIED'?turnoverAcceptanceRecord(saved.acceptance):null;
   const verifiedAt=Date.parse(receipt?.verifiedAt||'');
   const verified=Number.isFinite(verifiedAt)&&verifiedAt<=(options.now??Date.now())&&operatingDateFor(new Date(verifiedAt))===day?.date;
   return {id:unit.roomID,name:number===null?unit.roomName:'Bed '+number,occupancy:physicalOccupancyState(unit),verified:day?verified:null};
  }).sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}));
  return trainingRoomMapPresentation({room,status,readiness,occupancyLabel,readinessLabel,beds,...(houseBlocked?{houseBlocked:true as const}:{}),...(trainingHandoff?{trainingHandoff}:{})},at.getTime());

 });
}
export type TrainingRoomHandoff={context:TurnoverTrainingContext;count:number;normalStatus:RoomMapStatus;normalReadiness:RoomMapStatus;normalReadinessLabel:string;canOverride:boolean};
export function trainingRoomMapPresentation<T extends {status:RoomMapStatus;readiness:RoomMapStatus;readinessLabel:string;trainingHandoff?:TrainingRoomHandoff}>(row:T,now:number):T{
 const handoff=row.trainingHandoff;if(!handoff)return row;
 const phase=turnoverTrainingPhase(handoff.context,new Date(now));
 const normal={...row,status:handoff.normalStatus,readiness:handoff.normalReadiness,readinessLabel:handoff.normalReadinessLabel};
 if(!phase)return normal;
 const note=phase==='INSPECTION'?`${handoff.count} awaiting inspection · training handoff`:`${handoff.count} turnover · inspection opens 13:30 CDMX`;
 if(!handoff.canOverride)return{...normal,readinessLabel:normal.readinessLabel+' · '+note};
 const readiness:RoomMapStatus=phase==='INSPECTION'?'INSPECTION_DUE':'TURNOVER_DUE';
 return{...normal,readiness,status:normal.status==='OCCUPIED'?'OCCUPIED':readiness,readinessLabel:note};
}

export type RoomMapRow=Omit<ReturnType<typeof overviewRoomMap>[number],'beds'>&{beds?:MapBedFact[]};
export function roomMapConfirmationValid(section:{state:string;asOf:string|null}|undefined,now:number){const age=now-Date.parse(section?.asOf||'');return Boolean(section&&['CURRENT','LAST_CONFIRMED'].includes(section.state)&&Number.isFinite(age)&&age>=0&&age<=CONTROL_CONFIRMATION_MAX_MS);}

/** Fixed property geometry survives unavailable reads; expired occupancy never becomes current. */
export function displayRoomMap(section:{state:string;asOf:string|null;data:RoomMapRow[]|null}|undefined,now:number){
 const usable=roomMapConfirmationValid(section,now);
 return apapacho.rooms.map(room=>{const row=section?.data?.find(r=>r.room.id===room.id);if(usable&&row)return trainingRoomMapPresentation(row,now);
  const held=row?.houseBlocked===true;return{room,status:held?'BLOCKED' as const:'UNKNOWN' as const,readiness:held?'BLOCKED' as const:'UNKNOWN' as const,occupancyLabel:'occupancy unknown',beds:[] as MapBedFact[],readinessLabel:held?'Recorded House hold · release prohibited':'Verified readiness unavailable',...(held?{houseBlocked:true as const}:{})};
 });
}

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
