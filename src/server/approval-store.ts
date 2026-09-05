import type {Approval} from "@/domain/approval";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";

const SCOPE="approvals-v1";
type ApprovalState={approvals:Approval[]};

const normalize=(value:unknown):ApprovalState=>{
  if(!value||typeof value!=="object"||Array.isArray(value))return{approvals:[]};
  const row=value as Record<string,unknown>;
  return{approvals:Array.isArray(row.approvals)?row.approvals as Approval[]:[]};
};

export async function listApprovals(){const doc=await getSharedDocument(SCOPE);return normalize(doc?.state).approvals;}
export async function getApproval(id:string){return (await listApprovals()).find(row=>row.id===id)||null;}

export async function createApprovalRecord(approval:Approval,updatedBy:string){
  for(let attempt=0;attempt<5;attempt++){
    const doc=await getSharedDocument(SCOPE);const state=normalize(doc?.state);
    const existing=state.approvals.find(row=>row.dedupeKey===approval.dedupeKey);
    if(existing)return{approval:existing,created:false as const,revision:doc?.revision||0};
    const next={approvals:[approval,...state.approvals].slice(0,2000)};
    const saved=await saveSharedDocument(SCOPE,next,doc?.revision||0,updatedBy);
    if(saved.ok)return{approval,created:true as const,revision:saved.document.revision};
  }
  throw new Error("Approval store changed concurrently and could not create the approval.");
}

export async function updateApprovalRecord(id:string,updatedBy:string,updater:(current:Approval)=>Approval){
  for(let attempt=0;attempt<5;attempt++){
    const doc=await getSharedDocument(SCOPE);const state=normalize(doc?.state);const current=state.approvals.find(row=>row.id===id);
    if(!current)return null;
    const nextApproval=updater(current);
    if(JSON.stringify(nextApproval)===JSON.stringify(current))return{approval:current,changed:false as const,revision:doc?.revision||0};
    const next={approvals:state.approvals.map(row=>row.id===id?nextApproval:row)};
    const saved=await saveSharedDocument(SCOPE,next,doc?.revision||0,updatedBy);
    if(saved.ok)return{approval:nextApproval,changed:true as const,revision:saved.document.revision};
  }
  throw new Error("Approval store changed concurrently and could not update the approval.");
}
