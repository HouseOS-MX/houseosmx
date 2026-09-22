import {emptyAtlasActionState,type AtlasActionState} from '@/domain/atlas-action';
import {getSharedDocument,saveSharedDocument} from '@/server/house-store';

const SCOPE='atlas-actions-v1';
const normalize=(value:unknown):AtlasActionState=>{
 if(!value||typeof value!=='object'||Array.isArray(value))return emptyAtlasActionState();
 const row=value as Partial<AtlasActionState>;
 return row.schemaVersion===1&&Array.isArray(row.proposals)&&Array.isArray(row.targets)?structuredClone(row as AtlasActionState):emptyAtlasActionState();
};

export async function readAtlasActionState(){const doc=await getSharedDocument(SCOPE);return{state:normalize(doc?.state),revision:doc?.revision||0};}

export async function transactAtlasActionState(updatedBy:string,update:(state:AtlasActionState)=>AtlasActionState){
 for(let attempt=0;attempt<6;attempt++){
  const current=await readAtlasActionState(),next=update(structuredClone(current.state));
  if(JSON.stringify(next)===JSON.stringify(current.state))return{state:current.state,revision:current.revision,changed:false as const};
  const bounded={...next,proposals:next.proposals.slice(0,2000),targets:next.targets.slice(0,500)};
  const saved=await saveSharedDocument(SCOPE,bounded,current.revision,updatedBy);
  if(saved.ok)return{state:bounded,revision:saved.document.revision,changed:true as const};
 }
 throw new Error('Atlas action state changed concurrently and could not be updated.');
}

