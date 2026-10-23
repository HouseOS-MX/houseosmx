import type {CloudbedsWorkItem,CloudbedsWorkQueue} from "./cloudbeds-work";
export type TurnoverGovernanceIssue={workId:string;sourceRef:string;reason:"MISSING_GOVERNED_REQUIREMENT"|"LEGACY_POLICY"|"TERMINAL_REQUIREMENT"|"SYNCHRONIZATION_FAILED";requirementIds:string[]};
export type TurnoverGovernance={status:"INCOMPLETE"|"UNAVAILABLE";reason:"INCOMPLETE_GOVERNED_LINKAGE"|"SYNCHRONIZATION_FAILED";eligibleTurnovers:number;linkedTurnovers:number|null;issues:TurnoverGovernanceIssue[]};
export function turnoverGovernanceIssue(queue:CloudbedsWorkQueue|null|undefined,item:CloudbedsWorkItem){return queue?.turnoverGovernance?.issues.find(issue=>issue.workId===item.id)}
export function turnoverGovernanceReason(issue:TurnoverGovernanceIssue){return issue.reason==="LEGACY_POLICY"?"Existing legacy work requires approved governance reconciliation.":issue.reason==="TERMINAL_REQUIREMENT"?"The linked Requirement is closed; Management must reconcile the current demand.":issue.reason==="SYNCHRONIZATION_FAILED"?"Governed readiness could not be confirmed. Refresh or escalate to Management.":"The governed Requirement is missing. Readiness is unknown until linkage is confirmed."}

