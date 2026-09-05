import {hasPermission,type AccessProfile,type Permission,type Position} from "@/config/access/permissions";
import type {ApprovalAuthorityStep} from "@/domain/approval";

export type ApprovalPolicyKey="LATE_CHECKOUT";

export type ApprovalPolicy={
  key:ApprovalPolicyKey;
  requestPermission:Permission;
  authorityChain:ApprovalAuthorityStep[];
};

const policies:Record<ApprovalPolicyKey,ApprovalPolicy>={
  LATE_CHECKOUT:{
    key:"LATE_CHECKOUT",
    requestPermission:"DEPARTURES_VIEW",
    authorityChain:[{label:"Authorized late-checkout approver",permission:"LATE_CHECKOUT_APPROVE"}],
  },
};

export function approvalPolicy(key:string):ApprovalPolicy|null{return Object.prototype.hasOwnProperty.call(policies,key)?policies[key as ApprovalPolicyKey]:null;}

export function canRequestApproval(profile:AccessProfile,key:string){const policy=approvalPolicy(key);return Boolean(policy&&hasPermission(profile,policy.requestPermission));}

export function canActAtApprovalStep(profile:AccessProfile,position:string,step:ApprovalAuthorityStep|null){
  if(!step)return false;
  if(step.position&&step.position!==position as Position)return false;
  return hasPermission(profile,step.permission);
}
