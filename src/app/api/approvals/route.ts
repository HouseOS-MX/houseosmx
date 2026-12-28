import {withHumanAttribution} from '@/server/human-attribution-context';
import {archivedBirthdayAlert} from "@/domain/deeper-house-review";
import {operatingDateFor} from "@/domain/operating-day";
import {randomUUID} from "node:crypto";
import {cookies} from "next/headers";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {approveApproval,createApproval,currentApprovalAuthority,declineApproval,escalateApproval,markApprovalPending,type Approval} from "@/domain/approval";
import {permissionDenied,resolvedAccessProfileForUser} from "@/server/access-control";
import {appendAuditLedger} from "@/server/audit-ledger";
import {approvalPolicy,canActAtApprovalStep,canRequestApproval} from "@/server/approval-policy";
import {createApprovalRecord,getApproval,listApprovals,updateApprovalRecord} from "@/server/approval-store";
import {sessionUser} from "@/server/house-store";
import {activateGuestMomentApproval} from '@/server/guest-moment-service';

export const runtime="nodejs";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const text=(value:unknown)=>typeof value==="string"&&value.trim()?value.trim():null;
const object=(value:unknown):Record<string,unknown>|undefined=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:undefined;

async function access(){
  const store=await cookies();const user=await sessionUser(store.get("houseos_session")?.value);
  if(!user)return{user:null,profile:null,response:Response.json({ok:false,error:"Unauthorized"},{status:401})};
  const profile=await resolvedAccessProfileForUser(user);
  if(!profile||!hasPropertyAccess(profile,PROPERTY_ID))return{user:null,profile:null,response:Response.json({ok:false,error:"Property access required."},{status:403})};
  return{user,profile,response:null};
}

const visibleTo=(approval:Approval,userId:string,position:string,profile:NonNullable<Awaited<ReturnType<typeof resolvedAccessProfileForUser>>>)=>
  approval.requestedBy.id===userId||canActAtApprovalStep(profile,position,currentApprovalAuthority(approval))||hasPermission(profile,"SYSTEM_AUDIT_VIEW");

export async function GET(){
  const auth=await access();if(auth.response||!auth.user||!auth.profile)return auth.response!;
  const visible=(await listApprovals())
    .filter(row=>row.propertyId===PROPERTY_ID&&visibleTo(row,auth.user.id,auth.user.role,auth.profile))
    .map(approval=>({...approval,canAct:canActAtApprovalStep(auth.profile!,auth.user!.role,currentApprovalAuthority(approval)),isRequester:approval.requestedBy.id===auth.user!.id,currentAuthority:currentApprovalAuthority(approval)}));
  const day=operatingDateFor();
  const approvals:typeof visible=[],archived:typeof visible=[];
  for(const row of visible)(archivedBirthdayAlert(row,day)?archived:approvals).push(row);
  return Response.json({ok:true,approvals,archived},{headers:{"cache-control":"no-store"}});
}

