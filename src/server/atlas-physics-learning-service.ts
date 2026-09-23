import {randomUUID} from 'node:crypto';
import {recordAtlasPhysicsLearning,reviewPhysicsRevisionCandidate,type AtlasPhysicsLearningAssessment,type AtlasPhysicsLearningResult} from '@/domain/atlas-physics-learning';
import type {StoredUser} from '@/server/house-store';
import {assertAtlasActionEnvironment} from '@/server/atlas-action-environment';
import {readAtlasActionState} from '@/server/atlas-action-store';
import {readAtlasVerificationState} from '@/server/atlas-verification-store';
import {readPhysicsRegistry} from '@/server/house-physics-registry-store';
import {readAtlasPhysicsLearningState,transactAtlasPhysicsLearningState} from '@/server/atlas-physics-learning-store';
import {isAcceptanceOwner} from '@/server/acceptance-auth';
import {userHasPermissionResolved} from '@/server/access-control';

export const ATLAS_PHYSICS_LEARNING_FIXTURES=['RELEVANT_COMPLETE','RELEVANT_PARTIAL','DEPENDENT_MISSING','UNRELATED','STALE','CONFLICTING','LOW_QUALITY'] as const;
export type AtlasPhysicsLearningFixture=typeof ATLAS_PHYSICS_LEARNING_FIXTURES[number];
const base:AtlasPhysicsLearningAssessment={relationship:'BEARS_ON_RELATIONSHIP',evidenceCompleteness:'COMPLETE',freshness:'CURRENT',conflicts:false,baselineQuality:'HIGH',comparableQuality:'HIGH',expectedMeasurementObserved:true,alternativeExplanationsOpen:true};
const assessments:Record<AtlasPhysicsLearningFixture,AtlasPhysicsLearningAssessment>={
 RELEVANT_COMPLETE:base,
 RELEVANT_PARTIAL:{...base,evidenceCompleteness:'PARTIAL',comparableQuality:'MODERATE'},
 DEPENDENT_MISSING:{...base,relationship:'DEPENDENT_MEASUREMENT_MISSING',evidenceCompleteness:'MISSING',expectedMeasurementObserved:false},
 UNRELATED:{...base,relationship:'UNRELATED_TO_PROPOSITION'},
 STALE:{...base,freshness:'STALE'},
 CONFLICTING:{...base,conflicts:true,alternativeExplanationsOpen:true},
 LOW_QUALITY:{...base,evidenceCompleteness:'PARTIAL',baselineQuality:'LOW',comparableQuality:'LOW'},
};

export async function listAtlasPhysicsLearning(){assertAtlasActionEnvironment();return(await readAtlasPhysicsLearningState()).state;}

export async function createAtlasPhysicsLearning(user:StoredUser,input:{verificationId:string;propositionId:string;fixture:AtlasPhysicsLearningFixture;at?:string}){
 assertAtlasActionEnvironment();
 if(!isAcceptanceOwner(user))throw new Error('Synthetic Physics learning fixtures are available only to the isolated acceptance Owner.');
 const [actions,verifications,registry]=await Promise.all([readAtlasActionState(),readAtlasVerificationState(),readPhysicsRegistry()]);
 const verification=verifications.state.records.find(row=>row.id===input.verificationId);if(!verification)throw new Error('Final Atlas verification not found.');
 const proposal=actions.state.proposals.find(row=>row.id===verification.proposalId);if(!proposal)throw new Error('Action proposal lineage not found.');
 const physics=proposal.relevantPhysics.find(row=>row.propositionId===input.propositionId);if(!physics)throw new Error('Physics proposition was not part of the frozen reasoning contract.');
 const proposition=registry.state.propositions.find(row=>row.propositionId===physics.propositionId&&row.version===physics.version);if(!proposition)throw new Error('The exact governed Physics version is unavailable.');
 let result:AtlasPhysicsLearningResult|null=null;const now=input.at||new Date().toISOString();
 const saved=await transactAtlasPhysicsLearningState(user.displayName,state=>{result=recordAtlasPhysicsLearning(state,{id:randomUUID(),proposal,verification,proposition,assessment:assessments[input.fixture],now,actor:user.displayName});return result.state;});
 if(!result)throw new Error('Physics learning was not evaluated.');return{result:result as AtlasPhysicsLearningResult,revision:saved.revision};
}

export async function reviewAtlasPhysicsCandidate(user:StoredUser,input:{candidateId:string;action:'START_REVIEW'|'ACCEPT_FOR_REVISION'|'REJECT'|'CLOSE_NO_CHANGE';note:string;at?:string}){
 assertAtlasActionEnvironment();if(!await userHasPermissionResolved(user,'PHYSICS_GOVERN'))throw new Error('PHYSICS_GOVERN permission is required.');
 const saved=await transactAtlasPhysicsLearningState(user.displayName,state=>reviewPhysicsRevisionCandidate(state,input.candidateId,{action:input.action,actor:{id:user.id,name:user.displayName},now:input.at||new Date().toISOString(),note:input.note}));
 return{state:saved.state,revision:saved.revision,candidate:saved.state.candidates.find(row=>row.id===input.candidateId)};
}
