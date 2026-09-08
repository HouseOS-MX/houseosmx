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
export class RequirementReadinessError extends Error {
  readonly code="REQUIREMENT_DEADLINE_UNRESOLVED";
  constructor(readonly issues:RequirementDeadlineIssue[]){
    super(`Requirement reconciliation incomplete: ${issues.length} source(s) require deadline resolution: ${issues.map(x=>`${x.sourceRef} (${JSON.stringify(x.rawDeadline)})`).join("; ")}. Independent valid Requirements reconciled; unresolved deadlines are excluded from overdue/escalation.`);
  }
}
