import {birthdayCelebrationPlanningMoment,currentCelebrationPlan} from './birthday-celebration';
import {celebrationKey,momentExecutionDate} from '@/domain/birthday-celebration';
import {claimPlanRequest,planFingerprint,planUuid,planVersion,recordPlanReceipt} from './guest-moment-plan-request';
import {humanVerificationAttribution,isSystemAuthor} from './human-attribution-context';
import {assertBirthdayActionable,birthdayPlanningMoment,birthdayActivationIsActive,syncBirthdayActivationIfActive} from "@/server/birthday-activation-three-s";
import {getRequirementById} from "@/server/binding-store";
import {createHash,randomUUID} from "node:crypto";
import {hasPermission,type AccessProfile} from "@/config/access/permissions";
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {approveApproval,createApproval,currentApprovalAuthority,markApprovalPending} from "@/domain/approval";
import {applyGuestMomentCompletion,applyGuestMomentDecision,applyGuestMomentObservation,applyGuestMomentRetentionOptOut,guestMomentRetentionCleared,guestMomentKey,guestMomentSpendPolicy,type GuestMomentCompletionDisposition,type GuestMomentDecision,type GuestMomentFunction,type GuestMomentObservation,type GuestMomentRecord} from "@/domain/guest-moments";
import {requirementKey,type Requirement} from "@/domain/requirement";
import type {HouseRole,RuntimeState,TaskInstance} from "@/domain/types";
import {approvalPolicy,canActAtApprovalStep} from "@/server/approval-policy";
import {createApprovalRecord,getApproval,updateApprovalRecord} from "@/server/approval-store";
import {appendOperationalEvent,appendOperationalEventOnce,listOperationalEvents,getRequirementByKey,upsertRequirement} from "@/server/binding-store";
import {birthdayPreparationSourceRef,refreshBirthdayPreparationControls} from "@/server/guest-birthday-preparation-control";
import {getGuestMoment,readGuestMoments,readGuestMomentsForPrivacyCleanup,saveGuestMoment,saveGuestMomentState} from "@/server/guest-moment-store";
import {getSharedDocument,saveSharedDocument,type StoredUser} from "@/server/house-store";
import {normalizeGuestMomentState,guestMomentIsTerminal} from '@/domain/guest-moments';
import {liveSourceRefreshAllowed} from './live-source-policy';
import {requirementJson} from './requirement-json';

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const now=()=>new Date().toISOString();
const withinBirthdayExecutionWindow=(record:GuestMomentRecord)=>!momentExecutionDate(record)||Date.parse(momentExecutionDate(record)+'T12:00:00Z')<=Date.parse(birthdayCalendarDate(now())+'T12:00:00Z')+3*86400000;
const role=(owner:string):HouseRole=>{const value=owner.toLowerCase();if(value.includes("front"))return"RECEPTION";if(value.includes("bar"))return"BARTENDER";if(value.includes("activit"))return"VOLUNTEER_MANAGER";return"MANAGER";};
const versionToken=(value:string)=>value.replace(/[^a-z0-9]+/gi,"-").replace(/^-|-$/g,"");
const taskId=(key:string,decisionAt:string,fn:GuestMomentFunction)=>`GM-${versionToken(key).slice(-30)}-${versionToken(decisionAt).slice(-18)}-${versionToken(fn).toUpperCase()}`;
const validDeadline=(value:string)=>Number.isFinite(Date.parse(value))?value:undefined;
const basePolicy=(deadline:boolean,verificationPolicy:string):Requirement["policy"]=>({source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy,independentVerification:false,deadlinePolicy:deadline?"SOURCE":"NONE",escalationPolicy:[]});

function preparationKey(record:GuestMomentRecord){if(record.celebrationForKey||!record.birthdayDate)return null;const sourceRef=birthdayPreparationSourceRef(record.birthdayDate,record.reservationID,record.guestID);return requirementKey({propertyId:PROPERTY_ID,source:"GUEST",sourceRef,subjectType:"RESERVATION",subjectId:record.reservationID});}
async function preparationRequirement(record:GuestMomentRecord){const key=preparationKey(record);return key?getRequirementByKey(key):null;}
async function finalizePreparationRequirement(record:GuestMomentRecord,disposition:"PLAN_READY"|"PREFERS_NO_ATTENTION"|"MISSED",actor:string){if(record.activationRequirementId)return null;const requirement=await preparationRequirement(record);if(!requirement||requirement.id===record.activationRequirementId)return null;if(disposition==="MISSED"&&requirement.status==="VERIFIED")return requirement;const stamp=now(),success=disposition!=="MISSED",status=success?"VERIFIED" as const:"CANCELLED" as const,next:Requirement={...requirement,status,updatedAt:stamp,satisfiedAt:success?requirement.satisfiedAt||stamp:undefined,verification:success?requirement.verification||{...(!isSystemAuthor(actor)?await humanVerificationAttribution():{}),result:"VERIFIED",verifiedAt:stamp,verifiedBy:actor,reason:disposition==="PREFERS_NO_ATTENTION"?"Guest prefers no attention":"Factual context and a fitting plan were recorded"}:undefined};const saved=await upsertRequirement(next);await appendOperationalEvent({propertyId:PROPERTY_ID,eventType:success?"GUEST_MOMENT_PREPARATION_SATISFIED":"GUEST_MOMENT_PREPARATION_MISSED",source:"GUEST_MOMENT",sourceRef:record.key,entityType:"RESERVATION",entityId:record.reservationID,requirementId:saved.id,actor,correlationId:saved.key,payload:{guestMomentKey:record.key,disposition,status}});return saved;}

