import {activeRequirement,type Requirement} from './requirement';
import {planCurrentRequirementDemand,requirementSourceEstablished,type RequirementCurrentContext,type RequirementRelevance} from './requirement-current-demand';
import {requirementLifecyclePolicies,requirementServiceDate} from './requirement-lifecycle-policy';
import {roomMoveCurrentProof} from './room-move-current-proof';
import {turnoverCurrentDemand} from './turnover-current-demand';

const countBy=<T>(rows:T[],key:(row:T)=>string)=>rows.reduce<Record<string,number>>((counts,row)=>{const value=key(row);counts[value]=(counts[value]||0)+1;return counts;},{});
const physical=new Set(['STAYOVER','TURNOVER','ARRIVAL','DEPARTURE','ROOM_MOVE_PHYSICAL']);
const current=(decision:RequirementRelevance)=>['CURRENT','UNCERTAIN'].includes(decision.disposition);

/** Full population diagnostic only. Callers export authorized canonical facts;
 * normal staff reads continue loading only non-terminal work. No writes. */
export function auditCurrentRequirements(rows:Requirement[],context:RequirementCurrentContext){
 const before=JSON.stringify({rows,context});
 const at=context.at||new Date().toISOString(),time=Date.parse(at),plan=planCurrentRequirementDemand(rows,context);
 const currentIds=new Set(plan.current.map(row=>row.id)),cases=new Map(context.guestCases.map(row=>[row.id,row]));
 const records=plan.decisions.map(decision=>{
  const row=decision.requirement,caseRecord=cases.get(row.guestCaseId||row.sourceRef);
  const serviceDate=requirementServiceDate(row)||caseRecord?.noShow?.checkIn||null;
  const ageDays=Number.isFinite(Date.parse(row.createdAt))?Math.max(0,(time-Date.parse(row.createdAt))/86_400_000):null;
  const suspicious=current(decision)&&Boolean(serviceDate&&context.operatingDate&&serviceDate<context.operatingDate||decision.classification==='UNKNOWN / NEEDS POLICY');
  return{id:row.id,source:row.source,sourceRef:row.sourceRef,subjectType:row.subjectType,propertyId:row.propertyId,status:row.currentDemand?.storedStatus||row.status,currentStatus:row.status,createdAt:row.createdAt,ageDays,serviceDate,operatingDate:context.operatingDate,category:decision.category,classification:decision.classification,disposition:decision.disposition,reasonCode:decision.reasonCode,reason:decision.reason,actionable:decision.actionable,suspiciousCurrent:suspicious,persistentConsequence:decision.disposition==='UNCERTAIN'||['MAINTENANCE','PAYMENT_CONSEQUENCE','INVENTORY_CONSEQUENCE','ROOM_MOVE_PHYSICAL','OCCUPANCY_SAFETY','EXCEPTION','HANDOVER_ACTION'].includes(decision.category)?'PRESENT_OR_REQUIRES_REVIEW':'NO_UNRESOLVED_SIGNAL_IN_CANONICAL_CONTEXT',currentConsumers:current(decision)?['Overview','Deeper House','Housekeeping (applicable Standard)','Handover','Atlas','Requirement execution']:[],historyConsumers:['Requirement detail','Operational events','Cleaner Duty audit','Atlas get_requirement/history']};
 });
 const hiddenLegitimate=plan.historical.flatMap(decision=>{
  if(decision.reasonCode==='INDEPENDENT_READY')return[];
  const row=decision.requirement,control=context.controls?.[row.id],guest=cases.get(row.guestCaseId||row.sourceRef),reasons:string[]=[];
  if(decision.classification==='UNKNOWN / NEEDS POLICY')reasons.push('UNKNOWN_POLICY_HIDDEN');
  if(physical.has(decision.category)&&['IN_PROGRESS','WAITING_EVIDENCE','WAITING_VERIFICATION','REJECTED','BLOCKED'].includes(row.status))reasons.push('UNFINISHED_PHYSICAL_WORK_HIDDEN');
  if(control?.block||control?.dispute||control?.deferral||control?.dependencyIds?.length)reasons.push('EXPLICIT_OWNER_CONTROL_HIDDEN');
  if(row.maintenanceId||decision.category==='MAINTENANCE'||row.eventId)reasons.push('DOWNSTREAM_OBLIGATION_HIDDEN');
  if(row.roomId&&['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].includes(context.rooms?.[row.roomId]||''))reasons.push('ACTIVE_PHYSICAL_BLOCK_HIDDEN');
  if(guest){
   if(guest.followUpStatus==='DUE'||guest.containment||guest.blockedUnitIds?.length||guest.conduct||guest.guestOutcome==='NOT_RECOVERED'||['high','critical'].includes(guest.severity))reasons.push('GUEST_SAFETY_OR_FOLLOW_UP_HIDDEN');
   for(const [kind,unresolved] of [['payment',guest.noShow?.paymentOutcome==='APPROVED_CHARGE_FAILED'],['inventory',guest.noShow?.inventoryOutcome==='HELD']] as const){
    if(unresolved&&!plan.current.some(other=>other.propertyId===row.propertyId&&other.sourceRef===`guest-consequence:${kind}:${guest.id}`))reasons.push(`UNRESOLVED_${kind.toUpperCase()}_HIDDEN`);
   }
  }
  return reasons.map(reason=>({id:row.id,sourceRef:row.sourceRef,reason}));
 });
 const recordsUnchanged=before===JSON.stringify({rows,context});
 const sourceEstablished=requirementSourceEstablished(context,context.source?.propertyId||'')&&rows.filter(activeRequirement).every(row=>requirementSourceEstablished(context,row.propertyId));
 // A stored-row audit alone cannot prove current cleaning is represented.
 // Compare complete source obligations with current canonical backing too;
 // a terminal record (including automatic source retirement) is not READY proof.
 const canonicalSourceRefs=new Set(plan.current.filter(row=>row.source==='CLOUDBEDS'&&row.propertyId===context.source?.propertyId).map(row=>row.sourceRef));
 const expectedSourceRefs=new Set([...(context.source?.requiredCanonicalSourceRefs||context.source?.currentSourceRefs||[]),...(context.source?.currentStayoverRefs||[])]);
 // Independent physical READY is a justified completion, not a projection
 // mismatch. Retained source terminal status alone never justifies absence.
 const linked=new Map([...rows,...(context.linkedRequirements||[])].map(row=>[row.id,row]));
 const independentlyReadyRefs=new Set(rows.filter(row=>requirementSourceEstablished(context,row.propertyId)&&turnoverCurrentDemand(row,context,linked)?.completed).map(row=>row.sourceRef));
 for(const ref of independentlyReadyRefs)expectedSourceRefs.delete(ref);
 const missingCurrentSourceRefs=[...expectedSourceRefs].filter(ref=>!canonicalSourceRefs.has(ref)).sort();
 const sourceCoverage={sourceEstablished,expectedCount:expectedSourceRefs.size,representedCount:expectedSourceRefs.size-missingCurrentSourceRefs.length,missingCurrentSourceRefs,passed:sourceEstablished&&missingCurrentSourceRefs.length===0};
 const turnoverRefs=Object.keys(context.source?.currentTurnovers||{}).filter(ref=>!independentlyReadyRefs.has(ref));
 const excludedTurnoverRefs=turnoverRefs.filter(ref=>!canonicalSourceRefs.has(ref)).sort();
 const incorrectlyRetained=plan.current.filter(row=>row.currentDemand&&!context.source?.currentTurnovers?.[row.sourceRef]).map(row=>row.id);
 const sourceCurrentProjection={status:sourceEstablished?'COMPLETE':'INCOMPLETE',diagnostic:'SOURCE-CURRENT BUT NOT CURRENT-DEMAND',authoritativeActionTurnovers:turnoverRefs.length,included:turnoverRefs.length-excludedTurnoverRefs.length,incorrectlyExcluded:excludedTurnoverRefs.length,excludedTurnoverRefs,independentlyReady:independentlyReadyRefs.size,sourceNoncurrentIncorrectlyRetained:incorrectlyRetained.length,incorrectlyRetainedIds:incorrectlyRetained,recoveredStoredTerminal:plan.current.filter(row=>row.currentDemand&&['VERIFIED','CANCELLED','SUPERSEDED'].includes(row.currentDemand.storedStatus)).length};
 const oldestCurrentBySource=Object.fromEntries([...new Set(plan.current.map(row=>row.source))].map(source=>[source,records.filter(row=>currentIds.has(row.id)&&row.source===source).sort((a,b)=>a.createdAt.localeCompare(b.createdAt))[0]]));
 const roomMoveReview=plan.current.filter(row=>row.sourceRef.startsWith('FD-AUTO-MOVE-')).map(row=>({id:row.id,sourceRef:row.sourceRef,...roomMoveCurrentProof(row,context)}));
 const unresolvedPhysicalIdentity=roomMoveReview.filter(row=>!row.established).map(row=>({id:row.id,sourceRef:row.sourceRef,reason:row.reason,missingEvidence:row.missingEvidence}));
 return{version:2,readOnly:true,at,operatingDate:context.operatingDate,sourceCoverage,sourceCurrentProjection,totals:{total:rows.length,storedNonterminal:rows.filter(activeRequirement).length,storedTerminal:rows.filter(row=>!activeRequirement(row)).length,current:plan.current.length,needsAttention:plan.attention.length,scheduledOrWaiting:plan.scheduled.length,historical:plan.history.length,movingToHistory:plan.historical.length,unclassified:plan.unclassified.filter(current).length,unclassifiedIncludingHistory:plan.unclassified.length,uncertain:plan.uncertain.length},roomMoveReview,bySource:countBy(records,r=>r.source),bySourceType:countBy(records,r=>`${r.source}/${r.category}`),byLifecycleState:countBy(records,r=>r.status),byDerivedState:countBy(records,r=>r.disposition),byProperty:countBy(records,r=>r.propertyId),byServiceDate:countBy(records,r=>r.serviceDate||'NOT_DATE_SCOPED'),byCreationDate:countBy(records,r=>r.createdAt.slice(0,10)),oldestCurrentBySource,missingPolicies:records.filter(row=>row.classification==='UNKNOWN / NEEDS POLICY'),suspiciouslyOldCurrent:records.filter(row=>row.suspiciousCurrent),policies:requirementLifecyclePolicies.map(({matches:_,...policy})=>policy),records,shadowReview:{sourceEstablished,hiddenLegitimate,unknownFailSafe:plan.unclassified.filter(decision=>activeRequirement(decision.requirement)).every(current),recordsUnchanged,historyWritesRequired:false,passed:sourceCoverage.passed&&recordsUnchanged&&hiddenLegitimate.length===0&&plan.unclassified.filter(decision=>activeRequirement(decision.requirement)).every(current)},releaseReview:{eligible:sourceCoverage.passed&&recordsUnchanged&&hiddenLegitimate.length===0&&unresolvedPhysicalIdentity.length===0&&plan.unclassified.filter(current).length===0,unresolvedPhysicalIdentityCount:unresolvedPhysicalIdentity.length,missingCurrentSourceCount:missingCurrentSourceRefs.length,reason:missingCurrentSourceRefs.length?'Current authoritative source obligations lack current canonical Requirement backing; deployment is withheld pending reconciliation.':unresolvedPhysicalIdentity.length?'Unproven exact room-move identity or standing block requires reconciliation; work remains current and deployment is withheld.':'Subject to focused/protected tests, build and operator acceptance.'},ambiguities:{missingCurrentSourceRefs,unresolvedPhysicalIdentity,missingCurrentPolicy:plan.unclassified.filter(current).map(row=>({id:row.requirement.id,sourceRef:row.requirement.sourceRef,reason:row.reason}))}};
}
