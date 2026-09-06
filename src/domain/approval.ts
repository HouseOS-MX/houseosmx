import type {Permission,Position} from "@/config/access/permissions";

export type ApprovalStatus="REQUESTED"|"PENDING"|"APPROVED"|"DECLINED"|"ESCALATED"|"SUPERSEDED";
export type ApprovalEventType="REQUESTED"|"PENDING"|"APPROVED"|"DECLINED"|"ESCALATED"|"SUPERSEDED";

export type ApprovalAuthorityStep={
  label:string;
  permission:Permission;
  position?:Position;
};

export type ApprovalEvent={
  id:string;
  type:ApprovalEventType;
  at:string;
  actorId:string;
  actorName:string;
  note?:string;
  authorityIndex:number;
};

export type Approval={
  id:string;
  propertyId:string;
  policyKey:string;
  dedupeKey:string;
  subjectType:string;
  subjectId:string;
  requiredDecision:string;
  impact:string;
  amount?:number;
  recommendedAction:string;
  noDecisionConsequence:string;
  requestedBy:{id:string;name:string};
  requestedAt:string;
  dueAt:string|null;
  authorityChain:ApprovalAuthorityStep[];
  authorityIndex:number;
  status:ApprovalStatus;
  policyGap?:"APPROVAL_DEADLINE_UNDEFINED"|"AUTHORITY_FALLBACK_UNDEFINED";
  decidedAt?:string;
  decidedBy?:{id:string;name:string};
  decisionNote?:string;
  escalatedAt?:string;
  metadata?:Record<string,unknown>;
  events:ApprovalEvent[];
};

export type CreateApprovalInput=Omit<Approval,"status"|"authorityIndex"|"policyGap"|"events"|"decidedAt"|"decidedBy"|"decisionNote"|"escalatedAt">;

type Actor={id:string;name:string};

const event=(approvalId:string,type:ApprovalEventType,actor:Actor,at:string,authorityIndex:number,note?:string):ApprovalEvent=>({
  id:`${approvalId}:${type}:${at}:${authorityIndex}`,
  type,at,actorId:actor.id,actorName:actor.name,note:note?.trim()||undefined,authorityIndex,
});

export function createApproval(input:CreateApprovalInput):Approval{
  if(!input.authorityChain.length)throw new Error("Approval authority chain is required.");
  const policyGap=input.dueAt?undefined:"APPROVAL_DEADLINE_UNDEFINED" as const;
  const approval:Approval={...input,status:"REQUESTED",authorityIndex:0,policyGap,events:[]};
  return{...approval,events:[event(approval.id,"REQUESTED",approval.requestedBy,approval.requestedAt,0)]};
}

export function markApprovalPending(approval:Approval,actor:Actor,at:string,note?:string):Approval{
  if(["APPROVED","DECLINED","SUPERSEDED"].includes(approval.status))return approval;
  return{...approval,status:"PENDING",events:[...approval.events,event(approval.id,"PENDING",actor,at,approval.authorityIndex,note)]};
}

export function approveApproval(approval:Approval,actor:Actor,at:string,note?:string):Approval{
  if(["APPROVED","DECLINED","SUPERSEDED"].includes(approval.status))return approval;
  return{...approval,status:"APPROVED",decidedAt:at,decidedBy:actor,decisionNote:note?.trim()||undefined,policyGap:undefined,events:[...approval.events,event(approval.id,"APPROVED",actor,at,approval.authorityIndex,note)]};
}

export function declineApproval(approval:Approval,actor:Actor,at:string,note?:string):Approval{
  if(["APPROVED","DECLINED","SUPERSEDED"].includes(approval.status))return approval;
  return{...approval,status:"DECLINED",decidedAt:at,decidedBy:actor,decisionNote:note?.trim()||undefined,events:[...approval.events,event(approval.id,"DECLINED",actor,at,approval.authorityIndex,note)]};
}

export function approvalNeedsEscalation(approval:Approval,now:string|Date){
  if(["APPROVED","DECLINED","SUPERSEDED"].includes(approval.status)||!approval.dueAt)return false;
  const due=Date.parse(approval.dueAt),current=now instanceof Date?now.getTime():Date.parse(now);
  return Number.isFinite(due)&&Number.isFinite(current)&&current>=due;
}

export function escalateApproval(approval:Approval,actor:Actor,at:string,note?:string,nextDueAt?:string|null):Approval{
  if(["APPROVED","DECLINED","SUPERSEDED"].includes(approval.status))return approval;
  const nextIndex=approval.authorityIndex+1;
  if(nextIndex>=approval.authorityChain.length){
    return{...approval,status:"ESCALATED",escalatedAt:at,policyGap:"AUTHORITY_FALLBACK_UNDEFINED",events:[...approval.events,event(approval.id,"ESCALATED",actor,at,approval.authorityIndex,note||"No further approved authority fallback is configured.")]};
  }
  const dueAt=nextDueAt===undefined?null:nextDueAt;
  return{
    ...approval,
    status:"ESCALATED",
    authorityIndex:nextIndex,
    dueAt,
    escalatedAt:at,
    policyGap:dueAt?undefined:"APPROVAL_DEADLINE_UNDEFINED",
    events:[...approval.events,event(approval.id,"ESCALATED",actor,at,nextIndex,note)],
  };
}

export function currentApprovalAuthority(approval:Approval){return approval.authorityChain[approval.authorityIndex]??null;}
export function approvalIsOpen(approval:Approval){return !["APPROVED","DECLINED","SUPERSEDED"].includes(approval.status);}

/** A superseded request is terminal and can no longer grant authority. */
export function supersedeApproval(approval:Approval,actor:Actor,at:string,note?:string):Approval{
 if(!approvalIsOpen(approval))return approval;
 return{...approval,status:"SUPERSEDED",decidedAt:at,decidedBy:actor,decisionNote:note,events:[...approval.events,event(approval.id,"SUPERSEDED",actor,at,approval.authorityIndex,note)]};
}

