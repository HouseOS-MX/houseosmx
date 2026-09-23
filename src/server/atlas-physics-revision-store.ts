import {emptyAtlasPhysicsRevisionLedger,type AtlasPhysicsRevisionLedger} from '@/domain/atlas-physics-revision';
import {getSharedDocument,saveSharedDocument} from '@/server/house-store';

const SCOPE='atlas-physics-revisions-v1';
const normalize=(value:unknown):AtlasPhysicsRevisionLedger=>{
 if(!value||typeof value!=='object'||Array.isArray(value))return emptyAtlasPhysicsRevisionLedger();
 const row=value as Partial<AtlasPhysicsRevisionLedger>;
 return row.schemaVersion===1&&Array.isArray(row.drafts)?structuredClone(row as AtlasPhysicsRevisionLedger):emptyAtlasPhysicsRevisionLedger();
};
export async function readAtlasPhysicsRevisionLedger(){const document=await getSharedDocument(SCOPE);return{state:normalize(document?.state),revision:document?.revision||0};}
export async function transactAtlasPhysicsRevisionLedger(updatedBy:string,update:(state:AtlasPhysicsRevisionLedger)=>AtlasPhysicsRevisionLedger){
 for(let attempt=0;attempt<6;attempt++){
  const current=await readAtlasPhysicsRevisionLedger(),next=update(structuredClone(current.state));
  if(JSON.stringify(next)===JSON.stringify(current.state))return{state:current.state,revision:current.revision,changed:false as const};
  const saved=await saveSharedDocument(SCOPE,{...next,drafts:next.drafts.slice(0,1000)},current.revision,updatedBy);
  if(saved.ok)return{state:next,revision:saved.document.revision,changed:true as const};
 }
 throw new Error('Atlas Physics revision state changed concurrently and could not be updated.');
}
