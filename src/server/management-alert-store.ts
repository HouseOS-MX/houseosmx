import {randomUUID} from "node:crypto";
import type {ManagementAlertCandidate} from "@/domain/management-alert";
import {appendAuditLedger} from "@/server/audit-ledger";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";
import type {WhatsappStatusUpdate} from "@/server/whatsapp-cloud";

const SCOPE="management-alert-delivery-v1";
export type AlertDelivery={recipientId:string;status:"QUEUED"|"ACCEPTED"|"SENT"|"DELIVERED"|"READ"|"FAILED";messageId:string|null;updatedAt:string;errorCode:string|null};
export type StoredManagementAlert={id:string;candidate:ManagementAlertCandidate;createdAt:string;status:"QUEUED"|"PARTIAL"|"SENT"|"FAILED";deliveries:AlertDelivery[]};
type AlertState={alerts:StoredManagementAlert[]};
const normalize=(value:unknown):AlertState=>{const row=value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};return{alerts:Array.isArray(row.alerts)?row.alerts as StoredManagementAlert[]:[]}};

async function mutate(updater:(state:AlertState)=>AlertState,actor:string){for(let attempt=0;attempt<5;attempt++){const doc=await getSharedDocument(SCOPE),state=normalize(doc?.state),next=updater(state),saved=await saveSharedDocument(SCOPE,next,doc?.revision||0,actor);if(saved.ok)return next;}throw new Error("Management alert state changed concurrently.")}

export async function queueManagementAlert(candidate:ManagementAlertCandidate,recipientIds:string[],cooldownMinutes:number):Promise<StoredManagementAlert|null>{
  const now=new Date(),createdAt=now.toISOString(),cutoff=now.getTime()-cooldownMinutes*60_000,id=`MA-${randomUUID()}`;
  const newAlert:StoredManagementAlert={id,candidate,createdAt,status:"QUEUED",deliveries:recipientIds.map(recipientId=>({recipientId,status:"QUEUED",messageId:null,updatedAt:createdAt,errorCode:null}))};
  const next=await mutate(state=>{const duplicate=state.alerts.find(row=>row.candidate.ruleId===candidate.ruleId&&row.candidate.fingerprint===candidate.fingerprint&&Date.parse(row.createdAt)>=cutoff);if(duplicate)return state;return{alerts:[newAlert,...state.alerts].slice(0,2000)}},"SYSTEM · management alerts");
  const selected=next.alerts.find(row=>row.id===id)??next.alerts.find(row=>row.candidate.ruleId===candidate.ruleId&&row.candidate.fingerprint===candidate.fingerprint&&Date.parse(row.createdAt)>=cutoff&&row.deliveries.some(delivery=>delivery.status==="FAILED"||delivery.status==="QUEUED"))??null;
  if(selected)await appendAuditLedger({actor:"SYSTEM · management alerts",action:selected.id===id?"MANAGEMENT_ALERT_QUEUED":"MANAGEMENT_ALERT_RETRY_QUEUED",scope:SCOPE,target:selected.id,changedKeys:["status","deliveries"],source:"SYSTEM",beforeRevision:null,afterRevision:null,note:`${candidate.ruleId} · ${candidate.severity} · ${recipientIds.length} individual recipient(s)`});
  return selected;
}

export async function recordManagementAlertDispatch(alertId:string,recipientId:string,result:{messageId?:string;errorCode?:string}){
  const at=new Date().toISOString();let final:StoredManagementAlert|null=null;
  await mutate(state=>({alerts:state.alerts.map(alert=>{
    if(alert.id!==alertId)return alert;
    const deliveries=alert.deliveries.map(row=>row.recipientId===recipientId?{...row,status:result.messageId?"ACCEPTED":"FAILED",messageId:result.messageId||null,errorCode:result.errorCode||null,updatedAt:at} as AlertDelivery:row);
    const accepted=deliveries.filter(row=>row.status!=="FAILED"&&row.status!=="QUEUED").length,failed=deliveries.filter(row=>row.status==="FAILED").length;
    const next:StoredManagementAlert={...alert,deliveries,status:accepted===deliveries.length?"SENT":failed===deliveries.length?"FAILED":"PARTIAL"};final=next;return next;
  })}),"SYSTEM · WhatsApp dispatch");
  if(final)await appendAuditLedger({actor:"SYSTEM · WhatsApp dispatch",action:result.messageId?"WHATSAPP_ALERT_ACCEPTED":"WHATSAPP_ALERT_FAILED",scope:SCOPE,target:alertId,changedKeys:["status","deliveries"],source:"SYSTEM",beforeRevision:null,afterRevision:null,note:`Recipient ${recipientId} · ${result.messageId?"Meta message ID recorded":`failure ${result.errorCode||"unknown"}`}`});
  return final;
}

export async function applyWhatsappStatusUpdates(updates:WhatsappStatusUpdate[]){
  if(!updates.length)return{updated:0};const at=new Date().toISOString();let count=0;
  await mutate(state=>({alerts:state.alerts.map(alert=>({...alert,deliveries:alert.deliveries.map(delivery=>{const update=updates.find(row=>row.messageId===delivery.messageId);if(!update)return delivery;count++;const accepted=["SENT","DELIVERED","READ","FAILED"].includes(update.status)?update.status as AlertDelivery["status"]:"ACCEPTED";return{...delivery,status:accepted,updatedAt:update.timestamp&&/^\d+$/.test(update.timestamp)?new Date(Number(update.timestamp)*1000).toISOString():at,errorCode:update.errorCode}})}))}),"SYSTEM · WhatsApp webhook");
  if(count)await appendAuditLedger({actor:"SYSTEM · WhatsApp webhook",action:"WHATSAPP_DELIVERY_STATUS_UPDATED",scope:SCOPE,target:"delivery-status",changedKeys:["deliveries"],source:"SYSTEM",beforeRevision:null,afterRevision:null,note:`${count} delivery status update(s) authenticated and recorded.`});
  return{updated:count};
}

export async function readManagementAlerts(limit=100){const doc=await getSharedDocument(SCOPE);return{ok:true,revision:doc?.revision||0,alerts:normalize(doc?.state).alerts.slice(0,Math.max(1,Math.min(500,limit)))}}
