import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {getSharedDocument,saveSharedDocument,sessionUser} from "@/server/house-store";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {frontDeskVerificationDenial} from "@/server/front-desk-verification";
import {projectHouseState} from "@/server/shared-state-policy";
import type {RuntimeState} from "@/domain/types";
export const runtime="nodejs";
async function postHandler(request:Request){
 const user=await sessionUser((await cookies()).get("houseos_session")?.value);
 if(!user)return Response.json({error:"Unauthorized"},{status:401});
 const profile=await resolvedAccessProfileForUser(user);
 if(!profile||!hasPropertyAccess(profile,process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192")||!hasPermission(profile,"FRONT_DESK_VIEW")||!hasPermission(profile,"FRONT_DESK_VERIFY"))return Response.json({error:"Front Desk view and verification authority for this property are required."},{status:403});
 const body=await request.json().catch(()=>null);
 if(!body||typeof body.id!=="string"||!Number.isInteger(body.expectedRevision)||Object.keys(body).some(k=>!["id","expectedRevision"].includes(k)))return Response.json({error:"Only task id and expectedRevision are accepted."},{status:400});
 const current=await getSharedDocument("house");
 if(!current||current.revision!==body.expectedRevision)return Response.json({error:"Shared state changed. Refresh and review the work again."},{status:409});
 const state=current.state as RuntimeState,task=state.tasks?.find(t=>t.id===body.id);
 if(!task)return Response.json({error:"Canonical task not found."},{status:404});
 const denied=frontDeskVerificationDenial(task,profile,user.id);
 if(denied)return Response.json({error:denied},{status:403});
 const occurredAt=new Date().toISOString();
 const next:RuntimeState={...state,tasks:state.tasks.map(t=>t.id===task.id?{...t,status:"VERIFIED",verifier:user.displayName,verifiedByUserId:user.id,verifiedAt:occurredAt,rejectionReason:undefined}:t),auditTrail:[{id:crypto.randomUUID(),time:occurredAt,type:"VERIFY",actor:user.displayName,record:`${task.title} independently verified`,occurredAt,source:"HOUSE_OS",entityType:"TASK",entityId:task.id,before:"SUBMITTED",after:"VERIFIED"},...(state.auditTrail||[])]};
 const saved=await saveSharedDocument("house",next,current.revision,user.displayName);
 if(!saved.ok)return Response.json({error:"Shared state changed. Refresh and review the work again."},{status:409});
 return Response.json({...saved.document,state:projectHouseState(saved.document.state,profile)},{headers:{"cache-control":"no-store"}});
}

export const POST=withHumanAttribution(postHandler);
