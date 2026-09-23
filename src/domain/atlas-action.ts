import type {AccessProfile,Permission,Position} from '@/config/access/permissions';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {atlasInterventionRequirement,type AtlasInterventionDisposition} from '@/domain/atlas-intervention-policy';
import type {ApprovalStatus} from '@/domain/approval';
import type {AtlasReasoningContract} from '@/domain/atlas-reasoning-contract';
import type {HouseDomainId} from '@/domain/atlas-domain';

export const ATLAS_ACTION_SCHEMA_VERSION=1 as const;
export const ATLAS_ACTION_PROPOSAL_TYPE='atlas-action-proposal-v1' as const;
export const ATLAS_ACTION_CLASSES=['OBSERVE','INVESTIGATE','RECONCILE','ESCALATE'] as const;
export const ATLAS_VERIFICATION_RESULTS=['EXPECTED_CHANGE_OBSERVED','NO_CHANGE_OBSERVED','CONTRARY_RESULT_OBSERVED','OUTCOME_UNAVAILABLE'] as const;
export type AtlasActionClass=typeof ATLAS_ACTION_CLASSES[number];
export type AtlasVerificationResult=typeof ATLAS_VERIFICATION_RESULTS[number];
export type AtlasExecutionStatus='NOT_STARTED'|'IN_PROGRESS'|'SUCCEEDED'|'FAILED'|'OUTCOME_UNKNOWN';
export type AtlasActionFailureCode='NO_INTERVENTION'|'INVALID_CONTRACT'|'INSUFFICIENT_AUTHORITY'|'EXPLICIT_CONFIRMATION_REQUIRED'|'PROPOSAL_EXPIRED'|'STATE_CHANGED'|'ALREADY_DECIDED'|'NOT_APPROVED'|'AUTOMATION_DENIED'|'EXECUTION_FAILED'|'OUTCOME_UNKNOWN'|'VERIFICATION_NOT_DUE'|'ATLAS_ACCESS_DENIED';

export type AtlasActionActor={id:string;name:string;position:Position;profile:AccessProfile;atlasEnabled:boolean};
export type AtlasSyntheticTarget={id:string;kind:'SYNTHETIC_ACCEPTANCE_FIXTURE';version:number;state:string;updatedAt:string;actionReceipts:string[]};
export type AtlasActionAuditEvent={id:string;type:'PROPOSED'|'REQUESTED'|'PENDING'|'APPROVED'|'DECLINED'|'ESCALATED'|'AUTOMATION_AUTHORIZED'|'EXECUTION_STARTED'|'EXECUTION_SUCCEEDED'|'EXECUTION_FAILED'|'EXECUTION_OUTCOME_UNKNOWN'|'DUPLICATE_SUPPRESSED'|'VERIFIED';at:string;actorId:string;actorName:string;detail?:string};

export type AtlasAutomationAuthorization={policyId:string;policyVersion:number;policyFingerprint:string;humanApprover:{id:string;name:string;position:Position};approvedAt:string;eligibilityDecisionId:string;eligibilityFingerprint:string;decidedAt:string;checks:string[]};