const executionSourceRef=(record:GuestMomentRecord,decision:GuestMomentDecision)=>`guest-moment-execution:${record.key}:${planVersion(decision)}`;
const workSourceRef=(record:GuestMomentRecord,decision:GuestMomentDecision,fn:GuestMomentFunction)=>`guest-moment-work:${record.key}:${planVersion(decision)}:${fn}`;
function executionKey(record:GuestMomentRecord,decision:GuestMomentDecision){return requirementKey({propertyId:PROPERTY_ID,source:"GUEST",sourceRef:executionSourceRef(record,decision),subjectType:"RESERVATION",subjectId:record.reservationID});}
function workKey(record:GuestMomentRecord,decision:GuestMomentDecision,fn:GuestMomentFunction){return requirementKey({propertyId:PROPERTY_ID,source:"GUEST",sourceRef:workSourceRef(record,decision,fn),subjectType:"RESERVATION",subjectId:record.reservationID});}
async function ensureExecutionRequirement(record:GuestMomentRecord,decision:GuestMomentDecision,actor:string){if(record.activationRequirementId){const governed=await getRequirementById(record.activationRequirementId);if(!governed)throw new Error("Governed Birthday Requirement is unavailable.");return governed;}const key=executionKey(record,decision),existing=await getRequirementByKey(key);if(existing)return existing;const stamp=now(),deadline=validDeadline(decision.readyBy),requirement:Requirement={id:decision.requestId?planUuid(key):randomUUID(),key,propertyId:PROPERTY_ID,source:"GUEST",sourceRef:executionSourceRef(record,decision),subjectType:"RESERVATION",subjectId:record.reservationID,observation:`Authorized Guest Moment · ${record.guestName} · ${decision.recommendation}`,requiredOutcome:"The authorized Guest Moment is actually delivered, or the guest explicitly prefers no attention. Approval or task completion alone does not satisfy this outcome.",priority:(record.sourceFacts?.birthdayInDays??99)<=1?"HIGH":"NORMAL",status:"OPEN",ownerFunction:"Front Desk",deadline,policy:basePolicy(Boolean(deadline),"HOUSE_OS · Guest Moment final disposition"),evidenceIds:[],createdAt:stamp,updatedAt:stamp};const saved=await upsertRequirement(requirement);await appendOperationalEvent({propertyId:PROPERTY_ID,eventType:"GUEST_MOMENT_EXECUTION_REQUIRED",source:"GUEST_MOMENT",sourceRef:record.key,entityType:"RESERVATION",entityId:record.reservationID,requirementId:saved.id,actor,correlationId:saved.key,payload:{preparationRequirementId:record.preparationRequirementId||null,estimatedSpendMxn:decision.estimatedSpendMxn,readyBy:decision.readyBy}});return saved;}
async function ensureWorkRequirement(record:GuestMomentRecord,decision:GuestMomentDecision,work:GuestMomentDecision["work"][number],executionRequirementId:string,actor:string){const key=workKey(record,decision,work.function),existing=await getRequirementByKey(key);if(existing)return existing;const stamp=now(),deadline=validDeadline(decision.readyBy),requirement:Requirement={id:decision.requestId?planUuid(key):randomUUID(),key,propertyId:PROPERTY_ID,source:"GUEST",sourceRef:workSourceRef(record,decision,work.function),subjectType:"RESERVATION",subjectId:record.reservationID,observation:`Guest Moment work · ${record.guestName} · ${work.function}`,requiredOutcome:work.outcome,priority:(record.sourceFacts?.birthdayInDays??99)<=1?"HIGH":"NORMAL",status:"OPEN",ownerFunction:work.function,deadline,policy:basePolicy(Boolean(deadline),"SELF"),evidenceIds:[],createdAt:stamp,updatedAt:stamp};const saved=await upsertRequirement(requirement);await appendOperationalEvent({propertyId:PROPERTY_ID,eventType:"GUEST_MOMENT_DEPARTMENT_REQUIREMENT_CREATED",source:"GUEST_MOMENT",sourceRef:record.key,entityType:"RESERVATION",entityId:record.reservationID,requirementId:saved.id,actor,correlationId:executionRequirementId,payload:{executionRequirementId,function:work.function,owner:work.owner,outcome:work.outcome}});return saved;}

async function writeMomentTasks(record:GuestMomentRecord,decision:GuestMomentDecision,executionRequirementId:string,actor:string){if(!decision.work.length)return[] as string[];const tasks:TaskInstance[]=[];for(const work of decision.work){const requirement=await ensureWorkRequirement(record,decision,work,executionRequirementId,actor);tasks.push({id:taskId(record.key,planVersion(decision),work.function),title:`${record.guestName} birthday · ${work.outcome}`,role:role(work.function),desiredOutcome:work.outcome,acceptanceCriteria:[`Matches the authorized birthday recommendation: ${decision.recommendation}`,"Spend may not exceed the authorized Guest Moment plan without a revised plan and authority",`Ready by ${decision.readyBy}`],evidencePolicy:"NONE",verificationPolicy:"SELF",status:"OPEN",owner:work.owner||work.function,dueAt:decision.readyBy,evidence:[],source:"REQUIREMENT",sourceRef:requirement.id,requirementId:requirement.id,scheduledDate:record.operatingDate,function:work.function});}
 for(let attempt=0;attempt<4;attempt++){const doc=await getSharedDocument("house");if(!doc?.state||typeof doc.state!=="object"||Array.isArray(doc.state))throw new Error("House work queue is unavailable.");const state=doc.state as RuntimeState,next=[...state.tasks],created:TaskInstance[]=[];for(const task of tasks){const previous=next.find(row=>row.id===task.id);if(previous){if(previous.requirementId!==task.requirementId)throw Error("Birthday work identity conflicts with another saved Requirement.");continue;}next.push(task);created.push(task);}if(!created.length)return tasks.map(task=>task.id);const saved=await saveSharedDocument("house",{...state,tasks:next},doc.revision,actor);if(saved.ok){await Promise.allSettled(created.map(task=>appendOperationalEvent({propertyId:PROPERTY_ID,eventType:"GUEST_MOMENT_WORK_CREATED",source:"GUEST_MOMENT",sourceRef:record.key,entityType:"TASK",entityId:task.id,requirementId:task.requirementId,actor,correlationId:executionRequirementId,payload:{function:task.function,owner:task.owner,outcome:task.desiredOutcome,dueAt:task.dueAt,executionRequirementId}})));return tasks.map(task=>task.id);}}
 throw new Error("House work changed on another device while creating Guest Moment work.");}

