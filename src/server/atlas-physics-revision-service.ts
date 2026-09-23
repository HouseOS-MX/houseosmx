import {randomUUID} from 'node:crypto';
import {createPhysicsRevisionDraft,publishPhysicsRevisionDraft,reviewPhysicsRevisionDraft,type AtlasPhysicsRevisionAction,type AtlasPhysicsRevisionProposal,type AtlasPhysicsRevisionResult,type AtlasPhysicsRevisionActor} from '@/domain/atlas-physics-revision';
import type {StoredUser} from '@/server/house-store';
import {userHasPermissionResolved} from '@/server/access-control';
import {assertAtlasActionEnvironment} from '@/server/atlas-action-environment';
import {readAtlasPhysicsLearningState} from '@/server/atlas-physics-learning-store';
import {readAtlasPhysicsRevisionLedger,transactAtlasPhysicsRevisionLedger} from '@/server/atlas-physics-revision-store';
import {publishAtlasPhysicsVersion,readPhysicsRegistry} from '@/server/house-physics-registry-store';

const actor=(user:StoredUser):AtlasPhysicsRevisionActor=>({id:user.id,name:user.displayName,role:user.role});
async function requireGovernor(user:StoredUser){if(!await userHasPermissionResolved(user,'PHYSICS_GOVERN'))throw new Error('PHYSICS_GOVERN permission is required.');}
export async function listAtlasPhysicsRevisions(){assertAtlasActionEnvironment();const [ledger,learning,registry]=await Promise.all([readAtlasPhysicsRevisionLedger(),readAtlasPhysicsLearningState(),readPhysicsRegistry()]);return{...ledger,candidates:learning.state.candidates.filter(row=>row.state==='ACCEPTED_FOR_REVISION'),propositions:registry.state.propositions};}

export async function createAtlasPhysicsRevisionDraft(user:StoredUser,input:{candidateId:string;proposed:AtlasPhysicsRevisionProposal;rationale:string;at?:string}){
 assertAtlasActionEnvironment();await requireGovernor(user);const [learning,registry]=await Promise.all([readAtlasPhysicsLearningState(),readPhysicsRegistry()]),candidate=learning.state.candidates.find(row=>row.id===input.candidateId);if(!candidate)throw new Error('Accepted Phase 12 revision candidate not found.');const proposition=registry.state.propositions.find(row=>row.propositionId===candidate.propositionId&&row.version===candidate.currentPropositionVersion);if(!proposition)throw new Error('The candidate governed Physics version is unavailable.');let result:AtlasPhysicsRevisionResult|null=null;
 const saved=await transactAtlasPhysicsRevisionLedger(user.displayName,state=>{result=createPhysicsRevisionDraft(state,{id:randomUUID(),candidate,records:learning.state.records,proposition,proposed:input.proposed,rationale:input.rationale,author:actor(user),now:input.at||new Date().toISOString()});return result.state});if(!result)throw new Error('Physics revision draft was not evaluated.');return{result:result as AtlasPhysicsRevisionResult,revision:saved.revision};
}

export async function reviewAtlasPhysicsRevisionDraft(user:StoredUser,input:{draftId:string;action:AtlasPhysicsRevisionAction;note:string;at?:string}){
 assertAtlasActionEnvironment();await requireGovernor(user);let result:AtlasPhysicsRevisionResult|null=null;const saved=await transactAtlasPhysicsRevisionLedger(user.displayName,state=>{result=reviewPhysicsRevisionDraft(state,input.draftId,{action:input.action,actor:actor(user),now:input.at||new Date().toISOString(),note:input.note});return result.state});if(!result)throw new Error('Physics revision review was not evaluated.');return{result:result as AtlasPhysicsRevisionResult,revision:saved.revision};
}

export async function publishAtlasPhysicsRevisionDraft(user:StoredUser,input:{draftId:string;at?:string}){
 assertAtlasActionEnvironment();await requireGovernor(user);const now=input.at||new Date().toISOString(),human=actor(user),[ledger,registry]=await Promise.all([readAtlasPhysicsRevisionLedger(),readPhysicsRegistry()]),prepared=publishPhysicsRevisionDraft(ledger.state,registry.state,input.draftId,{actor:human,now});
 if(!prepared.ok){if(JSON.stringify(prepared.state)!==JSON.stringify(ledger.state))await transactAtlasPhysicsRevisionLedger(user.displayName,state=>{const evaluated=publishPhysicsRevisionDraft(state,registry.state,input.draftId,{actor:human,now});return evaluated.state});return{result:prepared,revision:ledger.revision}}
 if(!prepared.duplicateSuppressed)await publishAtlasPhysicsVersion(user,prepared.proposition);
 const saved=await transactAtlasPhysicsRevisionLedger(user.displayName,state=>{const evaluated=publishPhysicsRevisionDraft(state,registry.state,input.draftId,{actor:human,now});if(!evaluated.ok)throw new Error(evaluated.message);return evaluated.state});const final=saved.state.drafts.find(row=>row.id===input.draftId)!;return{result:{...prepared,state:saved.state,draft:final},revision:saved.revision};
}
