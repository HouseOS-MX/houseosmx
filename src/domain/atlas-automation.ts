import {atlasActionFingerprint,executeAutomatedAtlasAction,type AtlasActionActor,type AtlasActionClass,type AtlasActionProposal,type AtlasActionResult,type AtlasActionState,type AtlasAutomationAuthorization} from '@/domain/atlas-action';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import type {HouseDomainId} from '@/domain/atlas-domain';

export const ATLAS_AUTOMATION_SCHEMA_VERSION=1 as const;
export const ATLAS_AUTOMATION_POLICY_TYPE='atlas-automation-policy-v1' as const;
export const ATLAS_AUTOMATION_LIFECYCLES=['DRAFT','APPROVED','ENABLED','SUSPENDED','DISABLED','EXPIRED'] as const;
export const ATLAS_AUTOMATION_CHECKS=['POLICY_EXISTS','POLICY_ENABLED','POLICY_NOT_EXPIRED','PROPERTY_MATCHES','TARGET_TYPE_MATCHES','ACTION_CLASS_ALLOWED','REASONING_CONTRACT_VALID','EVIDENCE_FRESH','AUTHORITY_VALID','RISK_WITHIN_POLICY','REVERSIBILITY_VALID','COOLDOWN_SATISFIED','EXECUTION_LIMIT_AVAILABLE','TARGET_STATE_VALID','ACTION_NOT_EXECUTED','VERIFICATION_EXISTS'] as const;
export type AtlasAutomationLifecycle=typeof ATLAS_AUTOMATION_LIFECYCLES[number];
export type AtlasAutomationCheckName=typeof ATLAS_AUTOMATION_CHECKS[number];
export type AtlasAutomationRisk='LOW'|'MEDIUM'|'HIGH';
export type AtlasAutomationActorSource='HUMAN'|'MODEL'|'SYSTEM';
export type AtlasAutomationAuditEvent={id:string;type:'CREATED'|'APPROVED'|'ENABLED'|'SUSPENDED'|'DISABLED'|'EXPIRED'|'EXECUTION_AUTHORIZED'|'EXECUTION_DENIED'|'OUTCOME_RECORDED';at:string;actorId:string;actorName:string;detail:string};
export type AtlasAutomationPolicy={
 schemaVersion:typeof ATLAS_AUTOMATION_SCHEMA_VERSION;policyType:typeof ATLAS_AUTOMATION_POLICY_TYPE;id:string;version:number;name:string;lifecycle:AtlasAutomationLifecycle;
 propertyScope:string[];allowedActionClasses:Array<Exclude<AtlasActionClass,'ESCALATE'>>;allowedTargetTypes:['SYNTHETIC_ACCEPTANCE_FIXTURE'];requiredContract:{type:'atlas-reasoning-contract-v1';version:1;authorityState:'ESTABLISHED'};requiredAuthority:{owners:['Owner'];permissions:['PHYSICS_VIEW','EVENT_EDIT']};
 domainScope:HouseDomainId[];
 evidence:{minimumFreshness:'CURRENT';requireAllCurrent:true};maximumRisk:'LOW';reversibilityRequired:true;
 limits:{windowMs:number;maximumExecutions:number;maximumConcurrent:number;maximumPerTarget:number};cooldownMs:number;verificationRequired:true;
 suspension:{contraryEffects:number;repeatedNoChange:number};expiresAt:string;
 approver?:{id:string;name:string;position:'Owner'};approvedAt?:string;enabledAt?:string;createdAt:string;updatedAt:string;audit:AtlasAutomationAuditEvent[];
};
export type AtlasAutomationCheck={name:AtlasAutomationCheckName;passed:boolean;detail:string};
export type AtlasAutomationDecision={id:string;policyId:string;policyVersion:number;proposalId:string;proposalFingerprint:string;targetId:string;actionClass:AtlasActionClass;decidedAt:string;eligible:boolean;checks:AtlasAutomationCheck[];fingerprint:string;executionStatus:'DENIED'|'AUTHORIZED'|'EXECUTED';receiptId?:string};
export type AtlasAutomationOutcome={id:string;policyId:string;proposalId:string;verificationId:string;classification:string;recordedAt:string};
export type AtlasAutomationState={schemaVersion:typeof ATLAS_AUTOMATION_SCHEMA_VERSION;policies:AtlasAutomationPolicy[];decisions:AtlasAutomationDecision[];outcomes:AtlasAutomationOutcome[]};
export type AtlasAutomationResult={ok:true;state:AtlasAutomationState;policy?:AtlasAutomationPolicy;decision?:AtlasAutomationDecision;actionResult?:AtlasActionResult;actionState?:AtlasActionState;duplicateSuppressed?:boolean}|{ok:false;code:string;message:string;state:AtlasAutomationState;policy?:AtlasAutomationPolicy;decision?:AtlasAutomationDecision;actionState?:AtlasActionState};