export type AtlasActionProposal={
 schemaVersion:typeof ATLAS_ACTION_SCHEMA_VERSION;
 proposalType:typeof ATLAS_ACTION_PROPOSAL_TYPE;
 id:string;
 propertyId:string;
 domainContext:{primaryDomainId:HouseDomainId;domainIds:HouseDomainId[]};
 idempotencyKey:string;
 reasoningContract:{fingerprint:string;snapshot:AtlasReasoningContract};
 condition:AtlasReasoningContract['condition'];
 supportingEvidence:AtlasReasoningContract['evidence'];
 relevantPhysics:AtlasReasoningContract['relevantPhysics'];
 actionClass:AtlasActionClass;
 proposedIntervention:AtlasReasoningContract['proposedIntervention'];
 requiredAuthority:{permission:Permission;actionClass:string;owner:Position};
 proposedOwner:Position;
 expectedEffect:AtlasReasoningContract['expectedEffect'];
 verificationPlan:{method:AtlasReasoningContract['verification'];dueAt:string};
 confidence:AtlasReasoningContract['confidence'];
 requester:{id:string;name:string;position:Position};
 target:{id:string;kind:'SYNTHETIC_ACCEPTANCE_FIXTURE';version:number;stateFingerprint:string};
 createdAt:string;
 expiresAt:string;
 approval:{status:ApprovalStatus;approver?:{id:string;name:string;position:Position};decidedAt?:string;reason?:string;explicitHumanConfirmation:false|true};
 automationAuthorization?:AtlasAutomationAuthorization;
 execution:{status:AtlasExecutionStatus;executor?:{id:string;name:string};startedAt?:string;completedAt?:string;receiptId?:string;resultingState?:string;failureCode?:AtlasActionFailureCode;detail?:string;verificationDueAt?:string};
 verification:{status:'NOT_DUE'|'PENDING'|'RECORDED';result?:AtlasVerificationResult;recordedAt?:string;recordedBy?:{id:string;name:string};note?:string};
 audit:AtlasActionAuditEvent[];
};

export type AtlasActionState={schemaVersion:typeof ATLAS_ACTION_SCHEMA_VERSION;proposals:AtlasActionProposal[];targets:AtlasSyntheticTarget[]};
export type AtlasActionResult={ok:true;proposal:AtlasActionProposal;state:AtlasActionState;created?:boolean;duplicateSuppressed?:boolean}|{ok:false;code:AtlasActionFailureCode;message:string;proposal?:AtlasActionProposal;state:AtlasActionState};

