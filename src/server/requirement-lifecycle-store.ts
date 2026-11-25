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

export async function updateRequirementLifecycleControl(requirementId:string,updatedBy:string,updater:(current:RequirementLifecycleControl)=>RequirementLifecycleControl,initialDocument?:SharedDocument|null){
  for(let attempt=0;attempt<5;attempt++){
    // A request-local snapshot is only a CAS seed. Every conflict reloads canonical state.
    const doc=attempt===0&&initialDocument!==undefined?initialDocument:await getSharedDocument(SCOPE),state=normalize(doc?.state),current=state.controls[requirementId]||emptyRequirementLifecycle(requirementId),next=updater(current);
    if(JSON.stringify(next)===JSON.stringify(current))return{control:current,previousControl:current,document:doc,changed:false as const,revision:doc?.revision||0};
    const saved=await saveSharedDocument(SCOPE,{controls:{...state.controls,[requirementId]:next}},doc?.revision||0,updatedBy);
    if(saved.ok)return{control:next,previousControl:current,document:saved.document,changed:true as const,revision:saved.document.revision};
  }
  throw new Error("Requirement lifecycle changed concurrently and could not be updated.");
}
