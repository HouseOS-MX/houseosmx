import {lifecyclePolicyFor,requirementServiceDate} from './requirement-lifecycle-policy';
import {activeRequirement,type Requirement} from './requirement';
import {applyRequirementLifecycle,type RequirementLifecycleControl} from './requirement-lifecycle';
import type {GuestCase,TaskInstance} from './types';
import {routineLateCheckoutRequirementRetirement,LATE_CHECKOUT_STANDARD_ID} from './late-checkout-workflow';
import {roomMoveCurrentProof} from './room-move-current-proof';
import {commissioningRoomMoveHistory,untouchedAutomaticRoomMoveTask} from './commissioning-room-move';
import {retainedRequirement,turnoverCurrentDemand} from './turnover-current-demand';
import type {CloudbedsWorkState} from './cloudbeds-work';
import {housekeepingCalendarDate} from './housekeeping-day-view';
import {noShowCurrentAssessment,type NoShowCurrentSource} from './no-show-current';

export type RequirementSourceEvidence={
 propertyId:string; operatingDate:string; serviceDate:string; refreshedAt:string;
 freshness:'LIVE'|'STALE'|'UNAVAILABLE'|'PARTIAL'|'UNKNOWN'; complete:boolean; authoritative:boolean;
 currentSourceRefs:ReadonlySet<string>; currentStayoverRefs:ReadonlySet<string>;
 /** Canonical creation population. Arrival readiness covered by a turnover
  * has no separate Requirement; retain the broader refs above for protection. */
 requiredCanonicalSourceRefs?:ReadonlySet<string>;
 /** Exact released, unoccupied current occurrences from C2, with normalized
  * work/acceptance from the same operating date. No staffing dependency. */
 currentTurnovers?:Record<string,{unitId:string;houseRoomId:string;workStatus:CloudbedsWorkState['status'];verifiedReady:boolean;blocked:boolean}>;
 /** A confirmed new departure/move, rather than a newly dated vacant-dirty row. */
 turnoverSuccessorRefs?:ReadonlySet<string>;
 /** Exact physical mapping from the same authoritative PMS snapshot. This does
  * not certify READY and cannot retire a standing blocked-unit obligation. */
 physicalUnits?:Record<string,{houseRoomId:string|null;mappingConfidence:string}>;
};
/** Retained confirmation of an ended routine window, never live/execution authority. */
export type RequirementServiceWindowEvidence={purpose:'ENDED_ROUTINE_WINDOW_ONLY';propertyId:string;serviceDate:string;refreshedAt:string;complete:boolean;authoritative:boolean};
export type RequirementCurrentContext={
 operatingDate:string|null; source:RequirementSourceEvidence|null; guestCases:GuestCase[];
 controls?:Record<string,RequirementLifecycleControl>; at?:string;
 tasks?:TaskInstance[]; rooms?:Record<string,string>;
 /** Read-only handoff protection from the already-loaded dated work document.
  * Missing proof is distinct from a confirmed empty saved-work registry. */
 recordedWorkSourceRefs?:ReadonlySet<string>;
 linkedRequirements?:Requirement[];
 commissioningBaselineRetiredIds?:ReadonlySet<string>;
 retainedServiceWindow?:RequirementServiceWindowEvidence|null;
 noShowSource?:NoShowCurrentSource|null;
};
export type RequirementRelevance={requirement:Requirement;category:string;disposition:'CURRENT'|'HISTORICAL'|'UNCERTAIN'|'HISTORY'|'SCHEDULED';reason:string;reasonCode:string;classification:'CLASSIFIED'|'UNKNOWN / NEEDS POLICY';policyId:string;actionable:boolean};
const datePattern=/^\d{4}-\d{2}-\d{2}$/;
const physicalUnit=(ref:string)=>/^turnover-\d{4}-\d{2}-\d{2}-(.+?)(?::move:|_prior$|$)/.exec(ref)?.[1]??null;

export const requirementLifecycleCategory=(row:Requirement)=>lifecyclePolicyFor(row).id;