const canonical=(value:unknown):string=>value===null?'null':Array.isArray(value)?`[${value.map(canonical).join(',')}]`:typeof value==='object'?`{${Object.entries(value as Record<string,unknown>).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>`${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`:JSON.stringify(value);
export const atlasActionFingerprint=(value:unknown)=>{const text=canonical(value);let result=2166136261;for(let index=0;index<text.length;index++){result^=text.charCodeAt(index);result=Math.imul(result,16777619)}return(result>>>0).toString(16).padStart(8,'0')};
const event=(proposalId:string,type:AtlasActionAuditEvent['type'],actor:{id:string;name:string},at:string,detail?:string):AtlasActionAuditEvent=>({id:`${proposalId}:${type}:${at}`,type,at,actorId:actor.id,actorName:actor.name,detail:detail?.trim()||undefined});
const fail=(state:AtlasActionState,code:AtlasActionFailureCode,message:string,proposal?:AtlasActionProposal):AtlasActionResult=>({ok:false,code,message,proposal,state});
const time=(value:string)=>{const parsed=Date.parse(value);if(!Number.isFinite(parsed))throw new Error(`Invalid governed timestamp: ${value}`);return parsed};
const clone=<T>(value:T):T=>structuredClone(value);
const proposalAt=(state:AtlasActionState,id:string)=>state.proposals.findIndex(row=>row.id===id);
const replace=(state:AtlasActionState,proposal:AtlasActionProposal,targets=state.targets):AtlasActionState=>({...state,targets:clone(targets),proposals:state.proposals.map(row=>row.id===proposal.id?clone(proposal):row)});
const actorAuthorized=(proposal:AtlasActionProposal,actor:AtlasActionActor)=>actor.atlasEnabled&&actor.position===proposal.requiredAuthority.owner&&hasPropertyAccess(actor.profile,proposal.propertyId)&&hasPermission(actor.profile,proposal.requiredAuthority.permission);

export const emptyAtlasActionState=():AtlasActionState=>({schemaVersion:ATLAS_ACTION_SCHEMA_VERSION,proposals:[],targets:[]});
export const createSyntheticAtlasTarget=(id:string,at:string,state='READY'):AtlasSyntheticTarget=>{
 if(!id.startsWith('phase10-synthetic:'))throw new Error('Phase 10 actions may target only synthetic acceptance fixtures.');
 return{id,kind:'SYNTHETIC_ACCEPTANCE_FIXTURE',version:1,state,updatedAt:at,actionReceipts:[]};
};

export function addSyntheticAtlasTarget(state:AtlasActionState,target:AtlasSyntheticTarget):AtlasActionState{
 const existing=state.targets.find(row=>row.id===target.id);
 return existing?state:{...state,targets:[...state.targets,clone(target)]};
}

export function createAtlasActionProposal(state:AtlasActionState,input:{id:string;propertyId:string;domainIds?:HouseDomainId[];contract:AtlasReasoningContract;contractFingerprint:string;targetId:string;requester:AtlasActionActor;now:string;expiresAt:string;verificationDueAt:string}):AtlasActionResult{
 const {contract,requester}=input;
 if(!requester.atlasEnabled)return fail(state,'ATLAS_ACCESS_DENIED','Atlas access is disabled for this operator.');
 if(contract.contractType!=='atlas-reasoning-contract-v1'||contract.schemaVersion!==1||contract.actionStatus.actionExecuted||contract.actionStatus.operationalMutation)return fail(state,'INVALID_CONTRACT','Only a validated, mutation-free Phase 9 reasoning contract may create a proposal.');
 if(contract.proposedIntervention.disposition==='NO_INTERVENTION')return fail(state,'NO_INTERVENTION','NO_INTERVENTION cannot generate an executable action proposal.');
 if(!ATLAS_ACTION_CLASSES.includes(contract.proposedIntervention.disposition as AtlasActionClass))return fail(state,'INVALID_CONTRACT','The intervention does not map to a registered action adapter.');
 const actionClass=contract.proposedIntervention.disposition as AtlasActionClass,required=atlasInterventionRequirement(actionClass);
 if(!required||contract.authority.requiredPermission!==required.permission||contract.authority.requiredActionClass!==required.actionClass||contract.authority.owner==='UNESTABLISHED')return fail(state,'INVALID_CONTRACT','The proposal authority does not match deterministic House OS policy.');
 if(time(input.expiresAt)<=time(input.now)||time(input.verificationDueAt)<=time(input.now))return fail(state,'INVALID_CONTRACT','Proposal expiry and verification due time must be in the future.');
 const target=state.targets.find(row=>row.id===input.targetId&&row.kind==='SYNTHETIC_ACCEPTANCE_FIXTURE');
 if(!target)return fail(state,'STATE_CHANGED','The synthetic action target does not exist.');
 const expectedFingerprint=atlasActionFingerprint(contract);
 if(input.contractFingerprint!==expectedFingerprint)return fail(state,'INVALID_CONTRACT','The reasoning-contract fingerprint does not match the immutable contract snapshot.');
 const idempotencyKey=atlasActionFingerprint({contractFingerprint:input.contractFingerprint,targetId:target.id,actionClass});
 const existing=state.proposals.find(row=>row.idempotencyKey===idempotencyKey);
 if(existing)return{ok:true,proposal:clone(existing),state,created:false,duplicateSuppressed:true};
 const domainIds=input.domainIds?.length?[...new Set(input.domainIds)]:['EVENTS_SOCIAL' as const];
 const base={id:input.id,schemaVersion:ATLAS_ACTION_SCHEMA_VERSION,proposalType:ATLAS_ACTION_PROPOSAL_TYPE,propertyId:input.propertyId,domainContext:{primaryDomainId:domainIds[0],domainIds},idempotencyKey,reasoningContract:{fingerprint:input.contractFingerprint,snapshot:clone(contract)},condition:clone(contract.condition),supportingEvidence:clone(contract.evidence),relevantPhysics:clone(contract.relevantPhysics),actionClass,proposedIntervention:clone(contract.proposedIntervention),requiredAuthority:{permission:required.permission,actionClass:required.actionClass,owner:contract.authority.owner},proposedOwner:contract.authority.owner,expectedEffect:clone(contract.expectedEffect),verificationPlan:{method:clone(contract.verification),dueAt:input.verificationDueAt},confidence:clone(contract.confidence),requester:{id:requester.id,name:requester.name,position:requester.position},target:{id:target.id,kind:target.kind,version:target.version,stateFingerprint:atlasActionFingerprint(target)},createdAt:input.now,expiresAt:input.expiresAt} as const;
 const insufficient=contract.authority.state!=='ESTABLISHED';
 const proposal:AtlasActionProposal={...base,approval:{status:insufficient?'ESCALATED':'PENDING',explicitHumanConfirmation:false},execution:{status:'NOT_STARTED'},verification:{status:'NOT_DUE'},audit:[event(input.id,'PROPOSED',requester,input.now),event(input.id,'REQUESTED',requester,input.now,'Approval requested through the governed House OS action lifecycle.'),event(input.id,insufficient?'ESCALATED':'PENDING',requester,input.now,insufficient?'Deterministic authority is insufficient; no execution is permitted.':'Awaiting explicit authorized human approval.')]};
 return{ok:true,proposal:clone(proposal),state:{...state,proposals:[proposal,...state.proposals]},created:true};
}

export function approveAtlasAction(state:AtlasActionState,id:string,actor:AtlasActionActor,at:string,explicitConfirmation:boolean):AtlasActionResult{
 const index=proposalAt(state,id);if(index<0)return fail(state,'INVALID_CONTRACT','Action proposal not found.');const current=state.proposals[index];
 if(!actor.atlasEnabled)return fail(state,'ATLAS_ACCESS_DENIED','Atlas access is disabled for this operator.',current);
 if(current.approval.status==='APPROVED')return{ok:true,proposal:clone(current),state,duplicateSuppressed:true};
 if(current.approval.status!=='PENDING')return fail(state,'ALREADY_DECIDED',`Proposal is ${current.approval.status}.`,current);
 if(time(at)>=time(current.expiresAt))return fail(state,'PROPOSAL_EXPIRED','The proposal expired before approval.',current);
 if(!explicitConfirmation)return fail(state,'EXPLICIT_CONFIRMATION_REQUIRED','Explicit human confirmation is required.',current);
 if(!actorAuthorized(current,actor))return fail(state,'INSUFFICIENT_AUTHORITY','The operator lacks the deterministic authority required for this action.',current);
 const next:AtlasActionProposal={...current,approval:{status:'APPROVED',approver:{id:actor.id,name:actor.name,position:actor.position},decidedAt:at,explicitHumanConfirmation:true},audit:[...current.audit,event(current.id,'APPROVED',actor,at,'Explicit human approval recorded.')]};
 return{ok:true,proposal:clone(next),state:replace(state,next)};
}

export function declineAtlasAction(state:AtlasActionState,id:string,actor:AtlasActionActor,at:string,reason:string):AtlasActionResult{
 const index=proposalAt(state,id);if(index<0)return fail(state,'INVALID_CONTRACT','Action proposal not found.');const current=state.proposals[index];
 if(!actor.atlasEnabled)return fail(state,'ATLAS_ACCESS_DENIED','Atlas access is disabled for this operator.',current);
 if(current.approval.status==='DECLINED')return{ok:true,proposal:clone(current),state,duplicateSuppressed:true};
 if(current.approval.status!=='PENDING')return fail(state,'ALREADY_DECIDED',`Proposal is ${current.approval.status}.`,current);
 if(!reason.trim())return fail(state,'INVALID_CONTRACT','A decline reason is required.',current);
 if(!actorAuthorized(current,actor))return fail(state,'INSUFFICIENT_AUTHORITY','The operator lacks authority to decline this action.',current);
 const next:AtlasActionProposal={...current,approval:{status:'DECLINED',approver:{id:actor.id,name:actor.name,position:actor.position},decidedAt:at,reason:reason.trim(),explicitHumanConfirmation:true},audit:[...current.audit,event(current.id,'DECLINED',actor,at,reason)]};
 return{ok:true,proposal:clone(next),state:replace(state,next)};
}

const resultingState:Record<AtlasActionClass,string>={OBSERVE:'OBSERVATION_REQUESTED',INVESTIGATE:'INVESTIGATION_OPENED',RECONCILE:'RECONCILIATION_QUEUED',ESCALATE:'ESCALATION_ROUTED'};
function executeRegisteredAdapter(state:AtlasActionState,current:AtlasActionProposal,input:{executor:{id:string;name:string};now:string;mode?:'SUCCESS'|'FAIL'|'UNKNOWN'}):AtlasActionResult{
 const target=state.targets.find(row=>row.id===current.target.id);
 if(!target||target.version!==current.target.version||atlasActionFingerprint(target)!==current.target.stateFingerprint)return fail(state,'STATE_CHANGED','The target changed materially after proposal creation; fresh reasoning is required.',current);
 const started={...current,execution:{...current.execution,status:'IN_PROGRESS' as const,executor:clone(input.executor),startedAt:input.now},audit:[...current.audit,event(current.id,'EXECUTION_STARTED',input.executor,input.now)]};
 if(input.mode==='FAIL'){
  const failed:AtlasActionProposal={...started,execution:{...started.execution,status:'FAILED',completedAt:input.now,failureCode:'EXECUTION_FAILED',detail:'The registered synthetic adapter reported failure.'},audit:[...started.audit,event(current.id,'EXECUTION_FAILED',input.executor,input.now,'Registered adapter failure.')]};
  return fail(replace(state,failed),'EXECUTION_FAILED','The registered execution adapter failed.',failed);
 }
 if(input.mode==='UNKNOWN'){
  const unknown:AtlasActionProposal={...started,execution:{...started.execution,status:'OUTCOME_UNKNOWN',completedAt:input.now,failureCode:'OUTCOME_UNKNOWN',detail:'Outcome unknown — verify; automatic retry is forbidden.',verificationDueAt:current.verificationPlan.dueAt},verification:{status:'PENDING'},audit:[...started.audit,event(current.id,'EXECUTION_OUTCOME_UNKNOWN',input.executor,input.now,'OUTCOME UNKNOWN — VERIFY.')]};
  return fail(replace(state,unknown),'OUTCOME_UNKNOWN','Outcome unknown — verify; the action will not be retried automatically.',unknown);
 }
 const receiptId=`atlas-action:${current.id}:${current.idempotencyKey}`,targetNext:AtlasSyntheticTarget={...target,version:target.version+1,state:resultingState[current.actionClass],updatedAt:input.now,actionReceipts:[...target.actionReceipts,receiptId]};
 const success:AtlasActionProposal={...started,execution:{...started.execution,status:'SUCCEEDED',completedAt:input.now,receiptId,resultingState:targetNext.state,verificationDueAt:current.verificationPlan.dueAt},verification:{status:'PENDING'},audit:[...started.audit,event(current.id,'EXECUTION_SUCCEEDED',input.executor,input.now,`${target.state} → ${targetNext.state}`)]};
 return{ok:true,proposal:clone(success),state:replace(state,success,state.targets.map(row=>row.id===targetNext.id?targetNext:row))};
}
export function executeAtlasAction(state:AtlasActionState,id:string,input:{executor:{id:string;name:string};currentApprover:AtlasActionActor;now:string;mode?:'SUCCESS'|'FAIL'|'UNKNOWN'}):AtlasActionResult{
 const index=proposalAt(state,id);if(index<0)return fail(state,'INVALID_CONTRACT','Action proposal not found.');const current=state.proposals[index];
 if(current.execution.status!=='NOT_STARTED'){const duplicate={...current,audit:[...current.audit,event(current.id,'DUPLICATE_SUPPRESSED',input.executor,input.now,'Duplicate execution request suppressed; no operational write occurred.')]};return{ok:true,proposal:clone(duplicate),state:replace(state,duplicate),duplicateSuppressed:true}}
 if(current.approval.status!=='APPROVED'||!current.approval.explicitHumanConfirmation)return fail(state,'NOT_APPROVED','Explicit authorized approval is required before execution.',current);
 if(time(input.now)>=time(current.expiresAt))return fail(state,'PROPOSAL_EXPIRED','The approved proposal expired before execution.',current);
 if(!actorAuthorized(current,input.currentApprover)||input.currentApprover.id!==current.approval.approver?.id)return fail(state,'INSUFFICIENT_AUTHORITY','The approving human no longer holds the required authority.',current);
 return executeRegisteredAdapter(state,current,input);
}

export function executeAutomatedAtlasAction(state:AtlasActionState,id:string,input:{executor:{id:string;name:string};authorization:AtlasAutomationAuthorization;now:string;mode?:'SUCCESS'|'FAIL'|'UNKNOWN'}):AtlasActionResult{
 const index=proposalAt(state,id);if(index<0)return fail(state,'INVALID_CONTRACT','Action proposal not found.');const current=state.proposals[index];
 if(current.execution.status!=='NOT_STARTED'){const duplicate={...current,audit:[...current.audit,event(current.id,'DUPLICATE_SUPPRESSED',input.executor,input.now,'Duplicate automated execution suppressed; no operational write occurred.')]};return{ok:true,proposal:clone(duplicate),state:replace(state,duplicate),duplicateSuppressed:true}}
 if(current.approval.status!=='PENDING'||current.approval.explicitHumanConfirmation)return fail(state,'AUTOMATION_DENIED','Only an undecided proposal may use policy pre-authorization.',current);
 if(time(input.now)>=time(current.expiresAt))return fail(state,'PROPOSAL_EXPIRED','The proposal expired before automated execution.',current);
 if(!input.authorization.policyId||!input.authorization.humanApprover.id||input.authorization.checks.length!==16)return fail(state,'AUTOMATION_DENIED','A complete human-approved policy authorization is required.',current);
 const authorized:AtlasActionProposal={...current,automationAuthorization:clone(input.authorization),audit:[...current.audit,event(current.id,'AUTOMATION_AUTHORIZED',input.authorization.humanApprover,input.now,`Pre-authorized by ${input.authorization.policyId} v${input.authorization.policyVersion}; all 16 eligibility checks passed.`)]};
 return executeRegisteredAdapter(replace(state,authorized),authorized,input);
}

export function verifyAtlasAction(state:AtlasActionState,id:string,actor:AtlasActionActor,at:string,result:AtlasVerificationResult,note?:string):AtlasActionResult{
 const index=proposalAt(state,id);if(index<0)return fail(state,'INVALID_CONTRACT','Action proposal not found.');const current=state.proposals[index];
 if(!ATLAS_VERIFICATION_RESULTS.includes(result))return fail(state,'INVALID_CONTRACT','Unsupported verification result.',current);
 if(!actor.atlasEnabled)return fail(state,'ATLAS_ACCESS_DENIED','Atlas access is disabled for this operator.',current);
 if(!actorAuthorized(current,actor))return fail(state,'INSUFFICIENT_AUTHORITY','The operator lacks authority to record verification.',current);
 if(!['SUCCEEDED','OUTCOME_UNKNOWN'].includes(current.execution.status)||current.verification.status!=='PENDING')return fail(state,'VERIFICATION_NOT_DUE','This action has no pending verification obligation.',current);
 const next:AtlasActionProposal={...current,verification:{status:'RECORDED',result,recordedAt:at,recordedBy:{id:actor.id,name:actor.name},note:note?.trim()||undefined},audit:[...current.audit,event(current.id,'VERIFIED',actor,at,result)]};
 return{ok:true,proposal:clone(next),state:replace(state,next)};
}
