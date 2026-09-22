import {randomUUID} from 'node:crypto';
import type {StoredUser} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {addSyntheticAtlasTarget,approveAtlasAction,atlasActionFingerprint,createAtlasActionProposal,createSyntheticAtlasTarget,declineAtlasAction,executeAtlasAction,verifyAtlasAction,type AtlasActionActor,type AtlasActionResult,type AtlasVerificationResult} from '@/domain/atlas-action';
import {validateAtlasReasoningContract} from '@/domain/atlas-reasoning-contract';
import type {AtlasModelBackedResponse} from '@/domain/atlas-model';
import type {AtlasShadowResponse} from '@/domain/atlas-shadow';
import {assertAtlasActionEnvironment} from '@/server/atlas-action-environment';
import {readAtlasActionState,transactAtlasActionState} from '@/server/atlas-action-store';

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
export async function atlasActionActor(user:StoredUser):Promise<AtlasActionActor>{
 const profile=await resolvedAccessProfileForUser(user);if(!profile)throw new Error('House OS access profile is unavailable.');
 return{id:user.id,name:user.displayName,position:user.role as AtlasActionActor['position'],profile,atlasEnabled:true};
}

export async function listAtlasActions(){assertAtlasActionEnvironment();return(await readAtlasActionState()).state.proposals.filter(row=>row.propertyId===PROPERTY_ID);}

export async function proposeAtlasAction(user:StoredUser,input:{response:AtlasModelBackedResponse;targetId:string}){
 assertAtlasActionEnvironment();const actor=await atlasActionActor(user),baseline={...input.response,schemaVersion:1,mode:'LIVE_SHADOW'} as unknown as AtlasShadowResponse,contract=validateAtlasReasoningContract(input.response.reasoningContract,baseline),now=new Date(),expiresAt=new Date(now.getTime()+30*60_000).toISOString(),verificationDueAt=new Date(now.getTime()+2*60*60_000).toISOString();let result:AtlasActionResult|null=null;
 const saved=await transactAtlasActionState(user.displayName,state=>{
  const seeded=addSyntheticAtlasTarget(state,createSyntheticAtlasTarget(input.targetId,now.toISOString()));
  result=createAtlasActionProposal(seeded,{id:randomUUID(),propertyId:PROPERTY_ID,contract,contractFingerprint:atlasActionFingerprint(contract),targetId:input.targetId,requester:actor,now:now.toISOString(),expiresAt,verificationDueAt});
  return result.state;
 });
 if(!result)throw new Error('Action proposal was not evaluated.');return{result:result as AtlasActionResult,revision:saved.revision};
}

export async function decideAtlasAction(user:StoredUser,input:{id:string;action:'APPROVE'|'DECLINE'|'EXECUTE'|'VERIFY';explicitConfirmation?:boolean;reason?:string;verificationResult?:AtlasVerificationResult;note?:string}){
 assertAtlasActionEnvironment();const actor=await atlasActionActor(user),now=new Date().toISOString();let result:AtlasActionResult|null=null;
 const saved=await transactAtlasActionState(user.displayName,state=>{
  result=input.action==='APPROVE'?approveAtlasAction(state,input.id,actor,now,input.explicitConfirmation===true):input.action==='DECLINE'?declineAtlasAction(state,input.id,actor,now,input.reason||''):input.action==='EXECUTE'?executeAtlasAction(state,input.id,{executor:{id:user.id,name:user.displayName},currentApprover:actor,now}):verifyAtlasAction(state,input.id,actor,now,input.verificationResult as AtlasVerificationResult,input.note);
  return result.state;
 });
 if(!result)throw new Error('Action command was not evaluated.');return{result:result as AtlasActionResult,revision:saved.revision};
}