/** Due/current execution is distinct from retained future scheduling or waiting
 * for a prerequisite. No history or elapsed-time heuristic is used here. */
export function requirementNeedsAttention(row:Requirement,context:Pick<RequirementCurrentContext,'operatingDate'|'controls'|'at'>={operatingDate:null}){
 if(!activeRequirement(row)||row.policy.creationIssue)return false;
 if(row.status==='WAITING_DEPENDENCY')return false;
 if(row.status==='DEFERRED'){
  const scheduled=context.controls?.[row.id]?.deferral?.scheduledAt;
  return Boolean(scheduled&&Date.parse(scheduled)<=Date.parse(context.at||new Date().toISOString()));
 }
 const future=/^future-occupancy:(\d{4}-\d{2}-\d{2})$/.exec(row.sourceRef)?.[1]
  ||/^stayover:[^:]+:[^:]+:(\d{4}-\d{2}-\d{2})$/.exec(row.sourceRef)?.[1]
  ||/^(?:turnover|arrival-ready|departure-reconcile|occupancy-reconcile)-(\d{4}-\d{2}-\d{2})-/.exec(row.sourceRef)?.[1]
  ||/^guest-data-completeness:(\d{4}-\d{2}-\d{2})$/.exec(row.sourceRef)?.[1];
 return !(future&&context.operatingDate&&future>context.operatingDate);
}

export function requirementSourceEstablished(context:RequirementCurrentContext,propertyId:string){
 const source=context.source;
 return Boolean(source&&source.propertyId===propertyId&&source.freshness==='LIVE'&&source.authoritative&&source.complete
  &&context.operatingDate&&datePattern.test(context.operatingDate)&&source.serviceDate===context.operatingDate&&source.operatingDate===context.operatingDate);
}

/** Reporting retirement cannot prevent genuine new physical work. This is a
 * separate, exact-source execution projection, not permission or READY authority.
 * Callers must retain their normal actor, assignment, block and action guards. */
export function baselineTurnoverExecution(rows:Requirement[],context:RequirementCurrentContext,sourceRef:string){
 const stored=rows.find(row=>row.source==='CLOUDBEDS'&&row.sourceRef===sourceRef);
 if(!stored||!/^turnover-\d{4}-\d{2}-\d{2}-/.test(sourceRef)||!context.commissioningBaselineRetiredIds?.has(stored.id)
  ||!requirementSourceEstablished(context,stored.propertyId))return null;
 const physical=context.source?.currentTurnovers?.[sourceRef];
 // A linked physical hold must remain reportable/clearable. This projection
 // grants no execution authority: START retains its separate physical-block
 // denial, while CLEAR requires C's fresh exact-unit vacancy/release proof.
 if(!physical||physical.verifiedReady)return null;
 const decision=planCurrentRequirementDemand(rows,{...context,commissioningBaselineRetiredIds:undefined}).decisions.find(row=>row.requirement.id===stored.id);
 return decision?.disposition==='CURRENT'&&decision.reasonCode==='SOURCE_CURRENT_TURNOVER'&&!decision.requirement.policy.creationIssue?decision.requirement:null;
}

function humanProtection(row:Requirement,context:RequirementCurrentContext){
 const control=context.controls?.[row.id];
 return Boolean(row.policy.creationIssue||control?.block||control?.dispute||control?.deferral||control?.dependencyIds?.length
  ||['BLOCKED','DISPUTED','DEFERRED','WAITING_DEPENDENCY'].includes(row.status));
}

/** A confirmed daily service window cannot become today's untouched routine
 * work again just because the confirming snapshot later becomes stale. This
 * is history only, never completion, current occupancy or execution authority. */
function priorRoutineStayoverHistory(row:Requirement,context:RequirementCurrentContext){
 if(row.source!=='CLOUDBEDS'||row.policy.source!=='PUBLISHED_STANDARD'||row.policy.standardId!=='std-stayover-clean'
  ||row.status!=='OPEN'||row.assignedPersonId||row.evidenceIds.length||row.verification||row.satisfiedAt
  ||row.eventId||row.maintenanceId||row.guestCaseId||row.relatedRequirementIds?.length||humanProtection(row,context))return false;
 return priorRoutineWindow(row,context);
}

