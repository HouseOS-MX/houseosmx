import {emptyAtlasAutomationState,type AtlasAutomationState} from '@/domain/atlas-automation';
import {getSharedDocument,saveSharedDocument} from '@/server/house-store';

const SCOPE='atlas-automation-v1';
const normalize=(value:unknown):AtlasAutomationState=>{
 if(!value||typeof value!=='object'||Array.isArray(value))return emptyAtlasAutomationState();
 const row=value as Partial<AtlasAutomationState>;
 return row.schemaVersion===1&&Array.isArray(row.policies)&&Array.isArray(row.decisions)&&Array.isArray(row.outcomes)?structuredClone(row as AtlasAutomationState):emptyAtlasAutomationState();
};
export async function readAtlasAutomationState(){const doc=await getSharedDocument(SCOPE);return{state:normalize(doc?.state),revision:doc?.revision||0};}
export async function transactAtlasAutomationState(updatedBy:string,update:(state:AtlasAutomationState)=>AtlasAutomationState){
 for(let attempt=0;attempt<6;attempt++){
  const current=await readAtlasAutomationState(),next=update(structuredClone(current.state));
  if(JSON.stringify(next)===JSON.stringify(current.state))return{state:current.state,revision:current.revision,changed:false as const};
  const bounded={...next,policies:next.policies.slice(0,100),decisions:next.decisions.slice(0,5000),outcomes:next.outcomes.slice(0,5000)};
  const saved=await saveSharedDocument(SCOPE,bounded,current.revision,updatedBy);if(saved.ok)return{state:bounded,revision:saved.document.revision,changed:true as const};
 }
 throw new Error('Atlas automation state changed concurrently and could not be updated.');
}