async function postHandler(request:Request){
  const auth=await access();if(auth.response||!auth.user||!auth.profile)return auth.response!;
  const body=await request.json().catch(()=>null) as Record<string,unknown>|null;
  if(!body)return Response.json({ok:false,error:"Approval request body is required."},{status:400});
  const policyKey=text(body.policyKey),subjectType=text(body.subjectType),subjectId=text(body.subjectId),requiredDecision=text(body.requiredDecision),impact=text(body.impact),recommendedAction=text(body.recommendedAction),noDecisionConsequence=text(body.noDecisionConsequence),dedupeKey=text(body.dedupeKey);
  if(!policyKey||!subjectType||!subjectId||!requiredDecision||!impact||!recommendedAction||!noDecisionConsequence||!dedupeKey)return Response.json({ok:false,error:"policyKey, subject, requiredDecision, impact, recommendedAction, noDecisionConsequence and dedupeKey are required."},{status:400});
  const policy=approvalPolicy(policyKey);if(!policy)return Response.json({ok:false,error:"Approval policy is not implemented."},{status:400});
  if(!canRequestApproval(auth.profile,policyKey))return permissionDenied(policy.requestPermission);
  const amount=typeof body.amount==="number"&&Number.isFinite(body.amount)?body.amount:undefined;
  const dueAt=text(body.dueAt);
  if(dueAt&&!Number.isFinite(Date.parse(dueAt)))return Response.json({ok:false,error:"dueAt must be a valid timestamp."},{status:400});
  const now=new Date().toISOString();const actor={id:auth.user.id,name:auth.user.displayName};
  const approval=createApproval({
    id:randomUUID(),propertyId:PROPERTY_ID,policyKey,dedupeKey,subjectType,subjectId,requiredDecision,impact,amount,recommendedAction,noDecisionConsequence,
    requestedBy:actor,requestedAt:now,dueAt:dueAt||null,authorityChain:policy.authorityChain,metadata:object(body.metadata),
  });
  const created=await createApprovalRecord(approval,auth.user.displayName);
  if(!created.created)return Response.json({ok:true,created:false,approval:created.approval},{headers:{"cache-control":"no-store"}});
  const step=currentApprovalAuthority(approval);const requesterAuthorized=canActAtApprovalStep(auth.profile,auth.user.role,step);
  const updated=await updateApprovalRecord(approval.id,auth.user.displayName,current=>requesterAuthorized?approveApproval(current,actor,now,"Requester already holds the required decision authority."):markApprovalPending(current,actor,now,"Awaiting authorized decision."));
  const finalApproval=updated?.approval||approval;
  await appendAuditLedger({actor:auth.user.displayName,action:requesterAuthorized?"APPROVAL_APPROVED":"APPROVAL_REQUESTED",scope:"approvals-v1",target:approval.id,changedKeys:["status"],source:"HOUSE_OS",beforeRevision:created.revision,afterRevision:updated?.revision??created.revision,note:`${policyKey} · ${subjectType} ${subjectId} · ${finalApproval.status}${finalApproval.policyGap?` · ${finalApproval.policyGap}`:""}`});
  return Response.json({ok:true,created:true,approval:finalApproval},{headers:{"cache-control":"no-store"}});
}

async function patchHandler(request:Request){
  const auth=await access();if(auth.response||!auth.user||!auth.profile)return auth.response!;
  const body=await request.json().catch(()=>null) as Record<string,unknown>|null;
  const id=text(body?.id),action=text(body?.action),note=text(body?.note),nextDueAt=text(body?.nextDueAt);
  if(!id||!action||!["APPROVE","DECLINE","ESCALATE"].includes(action))return Response.json({ok:false,error:"id and a valid action are required."},{status:400});
  if(nextDueAt&&!Number.isFinite(Date.parse(nextDueAt)))return Response.json({ok:false,error:"nextDueAt must be a valid timestamp."},{status:400});
  const current=await getApproval(id);if(!current||current.propertyId!==PROPERTY_ID)return Response.json({ok:false,error:"Approval not found."},{status:404});
  const step=currentApprovalAuthority(current);if(!canActAtApprovalStep(auth.profile,auth.user.role,step))return step?permissionDenied(step.permission):Response.json({ok:false,error:"No current approval authority is configured."},{status:409});
  const now=new Date().toISOString(),actor={id:auth.user.id,name:auth.user.displayName};
  const updated=await updateApprovalRecord(id,auth.user.displayName,row=>action==="APPROVE"?approveApproval(row,actor,now,note||undefined):action==="DECLINE"?declineApproval(row,actor,now,note||undefined):escalateApproval(row,actor,now,note||undefined,nextDueAt||null));
  if(!updated)return Response.json({ok:false,error:"Approval not found."},{status:404});
  const birthdayApproval=action==='APPROVE'&&updated.approval.subjectType==='GUEST_MOMENT'&&updated.approval.status==='APPROVED';
  if(updated.changed)await appendAuditLedger({actor:auth.user.displayName,action:`APPROVAL_${action}`,scope:"approvals-v1",target:id,changedKeys:["status","authorityIndex"],source:"HOUSE_OS",beforeRevision:null,afterRevision:updated.revision,note:note||undefined});
  if(birthdayApproval){try{await activateGuestMomentApproval(id,auth.user.displayName);}catch(error){return Response.json({ok:false,approval:updated.approval,error:`Approval is recorded, but birthday work was not confirmed. ${error instanceof Error?error.message:'Retry this same approval.'}`},{status:409,headers:{'cache-control':'no-store'}});}}
  return Response.json({ok:true,approval:updated.approval},{headers:{"cache-control":"no-store"}});
}

export const POST=withHumanAttribution(postHandler);
export const PATCH=withHumanAttribution(patchHandler);
