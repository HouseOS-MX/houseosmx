import {randomUUID} from 'node:crypto';
import type {StoredUser} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {addSyntheticAtlasTarget,approveAtlasAction,atlasActionFingerprint,createAtlasActionProposal,createSyntheticAtlasTarget,declineAtlasAction,executeAtlasAction,verifyAtlasAction,type AtlasActionActor,type AtlasActionProposal,type AtlasActionResult,type AtlasVerificationResult} from '@/domain/atlas-action';
import {validateAtlasReasoningContract} from '@/domain/atlas-reasoning-contract';
import type {AtlasModelBackedResponse} from '@/domain/atlas-model';
import type {AtlasShadowResponse} from '@/domain/atlas-shadow';
import {assertAtlasActionEnvironment} from '@/server/atlas-action-environment';
import {readAtlasActionState,transactAtlasActionState} from '@/server/atlas-action-store';
import {isAcceptanceOwner} from '@/server/acceptance-auth';
import {ensureAtlasVerificationForProposal} from '@/server/atlas-verification-service';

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

export async function decideAtlasAction(user:StoredUser,input:{id:string;action:'APPROVE'|'DECLINE'|'EXECUTE'|'VERIFY';explicitConfirmation?:boolean;reason?:string;verificationResult?:AtlasVerificationResult;note?:string;executionMode?:'SUCCESS'|'FAIL'|'UNKNOWN'}){
 assertAtlasActionEnvironment();const actor=await atlasActionActor(user),now=new Date().toISOString();let result:AtlasActionResult|null=null;
 if(input.executionMode&&!isAcceptanceOwner(user))throw new Error('Synthetic execution modes are available only to the isolated acceptance Owner.');
 const saved=await transactAtlasActionState(user.displayName,state=>{
  result=input.action==='APPROVE'?approveAtlasAction(state,input.id,actor,now,input.explicitConfirmation===true):input.action==='DECLINE'?declineAtlasAction(state,input.id,actor,now,input.reason||''):input.action==='EXECUTE'?executeAtlasAction(state,input.id,{executor:{id:user.id,name:user.displayName},currentApprover:actor,now,mode:input.executionMode}):verifyAtlasAction(state,input.id,actor,now,input.verificationResult as AtlasVerificationResult,input.note);
  return result.state;
 });
 if(!result)throw new Error('Action command was not evaluated.');const evaluated=result as AtlasActionResult;
 if(input.action==='EXECUTE'&&evaluated.ok&&evaluated.proposal.execution.status==='SUCCEEDED')await ensureAtlasVerificationForProposal(user,evaluated.proposal.id,now);
 return{result:evaluated,revision:saved.revision};
}

export async function alterAtlasAcceptanceFixture(user:StoredUser,input:{id:string;action:'MUTATE_TARGET'|'EXPIRE'}){
 assertAtlasActionEnvironment();if(!isAcceptanceOwner(user))throw new Error('Synthetic fixture controls are available only to the isolated acceptance Owner.');const now=new Date().toISOString();let proposal:AtlasActionProposal|null=null;
 const saved=await transactAtlasActionState(user.displayName,state=>{
  const current=state.proposals.find(row=>row.id===input.id);if(!current)throw new Error('Action proposal not found.');proposal=structuredClone(current);
  if(input.action==='EXPIRE'){const expired={...current,expiresAt:new Date(Date.now()-1_000).toISOString()};proposal=structuredClone(expired);return{...state,proposals:state.proposals.map(row=>row.id===expired.id?expired:row)}}
  const target=state.targets.find(row=>row.id===current.target.id&&row.kind==='SYNTHETIC_ACCEPTANCE_FIXTURE');if(!target)throw new Error('Synthetic action target not found.');const changed={...target,version:target.version+1,state:'ACCEPTANCE_CONCURRENT_CHANGE',updatedAt:now};return{...state,targets:state.targets.map(row=>row.id===changed.id?changed:row)};
 });
 return{proposal:proposal!,revision:saved.revision};
}
