import type {GuestCase,TaskInstance} from "./types";
import type {Requirement} from "./requirement";
import {activeRequirement,mergeRequirement} from "./requirement";
import type {RequirementLifecycleControl} from "./requirement-lifecycle";

export const LATE_CHECKOUT_STANDARD_ID="std-frontdesk-late-checkout";
export const LEGACY_LATE_CHECKOUT_CLEAR_NOTE="Cloudbeds no longer reports the overdue departure condition.";
const ROUTINE_RETIREMENT="ROUTINE_LATE_CHECKOUT_EVENT_RESOLVED";

/** Structured exceptions remain governed. Free text is never proof that a
 * payment, safety or turnover obligation has been cleared. No SLA is invented. */
export function routineLateCheckout(row:GuestCase){
 const frontDesk=(owner:string)=>["reception","front desk"].includes(owner.trim().toLowerCase());
 return row.category==="Late checkout"&&["low","medium"].includes(row.severity)
  &&frontDesk(row.guestOwner)&&frontDesk(row.opsOwner)
  &&!row.containment&&!row.blockedUnitIds?.length&&!row.conduct&&!row.noShow
  &&row.status!=="WAITING_OPS"&&row.followUpStatus!=="DUE"&&row.guestOutcome!=="NOT_RECOVERED";
}

export function resolvedRoutineLateCheckout(row:GuestCase){
 if(!routineLateCheckout(row)||row.status!=="RESOLVED"||row.followUpStatus!=="COMPLETED")return false;
 return row.guestOutcome==="RECOVERED"&&Boolean(row.followUpNote?.trim())
  ||row.id.startsWith("FD-AUTO-LATE-")&&row.followUpNote===LEGACY_LATE_CHECKOUT_CLEAR_NOTE;
}

export function closeRoutineLateCheckout(row:GuestCase,note:string,actor:string,at:string):GuestCase{
 if(!routineLateCheckout(row))throw new Error("This late checkout has an unresolved material obligation. Use its governed case workflow.");
 if(note.trim().length<5)throw new Error("Record a concrete late-checkout outcome before closing the case.");
 return {...row,status:"RESOLVED",followUpStatus:"COMPLETED",followUpDue:undefined,
  guestOutcome:"RECOVERED",guestOutcomeAt:at,guestOutcomeBy:actor,followUpNote:note.trim(),
  followUpHistory:[...(row.followUpHistory||[]),{outcome:"RECOVERED",note:note.trim(),recordedAt:at,recordedBy:actor}]};
}

/** Retire only the old per-incident routine obligation, retaining its original
 * policy, tasks, evidence and event history. This does not verify a checklist. */
export function routineLateCheckoutRequirementRetirement(input:{propertyId:string;requirement:Requirement;caseRecord:GuestCase;tasks:TaskInstance[];control?:RequirementLifecycleControl|null}):Requirement|null{
 const {requirement:row,caseRecord,control}=input;
 if(row.propertyId!==input.propertyId||row.source!=="GUEST"||row.subjectType!=="GUEST_CASE"
  ||row.sourceRef!==caseRecord.id||row.subjectId!==caseRecord.id||row.guestCaseId!==caseRecord.id
  ||row.policy.standardId!==LATE_CHECKOUT_STANDARD_ID||row.policy.independentVerification
  ||!activeRequirement(row)||!resolvedRoutineLateCheckout(caseRecord)
  ||["HIGH","CRITICAL"].includes(row.priority)||["REJECTED","BLOCKED","WAITING_DEPENDENCY","DISPUTED","DEFERRED"].includes(row.status)
  ||row.relatedRequirementIds?.length||control?.statusOverride||control?.dependencyIds.length
  ||input.tasks.some(task=>task.requirementId===row.id&&task.status==="REJECTED")
  ||(row.policy.guestCaseVersion??0)>(caseRecord.lifecycleVersion??0))return null;
 return {...row,status:"SUPERSEDED",policy:{...row.policy,signalKey:ROUTINE_RETIREMENT,guestCaseVersion:caseRecord.lifecycleVersion??0},
  updatedAt:caseRecord.guestOutcomeAt||caseRecord.operationalOutcomeAt||row.updatedAt};
}

export function mergeLateCheckoutRequirement(existing:Requirement|undefined,next:Requirement):Requirement{
 const late=next.source==="GUEST"&&next.subjectType==="GUEST_CASE"&&next.policy.standardId===LATE_CHECKOUT_STANDARD_ID;
 // A later material exception may reactivate the same incident. Old routine
 // checklist work must not satisfy this new governed cycle.
 if(late&&existing?.status==="SUPERSEDED"&&existing.policy.signalKey===ROUTINE_RETIREMENT&&activeRequirement(next)){
  return mergeRequirement(existing,{...next,policy:{...next.policy,guestCaseWorkEpoch:Math.max(next.policy.guestCaseWorkEpoch??0,(existing.policy.guestCaseWorkEpoch??0)+1)}});
 }
 const merged=mergeRequirement(existing,next);
 return late&&next.status==="SUPERSEDED"&&next.policy.signalKey===ROUTINE_RETIREMENT
  ?{...merged,policy:{...merged.policy,signalKey:ROUTINE_RETIREMENT}}:merged;
}
