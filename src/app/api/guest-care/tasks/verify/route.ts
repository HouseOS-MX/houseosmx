import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {getSharedDocument,saveSharedDocument,sessionUser} from "@/server/house-store";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {getRequirementDetail} from "@/server/requirement-engine";
import {recoveryChecklistVerificationDenial} from "@/server/recovery-checklist-verification";
import {projectHouseState} from "@/server/shared-state-policy";
import type {RuntimeState} from "@/domain/types";
export const runtime="nodejs";

async function postHandler(request:Request){
 const user=await sessionUser((await cookies()).get("houseos_session")?.value);
 if(!user)return Response.json({error:"Authentication required."},{status:401});
 const propertyId=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192",profile=await resolvedAccessProfileForUser(user);
 if(!profile||!hasPropertyAccess(profile,propertyId)||!hasPermission(profile,"GUEST_CASE_CLOSE"))return Response.json({error:"Recovery verification requires property access and GUEST_CASE_CLOSE."},{status:403});
 const body=await request.json().catch(()=>null);
 if(!body||typeof body.id!=="string"||!Number.isInteger(body.expectedRevision)||Object.keys(body).some(key=>!["id","expectedRevision"].includes(key)))return Response.json({error:"Only task id and expectedRevision are accepted."},{status:400});
 const current=await getSharedDocument("house");
 if(!current||current.revision!==body.expectedRevision)return Response.json({error:"Shared state changed. Refresh and review the recovery work again."},{status:409});
 const state=current.state as RuntimeState,task=state.tasks?.find(row=>row.id===body.id);
 if(!task?.requirementId)return Response.json({error:"Canonical recovery checklist task not found."},{status:404});
 const requirement=await getRequirementDetail(task.requirementId);
 if(!requirement||requirement.propertyId!==propertyId)return Response.json({error:"Canonical recovery Requirement not found in this property."},{status:404});
 const denied=recoveryChecklistVerificationDenial(task,requirement,profile,user.id,user.role);
 if(denied)return Response.json({error:denied},{status:403});
 // Recovery truth and submitted work must coexist in this same canonical snapshot.
 if(!state.guestCases?.some(row=>row.id===requirement.subjectId&&row.id===requirement.sourceRef))return Response.json({error:"Canonical guest case backing this recovery work is missing."},{status:409});
 const latest=await getRequirementDetail(requirement.id);
 if(JSON.stringify(latest)!==JSON.stringify(requirement))return Response.json({error:"Recovery Requirement changed. Refresh and review its policy again."},{status:409});
 const occurredAt=new Date().toISOString();
 const next:RuntimeState={...state,tasks:state.tasks.map(row=>row.id===task.id?{...row,status:"VERIFIED",verifier:user.displayName,verifiedByUserId:user.id,verifiedAt:occurredAt,recoveryVerification:{requirementId:requirement.id,standardId:requirement.policy.standardId!,standardVersion:requirement.policy.standardVersion!,verifierUserId:user.id,verifiedAt:occurredAt,evidence:[...(task.evidence||[])],result:"VERIFIED"},rejectionReason:undefined}:row),auditTrail:[{id:crypto.randomUUID(),time:occurredAt,type:"VERIFY",actor:user.displayName,record:JSON.stringify({action:"RECOVERY_CHECKLIST_VERIFY",verifierUserId:user.id,requirementId:requirement.id,standardId:requirement.policy.standardId,standardVersion:requirement.policy.standardVersion,evidence:task.evidence||[],result:"VERIFIED"}),occurredAt,source:"HOUSE_OS",entityType:"TASK",entityId:task.id,before:"SUBMITTED",after:"VERIFIED"},...(state.auditTrail||[])]};
 // Task, evidence reference and authenticated audit commit together. No case closure write.
 const saved=await saveSharedDocument("house",next,current.revision,user.displayName);
 if(!saved.ok)return Response.json({error:"Shared state changed. Nothing was verified. Refresh and review again."},{status:409});
 return Response.json({...saved.document,state:projectHouseState(saved.document.state,profile)},{headers:{"cache-control":"no-store"}});
}

export const POST=withHumanAttribution(postHandler);