async function settleMomentTasks(record:GuestMomentRecord,actor:string,mode:"VERIFIED"|"REMOVE"){const ids=new Set(record.decision?.generatedTaskIds||[]);if(!ids.size)return;for(let attempt=0;attempt<4;attempt++){const doc=await getSharedDocument("house");if(!doc?.state||typeof doc.state!=="object"||Array.isArray(doc.state))return;const state=doc.state as RuntimeState,tasks=mode==="REMOVE"?state.tasks.filter(task=>!ids.has(task.id)):state.tasks.map(task=>ids.has(task.id)?{...task,status:"VERIFIED" as const,verifier:actor,rejectionReason:undefined}:task);const saved=await saveSharedDocument("house",{...state,tasks},doc.revision,actor);if(saved.ok){await appendOperationalEvent({propertyId:PROPERTY_ID,eventType:mode==="REMOVE"?"GUEST_MOMENT_WORK_WITHDRAWN":"GUEST_MOMENT_WORK_SATISFIED_BY_DELIVERY",source:"GUEST_MOMENT",sourceRef:record.key,entityType:"RESERVATION",entityId:record.reservationID,requirementId:record.executionRequirementId,actor,correlationId:record.executionRequirementId||record.key,payload:{taskIds:[...ids],reason:mode==="REMOVE"?"Guest Moment plan no longer requires this projected work":"Final Guest Moment delivery confirmed"}});return;}}throw new Error("House work changed while settling Guest Moment work.");}

async function settleExecutionRequirements(record:GuestMomentRecord,disposition:GuestMomentCompletionDisposition|"PLAN_REVISED",actor:string){const decision=record.decision;if(!decision)return;const execution=await getRequirementByKey(executionKey(record,decision)),stamp=now(),success=disposition==="COMPLETED"||disposition==="PREFERS_NO_ATTENTION";if(execution&&execution.id!==record.activationRequirementId&&execution.status!=="VERIFIED"&&execution.status!=="CANCELLED"){await upsertRequirement({...execution,status:success?"VERIFIED":"CANCELLED",updatedAt:stamp,satisfiedAt:success?stamp:undefined,verification:success?{...(!isSystemAuthor(actor)?await humanVerificationAttribution():{}),result:"VERIFIED",verifiedAt:stamp,verifiedBy:actor,reason:disposition==="PREFERS_NO_ATTENTION"?"Guest prefers no attention":"Guest Moment delivered"}:undefined});await appendOperationalEvent({propertyId:PROPERTY_ID,eventType:success?"GUEST_MOMENT_EXECUTION_SATISFIED":"GUEST_MOMENT_EXECUTION_CANCELLED",source:"GUEST_MOMENT",sourceRef:record.key,entityType:"RESERVATION",entityId:record.reservationID,requirementId:execution.id,actor,correlationId:execution.key,payload:{disposition}});}for(const work of decision.work){const child=await getRequirementByKey(workKey(record,decision,work.function));if(!child||child.status==="VERIFIED"||child.status==="CANCELLED")continue;const childSuccess=disposition==="COMPLETED";await upsertRequirement({...child,status:childSuccess?"VERIFIED":"CANCELLED",updatedAt:stamp,satisfiedAt:childSuccess?stamp:undefined,verification:childSuccess?{...(!isSystemAuthor(actor)?await humanVerificationAttribution():{}),result:"VERIFIED",verifiedAt:stamp,verifiedBy:actor,reason:"Overall Guest Moment delivery confirmed"}:undefined});}}

