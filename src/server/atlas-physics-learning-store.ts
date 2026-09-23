import {emptyAtlasPhysicsLearningState,type AtlasPhysicsLearningState} from '@/domain/atlas-physics-learning';
import {getSharedDocument,saveSharedDocument} from '@/server/house-store';

const SCOPE='atlas-physics-learning-v1';
const normalize=(value:unknown):AtlasPhysicsLearningState=>{
 if(!value||typeof value!=='object'||Array.isArray(value))return emptyAtlasPhysicsLearningState();
 const row=value as Partial<AtlasPhysicsLearningState>;
 return row.schemaVersion===1&&Array.isArray(row.records)&&Array.isArray(row.candidates)?structuredClone(row as AtlasPhysicsLearningState):emptyAtlasPhysicsLearningState();
};

export async function readAtlasPhysicsLearningState(){const document=await getSharedDocument(SCOPE);return{state:normalize(document?.state),revision:document?.revision||0};}
export async function transactAtlasPhysicsLearningState(updatedBy:string,update:(state:AtlasPhysicsLearningState)=>AtlasPhysicsLearningState){
 for(let attempt=0;attempt<6;attempt++){
  const current=await readAtlasPhysicsLearningState(),next=update(structuredClone(current.state));
  if(JSON.stringify(next)===JSON.stringify(current.state))return{state:current.state,revision:current.revision,changed:false as const};
  const bounded={...next,records:next.records.slice(0,5000),candidates:next.candidates.slice(0,1000)};
  const saved=await saveSharedDocument(SCOPE,bounded,current.revision,updatedBy);
  if(saved.ok)return{state:bounded,revision:saved.document.revision,changed:true as const};
 }
 throw new Error('Atlas Physics learning state changed concurrently and could not be updated.');
}