/** Shared with the dashboard's compact, untouched stayover candidates.
 * The database proves the static conditions above. Only this context can
 * establish the service date and rule out a current physical consequence. */
export function priorRoutineWindow(row:Pick<Requirement,'id'|'propertyId'|'sourceRef'|'roomId'>,context:RequirementCurrentContext){
 const source=context.retainedServiceWindow??context.source,match=/^stayover:[^:]+:([^:]+):(\d{4}-\d{2}-\d{2})$/.exec(row.sourceRef),date=context.operatingDate;
 const validDay=(value:string)=>datePattern.test(value)&&Number.isFinite(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;
 const confirmedAt=Date.parse(source?.refreshedAt||''),observedAt=Date.parse(context.at||new Date().toISOString());
 if(!source||!match||!date||!validDay(date)||!validDay(match[2])||match[2]>=date||source.propertyId!==row.propertyId
  ||!source.authoritative||!source.complete||!validDay(source.serviceDate)||match[2]>=source.serviceDate||('operatingDate' in source&&!validDay(source.operatingDate))
  ||('purpose' in source?source.purpose!=='ENDED_ROUTINE_WINDOW_ONLY':!['LIVE','STALE','UNAVAILABLE'].includes(source.freshness))
  ||!Number.isFinite(confirmedAt)||!Number.isFinite(observedAt)||confirmedAt>observedAt
  ||source.serviceDate>housekeepingCalendarDate(new Date(confirmedAt)))return false;
 if(context.controls?.[row.id])return false;
 if(row.roomId&&['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].includes(context.rooms?.[row.roomId]||''))return false;
 if((context.tasks||[]).some(task=>task.requirementId===row.id||task.sourceRef===row.id||task.sourceRef===row.sourceRef))return false;
 if(context.guestCases.some(record=>record.status!=='RESOLVED'&&record.containment&&Boolean(row.roomId)&&record.roomId===row.roomId))return false;
 return true;
}

/** An ended no-show event stays history after its confirming source expires.
 * The retained same-day window is not current occupancy or execution authority.
 * Every existing case, lifecycle and material-consequence guard still applies. */
function retainedNoShowHistory(row:Requirement,context:RequirementCurrentContext,rows:Requirement[],byId:ReadonlyMap<string,Requirement>){
 const window=context.retainedServiceWindow,date=context.operatingDate,source=context.source;
 const validDay=(value:string|null|undefined)=>Boolean(value&&datePattern.test(value)&&Number.isFinite(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value);
 const confirmedAt=Date.parse(window?.refreshedAt||''),observedAt=Date.parse(context.at||new Date().toISOString());
 if(!window||window.purpose!=='ENDED_ROUTINE_WINDOW_ONLY'||window.propertyId!==row.propertyId||!window.authoritative||!window.complete
  ||!date||!validDay(date)||window.serviceDate!==date||!Number.isFinite(confirmedAt)||!Number.isFinite(observedAt)||confirmedAt>observedAt
  ||window.serviceDate>housekeepingCalendarDate(new Date(confirmedAt)))return false;
 if(source&&(!source.complete||!source.authoritative||source.propertyId!==window.propertyId||source.serviceDate!==date||source.operatingDate!==date
  ||source.refreshedAt!==window.refreshedAt||!['LIVE','STALE','UNAVAILABLE'].includes(source.freshness)))return false;
 if(row.roomId&&['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].includes(context.rooms?.[row.roomId]||'')
  ||row.eventId||row.maintenanceId||humanProtection(row,context)||(row.relatedRequirementIds||[]).some(id=>!byId.has(id)))return false;
 const guestCase=context.guestCases.find(record=>record.id===(row.guestCaseId||row.sourceRef));
 if(!guestCase||(row.policy.guestCaseVersion??0)>(guestCase.lifecycleVersion??0))return false;
 const represented=(kind:string)=>rows.some(other=>other.propertyId===row.propertyId&&other.sourceRef===`guest-consequence:${kind}:${guestCase.id}`&&activeRequirement(other));
 if(guestCase.containment||guestCase.blockedUnitIds?.length||guestCase.conduct||guestCase.guestOutcome==='NOT_RECOVERED'
  ||guestCase.followUpStatus==='DUE'||['high','critical'].includes(guestCase.severity)
  ||guestCase.noShow?.paymentOutcome==='APPROVED_CHARGE_FAILED'&&!represented('payment')
  ||guestCase.noShow?.inventoryOutcome==='HELD'&&!represented('inventory'))return false;
 const observation=guestCase.noShow,observationAt=Date.parse(observation?.lastObservedAt||observation?.observedAt||'');
 // Case observations have their own source clock; a later stage in the same
 // scheduled cycle must not rewrite or be mistaken for the PMS confirmation.
 if(!observation||!Number.isFinite(observationAt)||observationAt>observedAt||!validDay(observation.checkIn)||observation.checkIn!>=date
  ||!validDay(observation.operatingDate)||observation.operatingDate>date
  ||observationAt>confirmedAt&&(observation.operatingDate!==date||housekeepingCalendarDate(new Date(observationAt))!==date))return false;
 if(guestCase.status==='RESOLVED'&&guestCase.followUpStatus==='COMPLETED')return true;
 const status=observation.sourceStatus.toLowerCase().replace(/\s+/g,'_');
 return ['no_show','no-show','noshow','checked_in','checked_out','cancelled','canceled'].includes(status)
  ||Boolean(observation.checkOut&&validDay(observation.checkOut)&&observation.checkOut<date);
}

/** One canonical source/lifecycle decision for stored active work and every
 * current consumer. HISTORICAL never means that work was completed or verified. */
export function planCurrentRequirementDemand(rows:Requirement[],context:RequirementCurrentContext){
 const cases=new Map(context.guestCases.map(row=>[row.id,row]));
 const byId=new Map([...rows,...(context.linkedRequirements||[])].map(row=>[row.id,row]));
 const physicalSuccessors=new Map<string,string[]>();
 for(const row of rows){const unit=physicalUnit(row.sourceRef);if(row.source==='CLOUDBEDS'&&unit&&context.source?.turnoverSuccessorRefs?.has(row.sourceRef)){
  const refs=physicalSuccessors.get(unit)||[];refs.push(row.sourceRef);physicalSuccessors.set(unit,refs);
 }}
 const decisions=rows.map(input=>{
  const stored=retainedRequirement(input),category=requirementLifecycleCategory(stored);
  const qualified=requirementSourceEstablished(context,stored.propertyId)?turnoverCurrentDemand(stored,context,byId):null;
  const row=applyRequirementLifecycle(qualified?.requirement||stored,context.controls?.[stored.id]);
  const result=(disposition:RequirementRelevance['disposition'],reason:string,reasonCode=disposition==='HISTORY'?'TERMINAL':disposition==='HISTORICAL'?'SERVICE_WINDOW_COMPLETE':category==='UNKNOWN_LIFECYCLE_POLICY'?'UNKNOWN_LIFECYCLE_POLICY':['IN_PROGRESS','WAITING_VERIFICATION','REJECTED'].includes(row.status)?'AWAITING_VERIFICATION':['MAINTENANCE','PAYMENT_CONSEQUENCE','INVENTORY_CONSEQUENCE','ROOM_MOVE_PHYSICAL'].includes(category)?'PERSISTENT_CONSEQUENCE':'CURRENT_SERVICE_DATE'):RequirementRelevance=>({requirement:row,category,disposition,reason,reasonCode,policyId:category,classification:category==='UNKNOWN_LIFECYCLE_POLICY'?'UNKNOWN / NEEDS POLICY':'CLASSIFIED',actionable:(disposition==='CURRENT'||disposition==='UNCERTAIN')&&requirementNeedsAttention(row,context)});
  if(qualified?.completed)return result(activeRequirement(stored)?'HISTORICAL':'HISTORY',qualified.reason,'INDEPENDENT_READY');
  if(!activeRequirement(row))return result('HISTORY','Canonical terminal lifecycle; history retained.');
  if(context.commissioningBaselineRetiredIds?.has(stored.id))return result('HISTORICAL','Owner-recorded administrative history retains this unchanged alert version. Work, evidence and physical source state remain unchanged.','COMMISSIONING_BASELINE');
  if(qualified)return result('CURRENT',qualified.reason,'SOURCE_CURRENT_TURNOVER');
  if(category==='UNKNOWN_LIFECYCLE_POLICY')return result('CURRENT','UNKNOWN / NEEDS POLICY: no registered source/type lifecycle; keep visible.');
  const futureServiceDate=requirementServiceDate(row);
  if(futureServiceDate&&context.operatingDate&&futureServiceDate>context.operatingDate&&requirementSourceEstablished(context,row.propertyId)&&!humanProtection(row,context)&&!['IN_PROGRESS','WAITING_EVIDENCE','WAITING_VERIFICATION','REJECTED'].includes(row.status)&&!(row.roomId&&['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].includes(context.rooms?.[row.roomId]||''))&&!(context.tasks||[]).some(task=>task.requirementId===row.id&&['IN_PROGRESS','SUBMITTED','REJECTED'].includes(task.status)))return result('SCHEDULED','Future canonical service is retained outside current attention and history.','FUTURE_SERVICE_DATE');
  if(category==='MAINTENANCE')return result('CURRENT','Explicit unresolved Maintenance consequence remains governed.');
  if(category==='STAYOVER'&&priorRoutineStayoverHistory(row,context))return result('HISTORICAL','Confirmed prior daily service window; untouched routine alert remains history when source freshness expires. Completion remains unverified.','SERVICE_WINDOW_COMPLETE');
  if(category==='NO_SHOW'&&!requirementSourceEstablished(context,row.propertyId)&&retainedNoShowHistory(row,context,rows,byId))return result('HISTORICAL','Retained confirmation proves the prior no-show event ended; source expiry does not create new demand. Original outcomes and separate consequences remain unchanged.','SERVICE_WINDOW_COMPLETE');
  if(!['STAYOVER','TURNOVER','ARRIVAL','DEPARTURE','OCCUPANCY_SAFETY','NO_SHOW','LATE_CHECKOUT','ROOM_MOVE_PHYSICAL','DATED_GUEST_DATA'].includes(category))return result('CURRENT','No routine retirement rule applies; preserve the governed obligation.');
  if(!requirementSourceEstablished(context,row.propertyId)){
   const arrival=category==='NO_SHOW'?context.guestCases.find(record=>record.id===(row.guestCaseId||row.sourceRef)):null;
   const retained=arrival&&noShowCurrentAssessment(arrival,{operatingDate:context.operatingDate,at:context.at}).state==='RETAINED';
   return result('UNCERTAIN',retained?'Retained arrival outcome follow-up; current source/independent obligation clearance is unavailable. This is not confirmation of a current physical no-show.':'Complete live authoritative source for this House operating date is unavailable; preserve work.','SOURCE_UNAVAILABLE');
  }
  const source=context.source!;
  if(['STAYOVER','TURNOVER','ARRIVAL','DEPARTURE'].includes(category)&&(['IN_PROGRESS','WAITING_EVIDENCE','WAITING_VERIFICATION','REJECTED'].includes(row.status)||(context.tasks||[]).some(task=>task.requirementId===row.id&&['IN_PROGRESS','SUBMITTED','REJECTED'].includes(task.status))))return result('CURRENT','Unfinished physical work or independent Front Desk inspection remains current across service dates.','AWAITING_VERIFICATION');
  if(row.roomId&&['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].includes(context.rooms?.[row.roomId]||''))return result('UNCERTAIN','Canonical room block or safety consequence remains current.','ACTIVE_BLOCK');
  if(row.eventId||row.maintenanceId||!['NO_SHOW','LATE_CHECKOUT'].includes(category)&&(row.relatedRequirementIds||[]).some(id=>!byId.has(id)||activeRequirement(byId.get(id)!)))return result('UNCERTAIN','Attached unresolved or unavailable downstream obligation remains governed.','PERSISTENT_CONSEQUENCE');
  if(humanProtection(row,context))return result('UNCERTAIN','Explicit human lifecycle control or unresolved provenance needs separate reconciliation.');
  if(category==='STAYOVER'){
   const match=/^stayover:[^:]+:[^:]+:(\d{4}-\d{2}-\d{2})$/.exec(row.sourceRef);
   if(!match)return result('UNCERTAIN','Stayover service-date identity is malformed.');
   if(match[1]<source.operatingDate)return result('HISTORICAL','Prior daily service obligation replaced by authoritative current-day stayover truth; completion remains unverified.');
   if(match[1]>source.operatingDate)return result('CURRENT','Future service obligation is retained.');
   if(source.currentStayoverRefs.has(row.sourceRef))return result('CURRENT','Current source and published stayover conditions still require service.');
   if(['IN_PROGRESS','WAITING_VERIFICATION','REJECTED'].includes(row.status))return result('UNCERTAIN','Current-day service work has started or awaits inspection; absence alone cannot resolve it.');
   return result('HISTORICAL','Complete current stay/condition source no longer supports this daily service obligation.');
  }
  if(['TURNOVER','ARRIVAL','DEPARTURE','OCCUPANCY_SAFETY'].includes(category)){
   if(source.currentSourceRefs.has(row.sourceRef))return result('CURRENT','Current authoritative physical/event obligation remains active, including submitted inspection work.');
   const serviceDate=/^(?:turnover|arrival-ready|departure-reconcile|occupancy-reconcile)-(\d{4}-\d{2}-\d{2})-/.exec(row.sourceRef)?.[1];
   if(!serviceDate)return result('UNCERTAIN','Operational source identity has no canonical service date.');
   if(serviceDate>source.operatingDate)return result('CURRENT','Future dated operational obligation is retained.');
   if(category==='TURNOVER'){
    const unit=physicalUnit(row.sourceRef),successors=unit?physicalSuccessors.get(unit)||[]:[];
    if(serviceDate<source.operatingDate&&successors.some(ref=>ref!==row.sourceRef))return result('HISTORICAL','A confirmed new departure/move and canonical turnover cycle on the same physical unit replace this old cycle; independent inspection remains on its successor.');
    return result('UNCERTAIN','No current physical successor or independent READY verification proves this turnover has moved on.');
   }
   if(category==='OCCUPANCY_SAFETY'||serviceDate===source.operatingDate&&['IN_PROGRESS','WAITING_VERIFICATION','REJECTED'].includes(row.status))return result('UNCERTAIN','Unresolved physical safety or current inspection work cannot retire from absence alone.');
   return result('HISTORICAL','Complete current source proves the dated arrival/departure event is no longer operative; explicit consequences remain separate.');
  }
  if(category==='DATED_GUEST_DATA'){
   const serviceDate=row.sourceRef.slice('guest-data-completeness:'.length);
   const successor=rows.some(other=>other.propertyId===row.propertyId&&other.source==='SYSTEM'&&other.sourceRef===`guest-data-completeness:${source.operatingDate}`&&!other.policy.creationIssue);
   if(serviceDate<source.operatingDate&&successor&&row.policy.source==='SOURCE_TRUTH'&&!row.maintenanceId&&!row.eventId&&!row.guestCaseId&&!row.roomId)return result('HISTORICAL','Canonical current-date guest-data control replaces the prior source snapshot.');
   return result(serviceDate<source.operatingDate?'UNCERTAIN':'CURRENT',serviceDate<source.operatingDate?'Current-date successor is not established or a downstream object needs review.':'Current dated source control.');
  }
  const guestCase=cases.get(row.guestCaseId||row.sourceRef);
  if(!guestCase)return result('UNCERTAIN','Canonical guest case is unavailable.');
  if((row.policy.guestCaseVersion??0)>(guestCase.lifecycleVersion??0))return result('UNCERTAIN','Guest case version predates the Requirement projection.');
  const represented=(kind:string)=>rows.some(other=>other.propertyId===row.propertyId&&other.sourceRef===`guest-consequence:${kind}:${guestCase.id}`&&activeRequirement(other));
  if(category==='ROOM_MOVE_PHYSICAL'){
   const history=commissioningRoomMoveHistory(guestCase);
   const independent=row.status!=='OPEN'||row.assignedPersonId||row.evidenceIds.length||row.verification||row.satisfiedAt||row.relatedRequirementIds?.length||context.controls?.[row.id]
    ||context.tasks?.some(t=>(t.requirementId===row.id||t.sourceRef===row.id)&&!untouchedAutomaticRoomMoveTask(t,row.id,row.policy.checklistId));
   if(history&&!independent&&history.requirementIds.includes(row.id))return result('HISTORICAL','Owner commissioning disposition retires the automatic source alert from active work. Original Requirement and physical readiness evidence remain unchanged.');
   const proof=roomMoveCurrentProof(row,context);
   return result(proof.established?'CURRENT':'UNCERTAIN',proof.reason,proof.established?'ACTIVE_BLOCK':'PERSISTENT_CONSEQUENCE');
  }
  const material=guestCase.containment||guestCase.blockedUnitIds?.length||guestCase.conduct||guestCase.guestOutcome==='NOT_RECOVERED'
   ||guestCase.followUpStatus==='DUE'||['high','critical'].includes(guestCase.severity)
   ||guestCase.noShow?.paymentOutcome==='APPROVED_CHARGE_FAILED'&&!represented('payment')||guestCase.noShow?.inventoryOutcome==='HELD'&&!represented('inventory');
  // A separately represented consequence is evaluated independently, never
  // closed with its originating event. Missing linked objects are uncertainty.
  const missingLink=(row.relatedRequirementIds||[]).some(id=>!byId.has(id));
  if(material||missingLink)return result('UNCERTAIN','An inline material consequence or missing linked object needs explicit current-consequence representation; retain protection.',guestCase.followUpStatus==='DUE'?'FOLLOW_UP_DUE':'PERSISTENT_CONSEQUENCE');
  if(category==='LATE_CHECKOUT')return result(routineLateCheckoutRequirementRetirement({propertyId:row.propertyId,requirement:row,caseRecord:guestCase,tasks:context.tasks||[],control:context.controls?.[row.id]})?'HISTORICAL':'CURRENT','Existing routine late-checkout resolution rule is preserved.');
  const observation=guestCase.noShow;
  if(guestCase.status==='RESOLVED'&&guestCase.followUpStatus==='COMPLETED')return result('HISTORICAL','Canonical no-show event resolved; incomplete historical checklist fields do not create new current demand.');
  if(!observation||!datePattern.test(observation.checkIn||''))return result('UNCERTAIN','No authoritative no-show arrival-date identity is retained.');
  const assessment=noShowCurrentAssessment(guestCase,{operatingDate:source.operatingDate,source:context.noShowSource,at:context.at,sourceEstablished:true});
  return result(assessment.state==='RETAINED'?'HISTORICAL':assessment.state==='UNCERTAIN'?'UNCERTAIN':'CURRENT',assessment.reason,assessment.sourceConflict?'SOURCE_INCONSISTENT':assessment.state==='RETAINED'?'SERVICE_WINDOW_COMPLETE':assessment.state==='UNCERTAIN'?'SOURCE_UNAVAILABLE':'CURRENT_SERVICE_DATE');
 });
 return{decisions,unclassified:decisions.filter(row=>row.classification==='UNKNOWN / NEEDS POLICY'),scheduled:decisions.filter(row=>row.disposition==='SCHEDULED').map(row=>row.requirement),current:decisions.filter(row=>row.disposition==='CURRENT'||row.disposition==='UNCERTAIN').map(row=>row.requirement),
  historical:decisions.filter(row=>row.disposition==='HISTORICAL'),uncertain:decisions.filter(row=>row.disposition==='UNCERTAIN'),
  attention:decisions.filter(row=>row.actionable).map(row=>row.requirement),history:decisions.filter(row=>row.disposition==='HISTORY'||row.disposition==='HISTORICAL').map(row=>row.requirement)};
}
