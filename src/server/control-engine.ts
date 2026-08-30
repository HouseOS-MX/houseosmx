import {getSharedDocument,saveSharedDocument,type StoredUser} from "@/server/house-store";
import {controlItemsFromRuntime,activeControlItems,type ControlItem} from "@/domain/control-item";
import {evaluateEscalation,escalationRank,type ControlAcknowledgement} from "@/domain/escalation";
import type {RuntimeState} from "@/domain/types";

type ControlState={acknowledgements:Record<string,ControlAcknowledgement>};
const normalizeControl=(value:unknown):ControlState=>{if(!value||typeof value!=="object"||Array.isArray(value))return{acknowledgements:{}};const row=value as Record<string,unknown>;const raw=row.acknowledgements&&typeof row.acknowledgements==="object"&&!Array.isArray(row.acknowledgements)?row.acknowledgements as Record<string,ControlAcknowledgement>:{};return{acknowledgements:raw};};

export type ControlQueueItem=ControlItem&{escalation:ReturnType<typeof evaluateEscalation>};
export type ControlQueue={ok:true;asOf:string;houseRevision:number;controlRevision:number;items:ControlQueueItem[];counts:{open:number;critical:number;high:number;escalated:number;unacknowledged:number}};

export async function getControlQueue():Promise<ControlQueue>{
  const [houseDoc,controlDoc]=await Promise.all([getSharedDocument("house"),getSharedDocument("control")]);
  const runtime=(houseDoc?.state||null) as RuntimeState|null;const control=normalizeControl(controlDoc?.state);
  const base=runtime?activeControlItems(controlItemsFromRuntime(runtime)):[];
  const items=base.map(item=>({...item,escalation:evaluateEscalation(item,control.acknowledgements[item.id])})).sort((a,b)=>escalationRank(b.escalation.level)-escalationRank(a.escalation.level)||({CRITICAL:4,HIGH:3,NORMAL:2,LOW:1}[b.priority]-({CRITICAL:4,HIGH:3,NORMAL:2,LOW:1}[a.priority]))||a.deadline.localeCompare(b.deadline));
  return{ok:true,asOf:new Date().toISOString(),houseRevision:houseDoc?.revision||0,controlRevision:controlDoc?.revision||0,items,counts:{open:items.length,critical:items.filter(x=>x.priority==="CRITICAL").length,high:items.filter(x=>x.priority==="HIGH").length,escalated:items.filter(x=>x.escalation.level!=="NONE").length,unacknowledged:items.filter(x=>x.escalation.level!=="NONE"&&!x.escalation.acknowledged).length}};
}

export async function acknowledgeControl(controlId:string,user:StoredUser,note?:string){
  if(!controlId.trim())throw new Error("controlId is required.");
  for(let attempt=0;attempt<2;attempt++){
    const current=await getSharedDocument("control");const state=normalizeControl(current?.state);const ack:ControlAcknowledgement={controlId,acknowledgedAt:new Date().toISOString(),acknowledgedBy:user.displayName,note:note?.trim()||undefined};
    const next={acknowledgements:{...state.acknowledgements,[controlId]:ack}};const saved=await saveSharedDocument("control",next,current?.revision||0,user.displayName);if(saved.ok)return ack;
  }
  throw new Error("Control acknowledgement changed on another device. Try again.");
}