async function requestSpendApproval(record:GuestMomentRecord,decision:GuestMomentDecision,user:StoredUser,profile:AccessProfile){const spend=guestMomentSpendPolicy(decision.estimatedSpendMxn);if(!spend.approvalPolicyKey)return null;const policy=approvalPolicy(spend.approvalPolicyKey);if(!policy)throw new Error("Guest Moment spend approval policy is unavailable.");const actor={id:user.id,name:user.displayName},stamp=now(),approval=createApproval({id:randomUUID(),propertyId:PROPERTY_ID,policyKey:spend.approvalPolicyKey,dedupeKey:`guest-moment-spend:${record.key}:${planVersion(decision)}`,subjectType:"GUEST_MOMENT",subjectId:record.key,requiredDecision:`Authorize Guest Moment plan up to MXN ${decision.estimatedSpendMxn.toFixed(2)}`,impact:`Birthday hospitality plan for ${record.guestName}`,amount:decision.estimatedSpendMxn,recommendedAction:decision.plan,noDecisionConsequence:"Do not execute the spend-bearing Guest Moment plan until an authorized decision exists.",requestedBy:actor,requestedAt:stamp,dueAt:null,authorityChain:policy.authorityChain,metadata:{guestMomentKey:record.key,reservationID:record.reservationID,birthdayDate:record.birthdayDate,...(record.celebrationForKey?{celebrationForKey:record.celebrationForKey,celebrationDate:record.celebrationDate}:{})}});const created=await createApprovalRecord(approval,user.displayName);if(!created.created)return created.approval;const step=currentApprovalAuthority(approval),authorized=canActAtApprovalStep(profile,user.role,step);const updated=await updateApprovalRecord(approval.id,user.displayName,current=>authorized?approveApproval(current,actor,stamp,"Requester holds the approved Guest Moment spend authority."):markApprovalPending(current,actor,stamp,"Awaiting Guest Moment spend decision."));return updated?.approval||approval;}

async function activateAuthorizedPlan(record:GuestMomentRecord,actor:string):Promise<GuestMomentRecord>{if(!record.decision)throw new Error("Authorized Guest Moment has no plan.");const execution=await ensureExecutionRequirement(record,record.decision,actor),withExecution:GuestMomentRecord={...record,status:"AUTHORIZED",executionRequirementId:execution.id,requirementId:execution.id},generated=await writeMomentTasks(withExecution,record.decision,execution.id,actor);return{...withExecution,decision:{...record.decision,generatedTaskIds:generated}};}

const activationIntent=(r:GuestMomentRecord)=>JSON.stringify([r.key,r.reservationID,r.guestID,r.birthdayDate,r.celebrationForKey,r.celebrationDate,r.decision&&{...r.decision,generatedTaskIds:undefined}]);
const canActivate=(r:GuestMomentRecord)=>!guestMomentIsTerminal(r)&&r.personalizationRetention!=='DO_NOT_RETAIN'&&Boolean(r.decision&&!r.decision.legacySpendUnknown);
const workMaterialized=(r:GuestMomentRecord)=>Boolean(r.status==='AUTHORIZED'&&r.executionRequirementId&&r.decision&&r.decision.work.every(w=>r.decision!.generatedTaskIds.includes(taskId(r.key,planVersion(r.decision!),w.function))));
/** Withdraw only obsolete decision work, after durable preservation of its exact current human state. */
async function withdrawObsoleteBirthdayWork(record:GuestMomentRecord,actor:string){
 const decision=record.decision;if(!decision)return;
 const identities=new Map<string,string>();
 for(const work of decision.work){const requirement=await getRequirementByKey(workKey(record,decision,work.function));if(!requirement)throw Error('Obsolete birthday work Requirement is unavailable; work was preserved.');identities.set(taskId(record.key,planVersion(decision),work.function),requirement.id);}
 await settleExecutionRequirements(record,'PLAN_REVISED',actor);
 for(let attempt=0;attempt<4;attempt++){
  const doc=await getSharedDocument('house');if(!doc?.state||typeof doc.state!=='object'||Array.isArray(doc.state))throw Error('House work is unavailable; withdrawal was not confirmed.');
  const state=doc.state as RuntimeState,obsolete=state.tasks.filter(task=>identities.get(task.id)===task.requirementId&&task.source==='REQUIREMENT');
  if(!obsolete.length)return;
  for(const task of obsolete){
   const snapshot=requirementJson(task),digest=createHash('sha256').update(requirementJson([PROPERTY_ID,record.key,decision.decidedAt,task])!).digest('hex'),entityId=`birthday-work-withdrawal:${digest}`;
   // Managed event IDs are UUIDs; retain the full snapshot digest in the entity identity.
   const id=`${digest.slice(0,8)}-${digest.slice(8,12)}-8${digest.slice(13,16)}-${((parseInt(digest[16],16)&3)|8).toString(16)}${digest.slice(17,20)}-${digest.slice(20,32)}`;
   // A snapshot-specific entity identity prevents an earlier snapshot from satisfying a later CAS retry.
   await appendOperationalEventOnce({id,propertyId:PROPERTY_ID,eventType:'GUEST_MOMENT_WORK_WITHDRAWAL_SNAPSHOT',source:'GUEST_MOMENT',sourceRef:record.key,entityType:'TASK_SNAPSHOT',entityId,requirementId:task.requirementId,actor,correlationId:record.executionRequirementId||record.key,payload:{taskId:task.id,decisionAt:decision.decidedAt,reason:'Birthday plan changed during activation; obsolete authority withdrawn',task}});
   const readback=(await listOperationalEvents({requirementId:task.requirementId,entityType:'TASK_SNAPSHOT',entityId,limit:1}))[0];
   if(readback?.id!==id||readback.propertyId!==PROPERTY_ID||readback.sourceRef!==record.key||readback.payload.decisionAt!==decision.decidedAt||requirementJson(readback.payload.task)!==snapshot)throw Error('Birthday work history could not be confirmed; work was preserved.');
  }
  const withdrawn=new Set(obsolete.map(task=>task.id)),saved=await saveSharedDocument('house',{...state,tasks:state.tasks.filter(task=>!withdrawn.has(task.id)||identities.get(task.id)!==task.requirementId)},doc.revision,actor);
  if(saved.ok)return;
 }
 throw Error('Birthday work changed while withdrawing obsolete authority; its current work was preserved.');
}
function validatePlanApproval(record:GuestMomentRecord,approval:Awaited<ReturnType<typeof getApproval>>){
 const decision=record.decision!,policy=guestMomentSpendPolicy(decision.estimatedSpendMxn).approvalPolicyKey;
 if(!policy)return;
 if(!approval||approval.status!=='APPROVED'||approval.propertyId!==PROPERTY_ID||approval.subjectType!=='GUEST_MOMENT'||approval.subjectId!==record.key||approval.id!==decision.approvalId||approval.policyKey!==policy||decision.approvalPolicyKey!==policy||approval.amount!==decision.estimatedSpendMxn||approval.dedupeKey!==`guest-moment-spend:${record.key}:${planVersion(decision)}`||approval.metadata?.guestMomentKey!==record.key||approval.metadata?.reservationID!==record.reservationID||approval.metadata?.birthdayDate!==record.birthdayDate||record.celebrationForKey&&(approval.metadata?.celebrationForKey!==record.celebrationForKey||approval.metadata?.celebrationDate!==record.celebrationDate))throw Error('The saved approval does not authorize this exact current birthday plan. No activation was confirmed.');
}

