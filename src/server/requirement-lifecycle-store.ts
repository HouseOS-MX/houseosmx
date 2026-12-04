import type {RequirementLifecycleControl} from "@/domain/requirement-lifecycle";
import {emptyRequirementLifecycle} from "@/domain/requirement-lifecycle";
import {getSharedDocument,saveSharedDocument,type SharedDocument} from "@/server/house-store";

export const REQUIREMENT_LIFECYCLE_SCOPE="requirement-lifecycle-v1";
const SCOPE=REQUIREMENT_LIFECYCLE_SCOPE;
type State={controls:Record<string,RequirementLifecycleControl>};
const normalize=(value:unknown):State=>{if(!value||typeof value!=="object"||Array.isArray(value))return{controls:{}};const row=value as Record<string,unknown>;return{controls:row.controls&&typeof row.controls==="object"&&!Array.isArray(row.controls)?row.controls as Record<string,RequirementLifecycleControl>: {}};};
export const controlsFromLifecycleDocument=(document:SharedDocument|null)=>normalize(document?.state).controls;

export async function listRequirementLifecycleControls(options:{requireDocument?:boolean}={}){
 const doc=await getSharedDocument(SCOPE),state=doc?.state;
 if(options.requireDocument&&(!state||typeof state!=='object'||Array.isArray(state)||!('controls' in state)||!state.controls||typeof state.controls!=='object'||Array.isArray(state.controls)))throw Error('Canonical Requirement lifecycle controls are unavailable.');
 return normalize(state).controls;
}
export async function getRequirementLifecycleControl(requirementId:string){return (await listRequirementLifecycleControls())[requirementId]||null;}

type SavedAudit = Parameters<typeof import("./binding-store").appendOperationalEventOnce>[0];
type OperationReceipt={fingerprint:string;audit:SavedAudit|null};
type Operation={key:string;fingerprint:string;audit:(before:RequirementLifecycleControl,after:RequirementLifecycleControl)=>SavedAudit};

export async function updateRequirementLifecycleControl(requirementId:string,updatedBy:string,updater:(current:RequirementLifecycleControl)=>RequirementLifecycleControl,initialDocument?:SharedDocument|null,operation?:Operation){
  for(let attempt=0;attempt<5;attempt++){
    // A request-local snapshot is only a CAS seed. Every conflict reloads canonical state.
    const doc=attempt===0&&initialDocument!==undefined?initialDocument:await getSharedDocument(SCOPE),state=normalize(doc?.state),current=state.controls[requirementId]||emptyRequirementLifecycle(requirementId);
    const original=doc?.state as {operationReceipts?:Record<string,OperationReceipt>}|undefined;
    const receipts=original?.operationReceipts||{};
    const prior=operation&&receipts[operation.key];
    if(prior){
      if(prior.fingerprint!==operation!.fingerprint)throw Error("This submission was already used with different details.");
      return {control:current,previousControl:current,document:doc,changed:false,revision:doc?.revision||0,audit:prior.audit};
    }
    const next=updater(current),changed=JSON.stringify(next)!==JSON.stringify(current);
    if(!changed&&!operation)return{control:current,previousControl:current,document:doc,changed:false,revision:doc?.revision||0};
    const audit=operation&&changed?operation.audit(current,next):null;
    const updated={...original,controls:{...state.controls,[requirementId]:next},...(operation?{operationReceipts:{...receipts,[operation.key]:{fingerprint:operation.fingerprint,audit}}}:{})};
    const saved=await saveSharedDocument(SCOPE,updated,doc?.revision||0,updatedBy);
    if(saved.ok)return{control:next,previousControl:current,document:saved.document,changed,revision:saved.document.revision,audit};
  }
  throw new Error("Requirement lifecycle changed concurrently and could not be updated.");
}

/** Keep the small replay receipt once the independent audit row has been confirmed. */
export async function finishLifecycleAudit(document:SharedDocument|null,key:string,actor:string){
  let current=document;
  for(let attempt=0;attempt<3&&current;attempt++){
    const state=current.state as {controls:State["controls"];operationReceipts?:Record<string,OperationReceipt>};
    const receipt=state.operationReceipts?.[key];
    if(!receipt?.audit)return;
    const saved=await saveSharedDocument(SCOPE,{...state,operationReceipts:{...state.operationReceipts,[key]:{fingerprint:receipt.fingerprint,audit:null}}},current.revision,actor);
    if(saved.ok)return;
    current=await getSharedDocument(SCOPE);
  }
  // Another request may still replay the outbox. The immutable audit ID remains the same.
}
