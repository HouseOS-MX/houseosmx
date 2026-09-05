import type {Requirement,RequirementStatus} from "@/domain/requirement";

export type FailureAttribution="OWNER_EXECUTION"|"DEPENDENCY_FAILURE"|"RESOURCE_STAFFING_CONSTRAINT"|"EXTERNAL_VENDOR"|"GUEST_UNAVAILABLE"|"SOURCE_SYSTEM_ERROR"|"HIGHER_PRIORITY_WORK"|"OPERATING_RULE_FAILURE"|"CAUSE_UNCONFIRMED";

export type RequirementBlock={blocker:string;impact:string;attemptedActions:string[];recommendedNext:string;neededUnblocker:string;recordedAt:string;recordedBy:string};
export type RequirementDeferral={reason:string;scheduledAt:string;operationalImpact:string;guestEffect:string;temporaryControl?:string;recordedAt:string;recordedBy:string};
export type RequirementDispute={reason:string;evidence:string;recommendedCorrection:string;recordedAt:string;recordedBy:string};
export type RequirementDeadlineOverride={originalDeadline:string|null;deadline:string;reason:string;approvedAt:string;approvedBy:string;wasAlreadyLate:boolean};
export type RequirementTransfer={previousPersonId?:string;nextPersonId:string;reason:string;transferredAt:string;transferredBy:string;acceptedAt?:string;acceptedBy?:string};
export type RequirementAttribution={cause:FailureAttribution;reason:string;evidence:string;recordedAt:string;recordedBy:string};

export interface RequirementLifecycleControl{
  requirementId:string;
  firstAcknowledgedAt?:string;
  firstAcknowledgedBy?:string;
  firstActionAt?:string;
  firstActionBy?:string;
  statusOverride?:Extract<RequirementStatus,"BLOCKED"|"WAITING_DEPENDENCY"|"DEFERRED"|"DISPUTED"|"CANCELLED"|"OPEN">;
  block?:RequirementBlock;
  deferral?:RequirementDeferral;
  dispute?:RequirementDispute;
  deadlineOverride?:RequirementDeadlineOverride;
  transfer?:RequirementTransfer;
  dependencyIds:string[];
  attribution?:RequirementAttribution;
  cancellation?:{reason:string;evidence:string;cancelledAt:string;cancelledBy:string};
  reopenedAt?:string;
  reopenedBy?:string;
  updatedAt:string;
}

export const emptyRequirementLifecycle=(requirementId:string,at=new Date().toISOString()):RequirementLifecycleControl=>({requirementId,dependencyIds:[],updatedAt:at});

const sourceTerminal=(requirement:Requirement)=>requirement.status==="VERIFIED"||requirement.status==="SUPERSEDED";

/**
 * Applies human lifecycle state without rewriting source truth. Source-verified
 * outcomes always win; operational controls otherwise remain stable across
 * source refreshes and reassignment cannot reset the Requirement's age.
 */
export function applyRequirementLifecycle(requirement:Requirement,control?:RequirementLifecycleControl|null):Requirement{
  if(!control)return requirement;
  const terminal=sourceTerminal(requirement);
  const status=terminal?requirement.status:(control.statusOverride??requirement.status);
  const assignedPersonId=control.transfer?.nextPersonId||requirement.assignedPersonId;
  const deadline=control.deadlineOverride?.deadline||requirement.deadline;
  return{...requirement,status,assignedPersonId,deadline,updatedAt:control.updatedAt>requirement.updatedAt?control.updatedAt:requirement.updatedAt};
}

export function requirementClockSummary(requirement:Requirement,control?:RequirementLifecycleControl|null){
  const effective=applyRequirementLifecycle(requirement,control);
  return{
    createdAt:requirement.createdAt,
    originalDeadline:control?.deadlineOverride?.originalDeadline??requirement.deadline??null,
    currentDeadline:effective.deadline??null,
    firstAcknowledgedAt:control?.firstAcknowledgedAt??null,
    firstActionAt:control?.firstActionAt??null,
    currentOwnerReceivedAt:control?.transfer?.transferredAt??requirement.createdAt,
    currentOwnerAcceptedAt:control?.transfer?.acceptedAt??null,
  };
}
