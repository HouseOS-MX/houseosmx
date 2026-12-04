import type {HumanAttributed} from './human-attribution';
import type {Requirement,RequirementStatus} from "@/domain/requirement";

export type FailureAttribution="OWNER_EXECUTION"|"DEPENDENCY_FAILURE"|"RESOURCE_STAFFING_CONSTRAINT"|"EXTERNAL_VENDOR"|"GUEST_UNAVAILABLE"|"SOURCE_SYSTEM_ERROR"|"HIGHER_PRIORITY_WORK"|"OPERATING_RULE_FAILURE"|"CAUSE_UNCONFIRMED";

export type RequirementBlock=HumanAttributed&{blocker:string;impact:string;attemptedActions:string[];recommendedNext:string;neededUnblocker:string;recordedAt:string;recordedBy:string};
export type RequirementDeferral=HumanAttributed&{reason:string;scheduledAt:string;operationalImpact:string;guestEffect:string;temporaryControl?:string;recordedAt:string;recordedBy:string};
export type RequirementDispute=HumanAttributed&{reason:string;evidence:string;recommendedCorrection:string;recordedAt:string;recordedBy:string};
export type RequirementDeadlineOverride=HumanAttributed&{originalDeadline:string|null;deadline:string;reason:string;approvedAt:string;approvedBy:string;wasAlreadyLate:boolean};
export type RequirementTransfer=HumanAttributed&{previousPersonId?:string;previousOwnerAcceptedAt?:string;nextPersonId:string;reason:string;transferredAt:string;transferredBy:string;transferredById?:string;acceptedAt?:string;acceptedBy?:string};
export type RequirementAttribution=HumanAttributed&{cause:FailureAttribution;reason:string;evidence:string;recordedAt:string;recordedBy:string};

export interface RequirementLifecycleControl extends HumanAttributed{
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
  commissioningHistory?:import('./commissioning-capacity-history').CapacityCommissioningHistory;
  reopenedAt?:string;
  reopenedBy?:string;
  updatedAt:string;
}

export const emptyRequirementLifecycle=(requirementId:string,at=new Date().toISOString()):RequirementLifecycleControl=>({requirementId,dependencyIds:[],updatedAt:at});
export const requirementTransferPending=(transfer?:RequirementTransfer|null)=>Boolean(transfer&&!transfer.acceptedAt);

const sourceTerminal=(requirement:Requirement)=>requirement.status==="VERIFIED"||requirement.status==="SUPERSEDED";

/** D10 / D21: requesting a transfer is not ownership transfer. The outgoing
 * effective owner remains accountable until the named receiver accepts. */
export function effectiveRequirementOwnerPersonId(requirement:Requirement,control?:RequirementLifecycleControl|null){
  const transfer=control?.transfer;
  if(!transfer)return requirement.assignedPersonId;
  if(transfer.acceptedAt)return transfer.nextPersonId;
  return transfer.previousPersonId||requirement.assignedPersonId;
}

/**
 * Applies human lifecycle state without rewriting source truth. Source-verified
 * outcomes always win; operational controls otherwise remain stable across
 * source refreshes and reassignment cannot reset the Requirement's age.
 */
export function applyRequirementLifecycle(requirement:Requirement,control?:RequirementLifecycleControl|null):Requirement{
  if(!control)return requirement;
  const terminal=sourceTerminal(requirement);
  // An earlier cancellation cannot hide a new, explicitly audited case reassessment.
  // Other independent blockers, ownership and deadlines remain governed.
  const reassessed=requirement.source==="GUEST"&&Boolean(requirement.policy.guestCaseWorkEpoch)&&Date.parse(requirement.policy.guestCaseReopenedAt||"")>Date.parse(control.cancellation?.cancelledAt||control.updatedAt);
  const override=reassessed&&control.statusOverride==="CANCELLED"?undefined:control.statusOverride;
  const status=terminal?requirement.status:(override??requirement.status);
  const assignedPersonId=effectiveRequirementOwnerPersonId(requirement,control);
  const deadline=requirement.policy?.deadlineIssue?undefined:control.deadlineOverride?.deadline||requirement.deadline;
  return{...requirement,status,assignedPersonId,deadline,updatedAt:control.updatedAt>requirement.updatedAt?control.updatedAt:requirement.updatedAt};
}

export function requirementClockSummary(requirement:Requirement,control?:RequirementLifecycleControl|null){
  const effective=applyRequirementLifecycle(requirement,control),transfer=control?.transfer;
  const accepted=Boolean(transfer?.acceptedAt);
  const currentOwnerAcceptedAt=accepted?transfer!.acceptedAt??null:transfer?.previousOwnerAcceptedAt??null;
  const currentOwnerReceivedAt=currentOwnerAcceptedAt||requirement.createdAt;
  return{
    createdAt:requirement.createdAt,
    originalDeadline:control?.deadlineOverride?.originalDeadline??requirement.deadline??null,
    currentDeadline:effective.deadline??null,
    firstAcknowledgedAt:control?.firstAcknowledgedAt??null,
    firstActionAt:control?.firstActionAt??null,
    currentOwnerReceivedAt,
    currentOwnerAcceptedAt,
  };
}