/** One decision only. Deterministic work IDs and a decision fence make retries safe. */
async function activateSavedBirthdayPlan(key:string,actor:string,approvalId?:string){
 const original=await getGuestMoment(key);
 if(!original||!canActivate(original))throw Error('This birthday plan is unavailable, completed or privacy-restricted.');
 if(approvalId&&original.decision?.approvalId!==approvalId)throw Error('The approval belongs to a different birthday-plan version.');
 const approval=original.decision?.approvalId?await getApproval(original.decision.approvalId):null;
 validatePlanApproval(original,approval);
 if(!withinBirthdayExecutionWindow(original))return{state:'DEFERRED' as const,record:original};
 if(workMaterialized(original))return{state:'ALREADY_ACTIVE' as const,record:original};
 const checked=original.celebrationForKey?await currentCelebrationPlan(original):await birthdayPlanningMoment(key),intent=activationIntent(original);
 if(activationIntent(checked)!==intent||!canActivate(checked))throw Error('The birthday plan changed before activation. Review its current saved version.');
 const activated=await activateAuthorizedPlan(checked,actor);
 for(let attempt=0;attempt<4;attempt++){
  const doc=await getSharedDocument('guest-moments'),current=normalizeGuestMomentState(doc?.state)[key];
  if(!current||!canActivate(current)||activationIntent(current)!==intent){
   // The old decision's deterministic work cannot become authority for a replacement.
   await withdrawObsoleteBirthdayWork(activated,actor);
   throw Error('The birthday plan changed during activation. Its replacement was not authorized by the old decision.');
  }
  if(workMaterialized(current))return{state:'ALREADY_ACTIVE' as const,record:current};
  const next={...current,status:'AUTHORIZED' as const,executionRequirementId:activated.executionRequirementId,requirementId:activated.requirementId,decision:{...current.decision!,generatedTaskIds:activated.decision!.generatedTaskIds}};
  const saved=await saveSharedDocument('guest-moments',{...(doc?.state as Record<string,unknown>),[key]:next},doc?.revision??0,actor);
  if(saved.ok)return{state:'ACTIVATED' as const,record:normalizeGuestMomentState(saved.document.state)[key]};
 }
 throw Error('Birthday work was not confirmed because the saved record changed. Retry the same approval; do not create another plan.');
}

/** Called only after the existing authorized approval mutation; never from GET. */
export async function activateGuestMomentApproval(approvalId:string,actor:string){
 const approval=await getApproval(approvalId);
 if(!approval||approval.propertyId!==PROPERTY_ID||approval.subjectType!=='GUEST_MOMENT'||approval.status!=='APPROVED'||!['GUEST_MOMENT_SPEND_GM','GUEST_MOMENT_SPEND_OWNER'].includes(approval.policyKey))throw Error('An approved Guest Moment spend decision for this property is required.');
 return activateSavedBirthdayPlan(approval.subjectId,actor,approval.id);
}

/** Deferred plans use the existing leased five-minute mutation phase, not a new timer. */
export async function reconcileDeferredBirthdayPlans(){
 if(!liveSourceRefreshAllowed('CLOUDBEDS',PROPERTY_ID))throw Error('Scheduled birthday source capability required.');
 const date=birthdayCalendarDate(now()),records=Object.values((await readGuestMoments()).state);let activated=0;
 for(const record of records){
  if(!canActivate(record)||!momentExecutionDate(record)||momentExecutionDate(record)!<date||!withinBirthdayExecutionWindow(record)||workMaterialized(record)||!['AUTHORIZED','AWAITING_APPROVAL'].includes(record.status))continue;
  const approval=record.decision?.approvalId?await getApproval(record.decision.approvalId):null;
  if(guestMomentSpendPolicy(record.decision!.estimatedSpendMxn).approvalPolicyKey&&approval?.status!=='APPROVED')continue;
  const result=await activateSavedBirthdayPlan(record.key,'SYSTEM · Scheduled birthday plan activation');if(result.state==='ACTIVATED')activated++;
 }
 return{activated};
}

