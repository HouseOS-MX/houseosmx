import type {RequirementLifecycleControl} from "@/domain/requirement-lifecycle";
import {emptyRequirementLifecycle} from "@/domain/requirement-lifecycle";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";

const SCOPE="requirement-lifecycle-v1";
type State={controls:Record<string,RequirementLifecycleControl>};
const normalize=(value:unknown):State=>{if(!value||typeof value!=="object"||Array.isArray(value))return{controls:{}};const row=value as Record<string,unknown>;return{controls:row.controls&&typeof row.controls==="object"&&!Array.isArray(row.controls)?row.controls as Record<string,RequirementLifecycleControl>: {}};};

export async function listRequirementLifecycleControls(){const doc=await getSharedDocument(SCOPE);return normalize(doc?.state).controls;}
export async function getRequirementLifecycleControl(requirementId:string){return (await listRequirementLifecycleControls())[requirementId]||null;}

export async function updateRequirementLifecycleControl(requirementId:string,updatedBy:string,updater:(current:RequirementLifecycleControl)=>RequirementLifecycleControl){
  for(let attempt=0;attempt<5;attempt++){
    const doc=await getSharedDocument(SCOPE),state=normalize(doc?.state),current=state.controls[requirementId]||emptyRequirementLifecycle(requirementId),next=updater(current);
    if(JSON.stringify(next)===JSON.stringify(current))return{control:current,changed:false as const,revision:doc?.revision||0};
    const saved=await saveSharedDocument(SCOPE,{controls:{...state.controls,[requirementId]:next}},doc?.revision||0,updatedBy);
    if(saved.ok)return{control:next,changed:true as const,revision:saved.document.revision};
  }
  throw new Error("Requirement lifecycle changed concurrently and could not be updated.");
}