const clone=<T>(value:T):T=>structuredClone(value);
const parseTime=(value:string)=>{const parsed=Date.parse(value);if(!Number.isFinite(parsed))throw new Error(`Invalid automation timestamp: ${value}`);return parsed};
const event=(policyId:string,type:AtlasAutomationAuditEvent['type'],actor:{id:string;name:string},at:string,detail:string):AtlasAutomationAuditEvent=>({id:`${policyId}:${type}:${at}`,type,at,actorId:actor.id,actorName:actor.name,detail});
const replacePolicy=(state:AtlasAutomationState,policy:AtlasAutomationPolicy):AtlasAutomationState=>({...state,policies:state.policies.map(row=>row.id===policy.id?clone(policy):row)});
const denied=(state:AtlasAutomationState,code:string,message:string,policy?:AtlasAutomationPolicy,decision?:AtlasAutomationDecision,actionState?:AtlasActionState):AtlasAutomationResult=>({ok:false,code,message,state,policy,decision,actionState});
const canGovern=(actor:AtlasActionActor,propertyIds:string[])=>actor.atlasEnabled&&actor.position==='Owner'&&hasPermission(actor.profile,'PHYSICS_GOVERN')&&propertyIds.every(id=>hasPropertyAccess(actor.profile,id));
const actorAllowed=(actor:AtlasActionActor,source:AtlasAutomationActorSource,propertyIds:string[])=>source==='HUMAN'&&canGovern(actor,propertyIds);
const riskFor=(actionClass:AtlasActionClass):AtlasAutomationRisk=>actionClass==='ESCALATE'?'HIGH':'LOW';
const rank:Record<AtlasAutomationRisk,number>={LOW:1,MEDIUM:2,HIGH:3};
const check=(name:AtlasAutomationCheckName,passed:boolean,detail:string):AtlasAutomationCheck=>({name,passed,detail});
const decisionId=(policyId:string,proposalId:string)=>`automation:${atlasActionFingerprint({policyId,proposalId})}`;
const proposalFingerprint=(proposal:AtlasActionProposal)=>atlasActionFingerprint({id:proposal.id,contract:proposal.reasoningContract,target:proposal.target,expiresAt:proposal.expiresAt});

export const emptyAtlasAutomationState=():AtlasAutomationState=>({schemaVersion:ATLAS_AUTOMATION_SCHEMA_VERSION,policies:[],decisions:[],outcomes:[]});