export async function refreshBirthdayGuestMoments(){if(await birthdayActivationIsActive()){await syncBirthdayActivationIfActive();return(await readGuestMoments()).state;}const refreshed=await refreshBirthdayPreparationControls(),existing=(await readGuestMoments()).state,updates:Record<string,GuestMomentRecord>={},requirementByRef=new Map(refreshed.requirements.map(requirement=>[requirement.sourceRef,requirement]));for(const candidate of refreshed.candidates){const key=guestMomentKey(candidate.reservationID,candidate.guestID,candidate.guestName),current=existing[key],sourceRef=birthdayPreparationSourceRef(candidate.birthdayDate,candidate.reservationID,candidate.guestID),requirement=requirementByRef.get(sourceRef),stamp=now(),preparationRequirementId=requirement?.id||current?.preparationRequirementId||current?.requirementId;updates[key]={...(current||{key,kind:"BIRTHDAY" as const,reservationID:candidate.reservationID,guestID:candidate.guestID,guestName:candidate.guestName,birthdayDate:candidate.birthdayDate,operatingDate:refreshed.date,createdAt:stamp,status:"OBSERVING" as const,observations:[],personalizationRetention:"ALLOWED" as const}),reservationID:candidate.reservationID,guestID:candidate.guestID,guestName:candidate.guestName,birthdayDate:candidate.birthdayDate,operatingDate:refreshed.date,sourceFacts:{source:"CLOUDBEDS",reservationID:candidate.reservationID,guestID:candidate.guestID,guestName:candidate.guestName,birthdayDate:candidate.birthdayDate,birthdayInDays:candidate.birthdayInDays,checkIn:candidate.checkIn,checkOut:candidate.checkOut,status:candidate.status,capturedAt:stamp},contextDueAt:requirement?.deadline||null,preparationRequirementId,requirementId:current?.executionRequirementId||preparationRequirementId};}if(Object.keys(updates).length)await saveGuestMomentState(updates,"SYSTEM · Cloudbeds birthday anticipation");return(await readGuestMoments()).state;}

/** Read approval truth without creating Requirements, work or audit records on page opening. */
export async function readGuestMomentApprovalState(){
 const {state}=await readGuestMoments();
 return Object.fromEntries(await Promise.all(Object.entries(state).map(async([key,record])=>{
  if(record.status!=='AWAITING_APPROVAL'||!record.decision?.approvalId)return[key,record];
  const approval=await getApproval(record.decision.approvalId);
  return[key,approval?.status==='APPROVED'?{...record,status:'AUTHORIZED' as const}:approval?.status==='DECLINED'?{...record,status:'PLAN_READY' as const}:record];
 })));
}

export async function reconcileGuestMomentApprovals(actor="SYSTEM · Guest Moment approval reconciliation"){const state=await refreshBirthdayGuestMoments();for(const record of Object.values(state)){if(record.status!=="AWAITING_APPROVAL"||!record.decision?.approvalId)continue;const approval=await getApproval(record.decision.approvalId);if(approval?.status==="DECLINED"){await saveGuestMoment({...record,status:"PLAN_READY"},actor);await appendOperationalEvent({propertyId:PROPERTY_ID,eventType:"GUEST_MOMENT_SPEND_DECLINED",source:"APPROVAL",sourceRef:approval.id,entityType:"RESERVATION",entityId:record.reservationID,requirementId:record.preparationRequirementId,actor,correlationId:record.preparationRequirementId||record.key,payload:{guestMomentKey:record.key,amount:approval.amount??null}});continue;}if(approval?.status!=="APPROVED")continue;if(!withinBirthdayExecutionWindow(record))continue;await activateGuestMomentApproval(approval.id,actor);}return(await readGuestMoments()).state;}

export async function addGuestMomentObservation(input:{key:string;requestId?:string;sourceFunction:GuestMomentFunction;actualContext:GuestMomentObservation["actualContext"];socialContext:GuestMomentObservation["socialContext"];note:string},user:StoredUser){
 await assertBirthdayActionable(input.key);
 let record=await getGuestMoment(input.key);
 if(!record){
  try{record=(await refreshBirthdayGuestMoments())[input.key]||null;}
  catch{throw Error("Observation was not saved because current Cloudbeds birthday truth could not be verified. Refresh and try again.");}
 }
 if(!record)throw Error("Observation was not saved because this guest is not an eligible birthday Guest Moment in current Cloudbeds truth.");
 if(record.personalizationRetention==="DO_NOT_RETAIN")throw Error("This guest asked House OS not to retain personalization context.");
 const hash=input.requestId&&createHash('sha256').update(JSON.stringify([PROPERTY_ID,input.key,user.id,input.requestId])).digest('hex');
 const id='GMO-'+(hash||randomUUID());
 const same=(o:GuestMomentObservation)=>o.sourceFunction===input.sourceFunction&&o.actualContext===input.actualContext&&o.socialContext===input.socialContext&&o.note===input.note;
 const prior=record.observations.find(row=>row.id===id);
 const observation=prior||{id,sourceFunction:input.sourceFunction,actor:user.displayName,createdAt:now(),actualContext:input.actualContext,socialContext:input.socialContext,note:input.note};
 if(prior&&!same(prior))throw Error("This observation was submitted with different details.");
 const saved=prior?record:(await saveGuestMoment(applyGuestMomentObservation(record,observation),user.displayName)).record;
 const committed=saved.observations.find(row=>row.id===id);
 if(!committed||!same(committed))throw Error("The observation could not be confirmed with these details.");
 const event={propertyId:PROPERTY_ID,eventType:"GUEST_MOMENT_OBSERVATION_ADDED",source:"HOUSE_OS",sourceRef:record.key,entityType:"RESERVATION",entityId:record.reservationID,requirementId:record.preparationRequirementId||record.requirementId,actor:user.displayName,correlationId:record.preparationRequirementId||record.key,payload:{sourceFunction:input.sourceFunction,actualContext:input.actualContext,socialContext:input.socialContext,noteRetained:Boolean(input.note.trim()),...(hash?{operationId:input.requestId}:{})}};
 if(hash){
  const eventId=[hash.slice(0,8),hash.slice(8,12),'5'+hash.slice(13,16),'8'+hash.slice(17,20),hash.slice(20,32)].join('-');
  await appendOperationalEventOnce({...event,id:eventId,occurredAt:committed.createdAt},'replayed-operation');
 }else await appendOperationalEvent(event);
 return saved;
}

