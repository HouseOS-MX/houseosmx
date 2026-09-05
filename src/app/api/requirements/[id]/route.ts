import {cookies} from "next/headers";
import {hasPermission} from "@/config/access/permissions";
import {requirementClockSummary} from "@/domain/requirement-lifecycle";
import {requirementResponseIntervention,requirementResponseState} from "@/domain/requirement-response";
import {sessionUser,getSharedDocument} from "@/server/house-store";
import {permissionDenied,resolvedAccessProfileForUser,userHasPermissionResolved} from "@/server/access-control";
import {getRequirementDetail} from "@/server/requirement-engine";
import {listOperationalEvents} from "@/server/binding-store";
import {applyRequirementLifecycleAction,type RequirementLifecycleAction} from "@/server/requirement-lifecycle-service";
import {getRequirementLifecycleControl} from "@/server/requirement-lifecycle-store";
import {readOperatingMode} from "@/server/operating-mode";
export const runtime="nodejs";export const dynamic="force-dynamic";
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
async function currentPersonId(userCode:string){const doc=await getSharedDocument("tools");if(!doc?.state||typeof doc.state!=="object"||Array.isArray(doc.state))return null;const people=Array.isArray((doc.state as Record<string,unknown>).people)?(doc.state as Record<string,unknown>).people as Array<Record<string,unknown>>:[];const person=people.find(row=>String(row.userCode||"")===userCode);return person&&typeof person.id==="string"?person.id:null;}
const managerActions=new Set(["REASSIGN","EXTEND_DEADLINE","CANCEL","DEFER"]);
const auditActions=new Set(["ATTRIBUTION"]);
const ownerActions=new Set(["ACKNOWLEDGE","START_ACTION","BLOCK","UNBLOCK","ADD_DEPENDENCY","RESOLVE_DEPENDENCY","DISPUTE","RESOLVE_DISPUTE","REOPEN"]);
const knownActions=new Set([...managerActions,...auditActions,...ownerActions,"ACCEPT_TRANSFER"]);
async function authorizeAction(user:NonNullable<Awaited<ReturnType<typeof actor>>>,action:RequirementLifecycleAction,requirement:NonNullable<Awaited<ReturnType<typeof getRequirementDetail>>>){
 const profile=await resolvedAccessProfileForUser(user);if(!profile)return{ok:false as const,response:Response.json({error:"Access profile unavailable."},{status:403}),personId:null};
 if(managerActions.has(action.type)&&!hasPermission(profile,"RESPONSIBLE_PERSON_SET"))return{ok:false as const,response:permissionDenied("RESPONSIBLE_PERSON_SET"),personId:null};
 if(auditActions.has(action.type)&&!hasPermission(profile,"SYSTEM_AUDIT_VIEW"))return{ok:false as const,response:permissionDenied("SYSTEM_AUDIT_VIEW"),personId:null};
 if((ownerActions.has(action.type)||action.type==="ACCEPT_TRANSFER")&&!hasPermission(profile,"SHIFT_EXECUTION"))return{ok:false as const,response:permissionDenied("SHIFT_EXECUTION"),personId:null};
 const personId=await currentPersonId(user.userCode);
 if(action.type==="ACCEPT_TRANSFER"){
  const control=await getRequirementLifecycleControl(requirement.id);if(!control?.transfer)return{ok:false as const,response:Response.json({error:"No ownership transfer is waiting for acceptance."},{status:409}),personId};
  if(!personId||control.transfer.nextPersonId!==personId)return{ok:false as const,response:Response.json({error:"Only the receiving person may accept this Requirement transfer."},{status:403}),personId};
 }
 if(ownerActions.has(action.type)&&requirement.assignedPersonId&&personId!==requirement.assignedPersonId&&!hasPermission(profile,"RESPONSIBLE_PERSON_SET"))return{ok:false as const,response:Response.json({error:"This Requirement is assigned to another person."},{status:403}),personId};
 return{ok:true as const,profile,personId,response:null};
}
const responseSnapshot=(requirement:NonNullable<Awaited<ReturnType<typeof getRequirementDetail>>>,control:Awaited<ReturnType<typeof getRequirementLifecycleControl>>)=>{const response=requirementResponseState(requirement,control);return{response,responseIntervention:requirementResponseIntervention(requirement,response)}};
export async function GET(_:Request,{params}:{params:Promise<{id:string}>}){const user=await actor();if(!user)return Response.json({error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"OPERATIONS_VIEW"))return permissionDenied("OPERATIONS_VIEW");const {id}=await params;const requirement=await getRequirementDetail(id);if(!requirement)return Response.json({error:"Requirement not found."},{status:404});const [events,control,mode]=await Promise.all([listOperationalEvents({requirementId:id,limit:250}),getRequirementLifecycleControl(id),readOperatingMode()]);return Response.json({ok:true,requirement,control,clocks:requirementClockSummary(requirement,control),...responseSnapshot(requirement,control),operatingMode:mode.state.mode,accountabilityEnforced:mode.state.mode==="LIVE",events},{headers:{"cache-control":"no-store"}})}
export async function PATCH(request:Request,{params}:{params:Promise<{id:string}>}){const user=await actor();if(!user)return Response.json({error:"Authentication required."},{status:401});const {id}=await params;const requirement=await getRequirementDetail(id);if(!requirement)return Response.json({error:"Requirement not found."},{status:404});const body=await request.json().catch(()=>null);const type=body&&typeof body==="object"&&!Array.isArray(body)?(body as Record<string,unknown>).type:null;if(typeof type!=="string"||!knownActions.has(type))return Response.json({error:"A recognized Requirement lifecycle action is required."},{status:400});const action=body as RequirementLifecycleAction;const access=await authorizeAction(user,action,requirement);if(!access.ok)return access.response;try{const result=await applyRequirementLifecycleAction(id,action,{id:user.id,name:user.displayName}),mode=await readOperatingMode(),response=requirementResponseState(result.requirement,result.control);return Response.json({ok:true,...result,clocks:requirementClockSummary(result.requirement,result.control),response,responseIntervention:requirementResponseIntervention(result.requirement,response),operatingMode:mode.state.mode,accountabilityEnforced:mode.state.mode==="LIVE"},{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({error:error instanceof Error?error.message:"Requirement lifecycle action failed."},{status:400})}}