export function createAtlasAutomationPolicy(state:AtlasAutomationState,input:{id:string;name:string;propertyIds:string[];domainIds?:HouseDomainId[];expiresAt:string;now:string;actor:AtlasActionActor;allowedActionClasses?:Array<Exclude<AtlasActionClass,'ESCALATE'>>;cooldownMs?:number;maximumExecutions?:number;maximumConcurrent?:number;maximumPerTarget?:number}):AtlasAutomationResult{
 if(!canGovern(input.actor,input.propertyIds))return denied(state,'INSUFFICIENT_AUTHORITY','Only an authorized isolated Owner may draft an automation policy.');
 if(!input.id||!input.propertyIds.length||parseTime(input.expiresAt)<=parseTime(input.now))return denied(state,'INVALID_POLICY','A bounded property scope and future expiry are required.');
 if(state.policies.some(row=>row.id===input.id))return denied(state,'POLICY_EXISTS','The automation policy already exists.');
 const allowed=input.allowedActionClasses||['OBSERVE','INVESTIGATE','RECONCILE'];if(!allowed.length||allowed.some(row=>!['OBSERVE','INVESTIGATE','RECONCILE'].includes(row)))return denied(state,'INVALID_POLICY','Phase 14 permits only OBSERVE, INVESTIGATE, and RECONCILE.');
 const policy:AtlasAutomationPolicy={schemaVersion:1,policyType:ATLAS_AUTOMATION_POLICY_TYPE,id:input.id,version:1,name:input.name.trim()||'Atlas limited synthetic automation',lifecycle:'DRAFT',propertyScope:[...new Set(input.propertyIds)],domainScope:input.domainIds?.length?[...new Set(input.domainIds)]:['EVENTS_SOCIAL'],allowedActionClasses:[...new Set(allowed)],allowedTargetTypes:['SYNTHETIC_ACCEPTANCE_FIXTURE'],requiredContract:{type:'atlas-reasoning-contract-v1',version:1,authorityState:'ESTABLISHED'},requiredAuthority:{owners:['Owner'],permissions:['PHYSICS_VIEW','EVENT_EDIT']},evidence:{minimumFreshness:'CURRENT',requireAllCurrent:true},maximumRisk:'LOW',reversibilityRequired:true,limits:{windowMs:60*60_000,maximumExecutions:input.maximumExecutions||5,maximumConcurrent:input.maximumConcurrent||1,maximumPerTarget:input.maximumPerTarget||1},cooldownMs:input.cooldownMs??15*60_000,verificationRequired:true,suspension:{contraryEffects:1,repeatedNoChange:2},expiresAt:input.expiresAt,createdAt:input.now,updatedAt:input.now,audit:[event(input.id,'CREATED',input.actor,input.now,'Bounded Phase 14 draft created; no execution authority granted.')]};
 return{ok:true,state:{...state,policies:[policy,...state.policies]},policy:clone(policy)};
}

export function transitionAtlasAutomationPolicy(state:AtlasAutomationState,id:string,transition:'APPROVE'|'ENABLE'|'SUSPEND'|'DISABLE',actor:AtlasActionActor,source:AtlasAutomationActorSource,at:string,reason=''):AtlasAutomationResult{
 const current=state.policies.find(row=>row.id===id);if(!current)return denied(state,'POLICY_NOT_FOUND','Automation policy not found.');
 if(!actorAllowed(actor,source,current.propertyScope))return denied(state,source==='MODEL'?'MODEL_AUTHORITY_DENIED':'INSUFFICIENT_AUTHORITY','A human Owner with current governance authority is required.',current);
 if(parseTime(at)>=parseTime(current.expiresAt))return expireAtlasAutomationPolicy(state,id,at);
 const allowed=transition==='APPROVE'?current.lifecycle==='DRAFT':transition==='ENABLE'?current.lifecycle==='APPROVED':transition==='SUSPEND'?current.lifecycle==='ENABLED':['DRAFT','APPROVED','ENABLED','SUSPENDED'].includes(current.lifecycle);
 if(!allowed)return denied(state,'INVALID_TRANSITION',`${transition} is not valid from ${current.lifecycle}.`,current);
 const lifecycle:AtlasAutomationLifecycle=transition==='APPROVE'?'APPROVED':transition==='ENABLE'?'ENABLED':transition==='SUSPEND'?'SUSPENDED':'DISABLED';
 const approver=transition==='APPROVE'?{id:actor.id,name:actor.name,position:'Owner' as const}:current.approver;
 const next:AtlasAutomationPolicy={...current,lifecycle,approver,approvedAt:transition==='APPROVE'?at:current.approvedAt,enabledAt:transition==='ENABLE'?at:current.enabledAt,updatedAt:at,audit:[...current.audit,event(current.id,transition==='APPROVE'?'APPROVED':transition==='ENABLE'?'ENABLED':transition==='SUSPEND'?'SUSPENDED':'DISABLED',actor,at,reason.trim()||`Human ${transition.toLowerCase()} recorded.`)]};
 return{ok:true,state:replacePolicy(state,next),policy:clone(next)};
}