export type GuestMomentPlanInput={key:string;celebrationDate?:string;requestId?:string;fact:string;recommendation:string;plan:string;owner:string;readyBy:string;estimatedSpendMxn:number;work:GuestMomentDecision["work"]};
export async function decideGuestMoment(input:GuestMomentPlanInput,user:StoredUser,profile:AccessProfile){
 const key=input.celebrationDate?celebrationKey(input.key):input.key;
 const fingerprint=planFingerprint([input.key,input.celebrationDate||null,input.fact,input.recommendation,input.plan,input.owner,input.readyBy,input.estimatedSpendMxn,input.work]);
 const previous=await getGuestMoment(key);
 if(input.requestId&&previous?.decision?.requestId===input.requestId){
  if(previous.decision.requestActorId!==user.id||previous.decision.requestFingerprint!==fingerprint)throw Error('This save request belongs to different plan content or another account.');
  let confirmed=previous;
  if(previous.status==='AUTHORIZED'&&canActivate(previous)&&withinBirthdayExecutionWindow(previous)&&!workMaterialized(previous))confirmed=(await activateSavedBirthdayPlan(key,user.displayName)).record;
  await recordPlanReceipt(confirmed,user.displayName);
  return{record:confirmed,approval:confirmed.decision?.approvalId?await getApproval(confirmed.decision.approvalId):null};
 }
 const record=input.celebrationDate?await birthdayCelebrationPlanningMoment(input.key,input.celebrationDate):await birthdayPlanningMoment(input.key);
 // Validate all human content before reserving an intent or withdrawing work.
 const draft:GuestMomentDecision={requestId:input.requestId,requestActorId:input.requestId?user.id:undefined,requestFingerprint:input.requestId?fingerprint:undefined,fact:input.fact,recommendation:input.recommendation,plan:input.plan,owner:input.owner,readyBy:input.readyBy,estimatedSpendMxn:input.estimatedSpendMxn,legacySpendUnknown:false,decidedAt:now(),decidedBy:user.displayName,work:input.work,generatedTaskIds:[]};
 applyGuestMomentDecision(record,draft);
 if(input.requestId)draft.decidedAt=await claimPlanRequest(key,input.requestId,user.id,user.displayName,fingerprint);
 if(record.decision&&draft.decidedAt<record.decision.decidedAt)throw Error('A newer plan is already saved. Review it before making another change.');
 if(record.executionRequirementId&&record.decision)await withdrawObsoleteBirthdayWork(record,user.displayName);
 let next:GuestMomentRecord=applyGuestMomentDecision({...record,executionRequirementId:undefined,requirementId:record.preparationRequirementId||record.requirementId},draft);
 const preparation=await finalizePreparationRequirement(next,"PLAN_READY",user.displayName);
 next={...next,preparationRequirementId:preparation?.id||next.preparationRequirementId,requirementId:preparation?.id||next.requirementId};
 const approval=await requestSpendApproval(next,next.decision!,user,profile);
 if(approval)next={...next,decision:{...next.decision!,approvalId:approval.id,approvalPolicyKey:approval.policyKey as GuestMomentDecision["approvalPolicyKey"]},status:approval.status==="APPROVED"?"AUTHORIZED":"AWAITING_APPROVAL"};
 const initial=await saveGuestMoment(next,user.displayName);
 if(initial.record.decision?.decidedAt!==draft.decidedAt||initial.record.decision?.requestId!==draft.requestId)throw Error("Another plan changed during this save. Reopen before retrying.");
 const saved=initial.record.status==='AUTHORIZED'&&withinBirthdayExecutionWindow(initial.record)?{record:(await activateSavedBirthdayPlan(key,user.displayName)).record}:initial;
 if(input.requestId&&(saved.record.decision?.requestId!==input.requestId||saved.record.decision.requestActorId!==user.id))throw Error('Another plan changed during this save. Reopen the canonical record; this save was not confirmed.');
 await recordPlanReceipt(saved.record,user.displayName);
 if(!record.celebrationForKey&&(record.sourceFacts?.birthdayInDays??Infinity)<=3)await syncBirthdayActivationIfActive();
 return{record:(await getGuestMoment(record.key))||saved.record,approval};
}

