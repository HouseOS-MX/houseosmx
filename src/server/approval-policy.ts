import {hasPermission,type AccessProfile,type Permission,type Position} from "@/config/access/permissions";
import type {ApprovalAuthorityStep} from "@/domain/approval";

export type ApprovalPolicyKey="LATE_CHECKOUT"|"GUEST_MOMENT_SPEND_GM"|"GUEST_MOMENT_SPEND_OWNER";

export type ApprovalPolicy={
  key:ApprovalPolicyKey;
  requestPermission:Permission;
  authorityChain:ApprovalAuthorityStep[];
};

const policies:Record<ApprovalPolicyKey,ApprovalPolicy>={
  LATE_CHECKOUT:{key:"LATE_CHECKOUT",requestPermission:"DEPARTURES_VIEW",authorityChain:[{label:"Authorized late-checkout approver",permission:"LATE_CHECKOUT_APPROVE"}]},
  // Decision 9 is an exact authority boundary. Position is part of the server
  // check so ordinary Guest Moments visibility never becomes spending authority.
  GUEST_MOMENT_SPEND_GM:{key:"GUEST_MOMENT_SPEND_GM",requestPermission:"GUEST_MOMENTS_VIEW",authorityChain:[{label:"General Manager · Guest Moment spend MXN 301–1000",permission:"GUEST_MOMENTS_VIEW",position:"General Manager"}]},
  GUEST_MOMENT_SPEND_OWNER:{key:"GUEST_MOMENT_SPEND_OWNER",requestPermission:"GUEST_MOMENTS_VIEW",authorityChain:[{label:"Owner · Guest Moment spend above MXN 1000",permission:"GUEST_MOMENTS_VIEW",position:"Owner"}]},
};

export function approvalPolicy(key:string):ApprovalPolicy|null{return Object.prototype.hasOwnProperty.call(policies,key)?policies[key as ApprovalPolicyKey]:null;}
export function canRequestApproval(profile:AccessProfile,key:string){const policy=approvalPolicy(key);return Boolean(policy&&hasPermission(profile,policy.requestPermission));}
export function canActAtApprovalStep(profile:AccessProfile,position:string,step:ApprovalAuthorityStep|null){if(!step)return false;if(step.position&&step.position!==position as Position)return false;return hasPermission(profile,step.permission);}