export function expireAtlasAutomationPolicy(state:AtlasAutomationState,id:string,at:string):AtlasAutomationResult{
 const current=state.policies.find(row=>row.id===id);if(!current)return denied(state,'POLICY_NOT_FOUND','Automation policy not found.');
 if(current.lifecycle==='EXPIRED')return{ok:true,state,policy:clone(current),duplicateSuppressed:true};
 const system={id:'house-os',name:'House OS'},next:AtlasAutomationPolicy={...current,lifecycle:'EXPIRED',updatedAt:at,audit:[...current.audit,event(current.id,'EXPIRED',system,at,'Policy expiry reached; automation authority removed.')]};return{ok:true,state:replacePolicy(state,next),policy:clone(next)};
}

export function refreshExpiredAtlasAutomationPolicies(state:AtlasAutomationState,at:string):AtlasAutomationState{
 let next=state;for(const policy of state.policies)if(policy.lifecycle!=='EXPIRED'&&parseTime(at)>=parseTime(policy.expiresAt)){const result=expireAtlasAutomationPolicy(next,policy.id,at);if(result.ok)next=result.state}return next;
}

export function evaluateAtlasAutomation(state:AtlasAutomationState,actionState:AtlasActionState,input:{policyId:string;proposalId:string;now:string;globalEnabled:boolean}):AtlasAutomationDecision{
 const policy=state.policies.find(row=>row.id===input.policyId),proposal=actionState.proposals.find(row=>row.id===input.proposalId),target=proposal&&actionState.targets.find(row=>row.id===proposal.target.id),now=parseTime(input.now);
 const executions=state.decisions.filter(row=>row.policyId===input.policyId&&row.executionStatus==='EXECUTED'),windowExecutions=executions.filter(row=>now-parseTime(row.decidedAt)<(policy?.limits.windowMs||0)),targetExecutions=executions.filter(row=>row.targetId===proposal?.target.id),equivalent=executions.filter(row=>row.targetId===proposal?.target.id&&row.actionClass===proposal?.actionClass).sort((a,b)=>parseTime(b.decidedAt)-parseTime(a.decidedAt))[0];
 const evidence=proposal?[...proposal.supportingEvidence.flatMap(row=>row.provenance),...proposal.relevantPhysics.flatMap(row=>row.provenance)]:[],contract=proposal?.reasoningContract.snapshot;
 const checks:AtlasAutomationCheck[]=[
  check('POLICY_EXISTS',Boolean(policy),'A matching policy exists.'),
  check('POLICY_ENABLED',Boolean(input.globalEnabled&&policy?.lifecycle==='ENABLED'),input.globalEnabled?'Policy must be enabled.':'AUTOMATION_ENABLED is false.'),
  check('POLICY_NOT_EXPIRED',Boolean(policy&&now<parseTime(policy.expiresAt)),'Policy expiry has not been reached.'),
  check('PROPERTY_MATCHES',Boolean(policy&&proposal&&policy.propertyScope.includes(proposal.propertyId)),'Proposal property is in scope.'),
  check('TARGET_TYPE_MATCHES',Boolean(policy&&proposal&&policy.allowedTargetTypes.includes(proposal.target.kind)&&proposal.domainContext.domainIds.every(id=>policy.domainScope.includes(id))), 'The synthetic target type and every proposal domain must be inside policy scope.'),
  check('ACTION_CLASS_ALLOWED',Boolean(policy&&proposal&&policy.allowedActionClasses.includes(proposal.actionClass as Exclude<AtlasActionClass,'ESCALATE'>)),'Action class is explicitly allowed.'),
  check('REASONING_CONTRACT_VALID',Boolean(proposal&&contract?.contractType==='atlas-reasoning-contract-v1'&&contract.schemaVersion===1&&!contract.actionStatus.actionExecuted&&!contract.actionStatus.operationalMutation&&atlasActionFingerprint(contract)===proposal.reasoningContract.fingerprint),'The frozen Phase 9 contract is valid and mutation-free.'),
  check('EVIDENCE_FRESH',Boolean(proposal&&evidence.length&&evidence.every(row=>row.freshness==='CURRENT')),'All supporting evidence must be current.'),
  check('AUTHORITY_VALID',Boolean(policy&&proposal&&contract?.authority.state==='ESTABLISHED'&&policy.approver&&policy.requiredAuthority.owners.includes(proposal.requiredAuthority.owner as 'Owner')&&policy.requiredAuthority.permissions.includes(proposal.requiredAuthority.permission as 'PHYSICS_VIEW'|'EVENT_EDIT')),'Deterministic authority and human policy approval are established.'),
  check('RISK_WITHIN_POLICY',Boolean(policy&&proposal&&rank[riskFor(proposal.actionClass)]<=rank[policy.maximumRisk]),'Derived action risk is within the fixed policy ceiling.'),
  check('REVERSIBILITY_VALID',Boolean(policy&&contract&&(!policy.reversibilityRequired||contract.proposedIntervention.reversible)),'The intervention is reversible.'),
  check('COOLDOWN_SATISFIED',Boolean(policy&&(!equivalent||now-parseTime(equivalent.decidedAt)>=policy.cooldownMs)),'No equivalent action is inside the cooldown.'),
  check('EXECUTION_LIMIT_AVAILABLE',Boolean(policy&&windowExecutions.length<policy.limits.maximumExecutions&&targetExecutions.length<policy.limits.maximumPerTarget&&actionState.proposals.filter(row=>row.automationAuthorization?.policyId===policy.id&&row.execution.status==='IN_PROGRESS').length<policy.limits.maximumConcurrent),'Window, target, and concurrency caps remain available.'),
  check('TARGET_STATE_VALID',Boolean(proposal&&target&&target.version===proposal.target.version&&atlasActionFingerprint(target)===proposal.target.stateFingerprint),'Current target equals the frozen target snapshot.'),
  check('ACTION_NOT_EXECUTED',Boolean(proposal&&proposal.execution.status==='NOT_STARTED'&&!state.decisions.some(row=>row.proposalId===proposal.id&&row.executionStatus==='EXECUTED')),'This governed action has not executed.'),
  check('VERIFICATION_EXISTS',Boolean(policy?.verificationRequired&&proposal?.expectedEffect.observable&&proposal.verificationPlan.dueAt&&proposal.verificationPlan.method.expectedEffectOccurred.trim()),'A machine-observable Phase 11 verification method exists.')
 ];
 const base={id:decisionId(input.policyId,input.proposalId),policyId:input.policyId,policyVersion:policy?.version||0,proposalId:input.proposalId,proposalFingerprint:proposal?proposalFingerprint(proposal):'missing',targetId:proposal?.target.id||'missing',actionClass:proposal?.actionClass||'ESCALATE',decidedAt:input.now,eligible:checks.every(row=>row.passed),checks};
 return{...base,executionStatus:base.eligible?'AUTHORIZED':'DENIED',fingerprint:atlasActionFingerprint(base)};
}

