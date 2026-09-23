import {emptyAtlasVerificationState,type AtlasVerificationState} from '@/domain/atlas-verification';
import {getSharedDocument,saveSharedDocument} from '@/server/house-store';

const SCOPE='atlas-verifications-v1';
const normalize=(value:unknown):AtlasVerificationState=>{
 if(!value||typeof value!=='object'||Array.isArray(value))return emptyAtlasVerificationState();
 const row=value as Partial<AtlasVerificationState>;
 return row.schemaVersion===1&&Array.isArray(row.records)?structuredClone(row as AtlasVerificationState):emptyAtlasVerificationState();
};

export async function readAtlasVerificationState(){const doc=await getSharedDocument(SCOPE);return{state:normalize(doc?.state),revision:doc?.revision||0};}

export async function transactAtlasVerificationState(updatedBy:string,update:(state:AtlasVerificationState)=>AtlasVerificationState){
 for(let attempt=0;attempt<6;attempt++){
  const current=await readAtlasVerificationState(),next=update(structuredClone(current.state));
  if(JSON.stringify(next)===JSON.stringify(current.state))return{state:current.state,revision:current.revision,changed:false as const};
  const bounded={...next,records:next.records.slice(0,2000)};
  const saved=await saveSharedDocument(SCOPE,bounded,current.revision,updatedBy);
  if(saved.ok)return{state:bounded,revision:saved.document.revision,changed:true as const};
 }
 throw new Error('Atlas verification state changed concurrently and could not be updated.');
}
