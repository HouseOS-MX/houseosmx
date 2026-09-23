import {randomUUID} from 'node:crypto';
import type {StoredUser} from '@/server/house-store';
import {createAtlasAutomationPolicy,executeEligibleAtlasAutomation,recordAtlasAutomationOutcome,refreshExpiredAtlasAutomationPolicies,transitionAtlasAutomationPolicy,type AtlasAutomationResult} from '@/domain/atlas-automation';
import {assertAtlasActionEnvironment} from '@/server/atlas-action-environment';
import {atlasActionActor} from '@/server/atlas-action-service';
import {readAtlasActionState,transactAtlasActionState} from '@/server/atlas-action-store';
import {readAtlasAutomationState,transactAtlasAutomationState} from '@/server/atlas-automation-store';
import {ensureAtlasVerificationForProposal} from '@/server/atlas-verification-service';

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
export const atlasAutomationEnabled=()=>process.env.AUTOMATION_ENABLED==='true';
export async function listAtlasAutomation(){assertAtlasActionEnvironment();const now=new Date().toISOString(),current=await transactAtlasAutomationState('House OS Automation',state=>refreshExpiredAtlasAutomationPolicies(state,now));return{...current,globalEnabled:atlasAutomationEnabled()};}
export async function createDefaultAtlasAutomationPolicy(user:StoredUser){
 assertAtlasActionEnvironment();const actor=await atlasActionActor(user),now=new Date(),expiresAt=new Date(now.getTime()+24*60*60_000).toISOString();let result:AtlasAutomationResult|null=null;
 const saved=await transactAtlasAutomationState(user.displayName,state=>{result=createAtlasAutomationPolicy(state,{id:`phase14-policy:${randomUUID()}`,name:'Phase 14 limited synthetic automation',propertyIds:[PROPERTY_ID],expiresAt,now:now.toISOString(),actor});return result.state});
 return{result:result!,revision:saved.revision,globalEnabled:atlasAutomationEnabled()};
}
export async function commandAtlasAutomationPolicy(user:StoredUser,input:{id:string;action:'APPROVE'|'ENABLE'|'SUSPEND'|'DISABLE';reason?:string}){
 assertAtlasActionEnvironment();const actor=await atlasActionActor(user),now=new Date().toISOString();let result:AtlasAutomationResult|null=null;
 const saved=await transactAtlasAutomationState(user.displayName,state=>{result=transitionAtlasAutomationPolicy(state,input.id,input.action,actor,'HUMAN',now,input.reason);return result.state});return{result:result!,revision:saved.revision,globalEnabled:atlasAutomationEnabled()};
}
export async function runAtlasAutomation(user:StoredUser,input:{policyId:string;proposalId:string;mode?:'SUCCESS'|'FAIL'|'UNKNOWN'}){
 assertAtlasActionEnvironment();const now=new Date().toISOString(),automation=(await readAtlasAutomationState()).state;let result:AtlasAutomationResult|null=null;
 const actionSaved=await transactAtlasActionState(user.displayName,actionState=>{result=executeEligibleAtlasAutomation(automation,actionState,{policyId:input.policyId,proposalId:input.proposalId,now,globalEnabled:atlasAutomationEnabled(),mode:input.mode});return result.actionState||actionState});
 if(!result)throw new Error('Automation was not evaluated.');const evaluated=result as AtlasAutomationResult;
 const automationSaved=await transactAtlasAutomationState(user.displayName,state=>evaluated.state.schemaVersion===state.schemaVersion?evaluated.state:state);
 if(evaluated.ok&&evaluated.actionResult?.ok&&evaluated.actionResult.proposal.execution.status==='SUCCEEDED')await ensureAtlasVerificationForProposal(user,evaluated.actionResult.proposal.id,now);
 return{result:evaluated,actionRevision:actionSaved.revision,automationRevision:automationSaved.revision,globalEnabled:atlasAutomationEnabled()};
}
export async function applyAtlasAutomationVerificationOutcome(user:StoredUser,input:{proposalId:string;verificationId:string;classification:string;at:string}){
 let result:AtlasAutomationResult|null=null;const saved=await transactAtlasAutomationState(user.displayName,state=>{result=recordAtlasAutomationOutcome(state,input);return result.ok?result.state:state});return{result:result!,revision:saved.revision};
}