export function executeEligibleAtlasAutomation(state:AtlasAutomationState,actionState:AtlasActionState,input:{policyId:string;proposalId:string;now:string;globalEnabled:boolean;mode?:'SUCCESS'|'FAIL'|'UNKNOWN'}):AtlasAutomationResult{
 const previous=state.decisions.find(row=>row.id===decisionId(input.policyId,input.proposalId)&&row.executionStatus==='EXECUTED');
 if(previous){const proposal=actionState.proposals.find(row=>row.id===input.proposalId);return{ok:true,state,decision:clone(previous),actionState,actionResult:proposal?{ok:true,proposal:clone(proposal),state:actionState,duplicateSuppressed:true}:undefined,duplicateSuppressed:true}}
 const decision=evaluateAtlasAutomation(state,actionState,input),policy=state.policies.find(row=>row.id===input.policyId);
 if(!decision.eligible||!policy||!policy.approver){const next={...state,decisions:[decision,...state.decisions.filter(row=>row.id!==decision.id)]};return denied(next,'AUTOMATION_INELIGIBLE','One or more deterministic automation checks failed.',policy,decision,actionState)}
 const authorization:AtlasAutomationAuthorization={policyId:policy.id,policyVersion:policy.version,policyFingerprint:atlasActionFingerprint(policy),humanApprover:policy.approver,approvedAt:policy.approvedAt!,eligibilityDecisionId:decision.id,eligibilityFingerprint:decision.fingerprint,decidedAt:decision.decidedAt,checks:decision.checks.map(row=>row.name)};
 const actionResult=executeAutomatedAtlasAction(actionState,input.proposalId,{executor:{id:'house-os-automation',name:'House OS Automation'},authorization,now:input.now,mode:input.mode});
 if(!actionResult.ok)return denied({...state,decisions:[decision,...state.decisions.filter(row=>row.id!==decision.id)]},actionResult.code,actionResult.message,policy,decision,actionResult.state);
 const executed:AtlasAutomationDecision={...decision,executionStatus:'EXECUTED',receiptId:actionResult.proposal.execution.receiptId},nextPolicy:AtlasAutomationPolicy={...policy,updatedAt:input.now,audit:[...policy.audit,event(policy.id,'EXECUTION_AUTHORIZED',{id:'house-os-automation',name:'House OS Automation'},input.now,`${decision.id} authorized ${input.proposalId}; all 16 checks passed.`)]};
 return{ok:true,state:{...replacePolicy(state,nextPolicy),decisions:[executed,...state.decisions.filter(row=>row.id!==decision.id)]},policy:clone(nextPolicy),decision:clone(executed),actionResult,actionState:actionResult.state};
}

