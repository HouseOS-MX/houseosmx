import {randomUUID} from 'node:crypto';
import type {StoredUser} from '@/server/house-store';
import {createAtlasVerificationObligation,recordHumanAtlasVerification,refreshAtlasVerification,verifyAtlasOutcome,type AtlasBaselineEvidence,type AtlasPostActionEvidence,type AtlasVerificationOutcome,type AtlasVerificationResult} from '@/domain/atlas-verification';
import type {AtlasSyntheticTarget} from '@/domain/atlas-action';
import {assertAtlasActionEnvironment} from '@/server/atlas-action-environment';
import {readAtlasActionState} from '@/server/atlas-action-store';
import {readAtlasVerificationState,transactAtlasVerificationState} from '@/server/atlas-verification-store';
import {isAcceptanceOwner} from '@/server/acceptance-auth';

export const ATLAS_VERIFICATION_FIXTURES=['EXPECTED','PARTIAL','NO_CHANGE','CONTRARY','UNAVAILABLE','INSUFFICIENT','STALE','CONFLICTING'] as const;
export type AtlasVerificationFixture=typeof ATLAS_VERIFICATION_FIXTURES[number];
const comparison:Record<AtlasVerificationFixture,AtlasPostActionEvidence['comparison']>={EXPECTED:'MATCHES_EXPECTATION',PARTIAL:'PARTIAL_MATCH',NO_CHANGE:'NO_CHANGE',CONTRARY:'OPPOSES_EXPECTATION',UNAVAILABLE:'UNAVAILABLE',INSUFFICIENT:'INSUFFICIENT',STALE:'MATCHES_EXPECTATION',CONFLICTING:'MATCHES_EXPECTATION'};
const baselineFrom=(proposal:Awaited<ReturnType<typeof readAtlasActionState>>['state']['proposals'][number]):AtlasBaselineEvidence[]=>proposal.supportingEvidence.map(row=>({id:row.claimId,statement:row.statement,observedAt:row.provenance.find(item=>item.observedAt)?.observedAt||proposal.createdAt,provenance:row.provenance.map(item=>({source:item.source,sourceRef:item.sourceRef||row.claimId,truth:item.truth==='MISSING'?'MISSING':item.truth==='CONFLICTING'?'CONFLICTING':'OBSERVED',freshness:item.freshness==='LAST_CONFIRMED'?'STALE':item.freshness==='MISSING'?'MISSING':item.freshness==='UNAVAILABLE'?'UNAVAILABLE':'CURRENT',observedAt:item.observedAt}))}));

export async function listAtlasVerifications(){assertAtlasActionEnvironment();return(await readAtlasVerificationState()).state.records;}

export async function ensureAtlasVerificationForProposal(user:StoredUser,proposalId:string,now=new Date().toISOString()){
 assertAtlasActionEnvironment();const actions=(await readAtlasActionState()).state,proposal=actions.proposals.find(row=>row.id===proposalId);if(!proposal)throw new Error('Executed Atlas proposal not found.');const target=actions.targets.find(row=>row.id===proposal.target.id);if(!target)throw new Error('Executed synthetic target not found.');let result:AtlasVerificationResult|null=null;
 const saved=await transactAtlasVerificationState(user.displayName,state=>{result=createAtlasVerificationObligation(state,{id:randomUUID(),proposal,target,baseline:baselineFrom(proposal),now});return result.state});
 if(!result)throw new Error('Verification obligation was not evaluated.');return{result:result as AtlasVerificationResult,revision:saved.revision};
}

const fixtureEvidence=(fixture:AtlasVerificationFixture,target:AtlasSyntheticTarget,at:string):AtlasPostActionEvidence=>({id:`phase11:${fixture.toLowerCase()}:${target.id}:${target.version}`,targetId:target.id,targetVersion:target.version,statement:`Synthetic Phase 11 ${fixture.toLowerCase().replaceAll('_',' ')} observation.`,observedAt:at,comparison:comparison[fixture],provenance:[{source:'Phase 11 synthetic verification fixture',sourceRef:`phase11:${fixture.toLowerCase()}`,truth:fixture==='UNAVAILABLE'?'UNAVAILABLE':fixture==='INSUFFICIENT'?'MISSING':fixture==='CONFLICTING'?'CONFLICTING':'OBSERVED',freshness:fixture==='UNAVAILABLE'?'UNAVAILABLE':fixture==='INSUFFICIENT'?'MISSING':fixture==='STALE'?'STALE':'CURRENT',observedAt:at}]});

export async function runAtlasVerification(user:StoredUser,input:{id:string;action:'REFRESH'|'VERIFY_SYNTHETIC'|'HUMAN_VERIFY';at?:string;fixture?:AtlasVerificationFixture;classification?:AtlasVerificationOutcome;statement?:string}){
 assertAtlasActionEnvironment();const now=input.at||new Date().toISOString();if(input.at&&!isAcceptanceOwner(user))throw new Error('Synthetic time advancement is available only to the isolated acceptance Owner.');if(input.action==='VERIFY_SYNTHETIC'&&!isAcceptanceOwner(user))throw new Error('Synthetic evidence is available only to the isolated acceptance Owner.');const actionState=(await readAtlasActionState()).state;let result:AtlasVerificationResult|null=null;
 const saved=await transactAtlasVerificationState(user.displayName,state=>{
  const record=state.records.find(row=>row.id===input.id);if(!record)throw new Error('Verification obligation not found.');
  if(input.action==='REFRESH')result=refreshAtlasVerification(state,input.id,now);
  else if(input.action==='HUMAN_VERIFY')result=recordHumanAtlasVerification(state,input.id,{now,actor:{id:user.id,name:user.displayName},classification:input.classification||'INSUFFICIENT_EVIDENCE',statement:input.statement||'',provenance:[{source:'Authorized House OS human verification',sourceRef:`atlas-verification:${input.id}`,truth:'MANUAL',freshness:'CURRENT',observedAt:now}]});
  else{if(!input.fixture||!ATLAS_VERIFICATION_FIXTURES.includes(input.fixture))throw new Error('A supported synthetic verification fixture is required.');const target=actionState.targets.find(row=>row.id===record.target.id);if(!target)throw new Error('Synthetic verification target not found.');result=verifyAtlasOutcome(state,input.id,{now,target,evidence:[fixtureEvidence(input.fixture,target,now)]});}
  return result.state;
 });
 if(!result)throw new Error('Verification command was not evaluated.');const evaluated=result as AtlasVerificationResult;
 if(evaluated.ok&&evaluated.record.outcome){
  const {applyAtlasAutomationVerificationOutcome}=await import('@/server/atlas-automation-service');
  await applyAtlasAutomationVerificationOutcome(user,{proposalId:evaluated.record.proposalId,verificationId:evaluated.record.id,classification:evaluated.record.outcome.classification,at:now});
 }
 return{result:evaluated,revision:saved.revision};
}
