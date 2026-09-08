import {requirementDeadline,requirementTimestamp} from "./requirement-timestamp";

export interface RequirementDeadlineIssue {
  code:"AMBIGUOUS_HISTORICAL_DEADLINE";
  status:"UNRESOLVED";
  sourceRef:string;
  rawDeadline:string;
}
export class RequirementCreationTimeError extends Error {
  readonly code="INVALID_CREATION_TIMESTAMP";
  constructor(readonly sourceRef:string,readonly rawValue:string|undefined){
    super(`Requirement ${sourceRef}: missing/invalid creation timestamp (source time); reconciliation is incomplete.`);
  }
}
export function sourceCreationTimestamp(sourceRef:string,value:string|undefined,anchor?:string){
  try{return requirementTimestamp(value,anchor);}catch{throw new RequirementCreationTimeError(sourceRef,value);}
}
export function assessRequirementDeadline(sourceRef:string,raw:string|undefined,creationAt:string):{deadline?:string;deadlineIssue?:RequirementDeadlineIssue}{
  try{return{deadline:requirementDeadline(raw,creationAt)};}catch{
    // Keep the source verbatim. No clock/date is invented for historical labels.
    return{deadlineIssue:{code:"AMBIGUOUS_HISTORICAL_DEADLINE",status:"UNRESOLVED",sourceRef,rawDeadline:raw??""}};
  }
}
export interface RequirementCreationIssue {
 code:"UNRESOLVED_CREATION_TIMESTAMP";status:"UNRESOLVED";sourceRef:string;rawCreation:string|null;rawDeadline?:string;
}
export type RequirementReadinessIssue=RequirementDeadlineIssue|RequirementCreationIssue;
export interface RequirementReadiness {
  readiness:"COMPLETE"|"INCOMPLETE";
  issues:RequirementReadinessIssue[];
  message:string;
  legacyVerificationDebt?:ReturnType<typeof import('./legacy-verification-debt').classifyLegacyVerificationDebt>[];
}
export function requirementReadiness(issues:RequirementReadinessIssue[]):RequirementReadiness {
  return {readiness:issues.length?"INCOMPLETE":"COMPLETE",issues,message:issues.length>3
    ?`Requirement reconciliation completed. ${issues.length} sources need timestamp review; readiness remains INCOMPLETE. Independent valid work continues. Unresolved timing is excluded from performance calculations. Open diagnostics for source details.`
    :issues.length
    ?`Requirement reconciliation completed with ${issues.length} unresolved source(s): ${issues.map(x=>`${x.sourceRef} (${x.code==="UNRESOLVED_CREATION_TIMESTAMP"?`creation ${JSON.stringify(x.rawCreation)}, deadline ${JSON.stringify(x.rawDeadline??null)}`:JSON.stringify(x.rawDeadline)})`).join("; ")}. Readiness remains INCOMPLETE. Independent valid Requirements reconciled; unresolved creation sources are withheld from timed work and performance calculations; unresolved deadlines are excluded from overdue/escalation.`
    :"Requirement reconciliation completed."};
}