export function recordAtlasAutomationOutcome(state:AtlasAutomationState,input:{proposalId:string;verificationId:string;classification:string;at:string}):AtlasAutomationResult{
 const decision=state.decisions.find(row=>row.proposalId===input.proposalId&&row.executionStatus==='EXECUTED');if(!decision)return denied(state,'AUTOMATION_DECISION_NOT_FOUND','No automated execution lineage exists for this proposal.');
 const duplicate=state.outcomes.find(row=>row.verificationId===input.verificationId);if(duplicate)return{ok:true,state,duplicateSuppressed:true};
 const policy=state.policies.find(row=>row.id===decision.policyId);if(!policy)return denied(state,'POLICY_NOT_FOUND','Automation policy not found.');
 const outcome:AtlasAutomationOutcome={id:`outcome:${atlasActionFingerprint(input)}`,policyId:policy.id,proposalId:input.proposalId,verificationId:input.verificationId,classification:input.classification,recordedAt:input.at},outcomes=[outcome,...state.outcomes];
 const contrary=outcomes.filter(row=>row.policyId===policy.id&&row.classification==='CONTRARY_EFFECT_OBSERVED').length,noChange=outcomes.filter(row=>row.policyId===policy.id&&row.classification==='NO_MEANINGFUL_CHANGE').length,shouldSuspend=contrary>=policy.suspension.contraryEffects||noChange>=policy.suspension.repeatedNoChange;
 const system={id:'house-os-verification',name:'House OS Verification'},next:AtlasAutomationPolicy={...policy,lifecycle:shouldSuspend?'SUSPENDED':policy.lifecycle,updatedAt:input.at,audit:[...policy.audit,event(policy.id,'OUTCOME_RECORDED',system,input.at,`${input.classification} recorded from ${input.verificationId}; no alternative action created.`),...(shouldSuspend?[event(policy.id,'SUSPENDED',system,input.at,'Explicit verification threshold reached; human review is required.')]:[])]};
 return{ok:true,state:{...replacePolicy(state,next),outcomes},policy:clone(next)};
}