export async function completeGuestMoment(input:{key:string;disposition:GuestMomentCompletionDisposition;actualSpendMxn?:number;guestResponse?:string;reason?:string;recognitionRecorded?:boolean;preference?:"WANTS_ATTENTION"|"NO_ATTENTION"|"UNKNOWN";mandatoryPlanActionsComplete?:boolean},user:StoredUser){const prior=await getGuestMoment(input.key);if(prior&&!withinBirthdayExecutionWindow(prior))throw new Error("An advance plan can be prepared now; execution remains inside the existing birthday window.");if(prior?.celebrationForKey){await currentCelebrationPlan(prior);if(momentExecutionDate(prior)!==birthdayCalendarDate(now()))throw Error("A linked celebration can be recorded as delivered only on its planned date within the confirmed active stay.");}else await assertBirthdayActionable(input.key);
 const quiet=input.disposition==="PREFERS_NO_ATTENTION";
 if(quiet&&(input.recognitionRecorded!==true||input.preference!=="NO_ATTENTION"))throw new Error("Confirm recognition and the guest’s preference before recording no attention.");
 // Use the same exact, current stay proof as planning. Declining a birthday
 // should never activate spend or depend on a refresh of other guests' plans.
 const directPreference=quiet&&!prior?.celebrationForKey&&!prior?.activationRequirementId&&prior?.personalizationRetention!=="DO_NOT_RETAIN";
 if(prior?.celebrationForKey){
  if(prior.decision?.approvalId&&!quiet){
   const approval=await getApproval(prior.decision.approvalId);
   if(approval?.status==="APPROVED")await activateGuestMomentApproval(approval.id,user.displayName);
  }
 }else if(!quiet)await reconcileGuestMomentApprovals();
 else if(!directPreference)await refreshBirthdayGuestMoments();
 const record=directPreference?await birthdayPlanningMoment(input.key):await getGuestMoment(input.key);
 if(!record)throw new Error("Guest Moment not found.");if(!withinBirthdayExecutionWindow(record))throw new Error("An advance plan can be prepared now; execution remains inside the existing birthday window.");if(record.activationRequirementId&&(input.disposition==="COMPLETED"||input.disposition==="PREFERS_NO_ATTENTION")){if(input.recognitionRecorded!==true||input.preference!==(input.disposition==="COMPLETED"?"WANTS_ATTENTION":"NO_ATTENTION")||(input.disposition==="COMPLETED"&&input.mandatoryPlanActionsComplete!==true))throw new Error("Record birthday recognition, the guest preference and required plan execution before completing this Birthday Activation.");}const approval=record.decision?.approvalId?await getApproval(record.decision.approvalId):null,completion={recognitionRecorded:input.recognitionRecorded,preference:input.preference,mandatoryPlanActionsComplete:input.mandatoryPlanActionsComplete,disposition:input.disposition,completedAt:now(),completedBy:user.displayName,actualSpendMxn:input.actualSpendMxn,guestResponse:input.guestResponse,reason:input.reason},next=applyGuestMomentCompletion(record,completion,approval?.status);if(next.status==="COMPLETED"){await settleMomentTasks(record,user.displayName,"VERIFIED");await settleExecutionRequirements(record,"COMPLETED",user.displayName);}else if(next.status==="PREFERS_NO_ATTENTION"){await settleMomentTasks(record,user.displayName,"REMOVE");await settleExecutionRequirements(record,"PREFERS_NO_ATTENTION",user.displayName);await finalizePreparationRequirement(record,"PREFERS_NO_ATTENTION",user.displayName);}else{await settleMomentTasks(record,user.displayName,"REMOVE");await settleExecutionRequirements(record,"MISSED",user.displayName);await finalizePreparationRequirement(record,"MISSED",user.displayName);}const saved=await saveGuestMoment(next,user.displayName);await appendOperationalEvent({propertyId:PROPERTY_ID,eventType:`GUEST_MOMENT_${next.status}`,source:"HOUSE_OS",sourceRef:record.key,entityType:"RESERVATION",entityId:record.reservationID,requirementId:record.executionRequirementId||record.preparationRequirementId,actor:user.displayName,correlationId:record.executionRequirementId||record.preparationRequirementId||record.key,payload:{disposition:next.status,actualSpendMxn:input.actualSpendMxn??null,guestResponseRecorded:Boolean(input.guestResponse?.trim()),reason:input.reason||null}});if(!record.celebrationForKey)await syncBirthdayActivationIfActive();return(await getGuestMoment(record.key))||saved.record;}

export async function optOutGuestMomentRetention(key:string,user:StoredUser){const record=(await readGuestMomentsForPrivacyCleanup()).state[key];if(!record)throw new Error("Guest Moment not found.");if(record.personalizationRetention!=="DO_NOT_RETAIN"&&!["COMPLETED","MISSED","LATE_DISCOVERY"].includes(record.status)){await settleMomentTasks(record,user.displayName,"REMOVE");await settleExecutionRequirements(record,"PREFERS_NO_ATTENTION",user.displayName);await finalizePreparationRequirement(record,"PREFERS_NO_ATTENTION",user.displayName);}const next=applyGuestMomentRetentionOptOut(record,user.displayName),saved=await saveGuestMoment(next,user.displayName);const fresh=await getSharedDocument("guest-moments"),canonical=(fresh?.state as Record<string,GuestMomentRecord>|undefined)?.[key];if(!guestMomentRetentionCleared(canonical))throw new Error("Personalization removal could not be confirmed in canonical storage. Refresh and try again.");await appendOperationalEvent({propertyId:PROPERTY_ID,eventType:"GUEST_MOMENT_PERSONALIZATION_RETENTION_OPT_OUT",source:"HOUSE_OS",sourceRef:record.key,entityType:"RESERVATION",entityId:record.reservationID,requirementId:record.executionRequirementId||record.preparationRequirementId,actor:user.displayName,correlationId:record.executionRequirementId||record.preparationRequirementId||record.key,payload:{personalizationRetention:"DO_NOT_RETAIN"}});const linked=await readGuestMomentsForPrivacyCleanup();for(const child of Object.values(linked.state).filter(r=>r.celebrationForKey===key&&!guestMomentRetentionCleared(linked.rawState?.[r.key])))await optOutGuestMomentRetention(child.key,user);return {...saved.record,...canonical};}

export function canManageGuestMoment(profile:AccessProfile){return hasPermission(profile,"GUEST_MOMENTS_VIEW");}
