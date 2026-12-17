import {confirmHandoverRecipient} from '@/server/handover-planner';
import {acceptGuestHandoffRequirement} from '@/server/guest-case-handoff';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {operatingDateFor} from "@/domain/operating-day";
import {deadlineExtensionAuthority,roleCanExtendDeadline} from "@/domain/requirement-authority";
import {requirementClockSummary} from "@/domain/requirement-lifecycle";
import {requirementResponseIntervention,requirementResponseState} from "@/domain/requirement-response";
import type {RosterPerson,ToolsState} from "@/domain/tools";
import type {RuntimeState} from "@/domain/types";
import {guestConsequenceQueueItem} from "@/domain/guest-consequence-verification";
import {sessionUser,getSharedDocument} from "@/server/house-store";
import {permissionDenied,resolvedAccessProfileForUser,userHasPermissionResolved} from "@/server/access-control";
import {getRequirementDetail} from "@/server/requirement-engine";
import {getRetainedControlQueue} from "@/server/control-engine";
import {listOperationalEvents,listAllRequirements} from "@/server/binding-store";
import {applyRequirementLifecycleAction,type RequirementLifecycleAction} from "@/server/requirement-lifecycle-service";
import {getRequirementLifecycleControl} from "@/server/requirement-lifecycle-store";
import {readOperatingMode} from "@/server/operating-mode";
import {canonicalPersonForUser} from "@/server/person-model";
export const runtime="nodejs";export const dynamic="force-dynamic";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
async function toolsState(){const doc=await getSharedDocument("tools");return doc?.state&&typeof doc.state==="object"&&!Array.isArray(doc.state)?doc.state as Partial<ToolsState>:{};}
async function currentPersonId(userId:string){return(await canonicalPersonForUser(userId))?.id||null;}
const requirementOperatingDate=(value:string)=>{const parsed=Date.parse(value);return Number.isFinite(parsed)?operatingDateFor(new Date(parsed)):null;};
const isArrivalWork=(requirement:NonNullable<Awaited<ReturnType<typeof getRequirementDetail>>>)=>requirement.source==="CLOUDBEDS"&&requirement.sourceRef.startsWith("arrival-ready-");
const extensionAuthority=(requirement:NonNullable<Awaited<ReturnType<typeof getRequirementDetail>>>)=>deadlineExtensionAuthority(requirement,{isArrivalWork:isArrivalWork(requirement)});
const managerActions=new Set(["REASSIGN","EXTEND_DEADLINE","CANCEL","DEFER"]);
const auditActions=new Set(["ATTRIBUTION"]);
const ownerActions=new Set(["ACKNOWLEDGE","START_ACTION","BLOCK","UNBLOCK","ADD_DEPENDENCY","RESOLVE_DEPENDENCY","DISPUTE","RESOLVE_DISPUTE","REOPEN"]);
const knownActions=new Set([...managerActions,...auditActions,...ownerActions,"ACCEPT_TRANSFER"]);
async function authorizeAction(user:NonNullable<Awaited<ReturnType<typeof actor>>>,action:RequirementLifecycleAction,requirement:NonNullable<Awaited<ReturnType<typeof getRequirementDetail>>>){
 const profile=await resolvedAccessProfileForUser(user);if(!profile)return{ok:false as const,response:Response.json({error:"Access profile unavailable."},{status:403}),personId:null};
 if(managerActions.has(action.type)&&!hasPermission(profile,"RESPONSIBLE_PERSON_SET"))return{ok:false as const,response:permissionDenied("RESPONSIBLE_PERSON_SET"),personId:null};
 if(action.type==="EXTEND_DEADLINE"){
  const authority=extensionAuthority(requirement);
  if(!roleCanExtendDeadline(user.role,authority))return{ok:false as const,response:Response.json({error:`${authority} authority is required to extend this Requirement deadline. Urgent, critical, guest-impact and arrival commitments cannot be extended by normal manager authority.`},{status:403}),personId:null};
 }
 if(auditActions.has(action.type)&&!hasPermission(profile,"SYSTEM_AUDIT_VIEW"))return{ok:false as const,response:permissionDenied("SYSTEM_AUDIT_VIEW"),personId:null};
 if((ownerActions.has(action.type)||action.type==="ACCEPT_TRANSFER")&&!hasPermission(profile,"SHIFT_EXECUTION"))return{ok:false as const,response:permissionDenied("SHIFT_EXECUTION"),personId:null};
 const personId=await currentPersonId(user.id);
 if(action.type==="ACCEPT_TRANSFER"){
  if(!hasPropertyAccess(profile,requirement.propertyId))return{ok:false as const,response:Response.json({error:"This Requirement is outside the account's property access."},{status:403}),personId};
  const control=await getRequirementLifecycleControl(requirement.id);if(!control?.transfer||control.transfer.acceptedAt)return{ok:false as const,response:Response.json({error:"No ownership transfer is waiting for acceptance."},{status:409}),personId};
  if(!personId||control.transfer.nextPersonId!==personId)return{ok:false as const,response:Response.json({error:"Only the receiving person may accept this Requirement transfer."},{status:403}),personId};
 }
 if(ownerActions.has(action.type)&&requirement.assignedPersonId&&personId!==requirement.assignedPersonId&&!hasPermission(profile,"RESPONSIBLE_PERSON_SET"))return{ok:false as const,response:Response.json({error:"This Requirement is assigned to another person."},{status:403}),personId};
 return{ok:true as const,profile,personId,response:null};
}
const responseSnapshot=(requirement:NonNullable<Awaited<ReturnType<typeof getRequirementDetail>>>,control:Awaited<ReturnType<typeof getRequirementLifecycleControl>>)=>{const response=requirementResponseState(requirement,control);return{response,responseIntervention:requirementResponseIntervention(requirement,response)}};
const guestConsequenceSnapshot=(requirement:NonNullable<Awaited<ReturnType<typeof getRequirementDetail>>>,houseDoc:Awaited<ReturnType<typeof getSharedDocument>>)=>{const runtime=(houseDoc?.state||{}) as Partial<RuntimeState>,guestCase=(runtime.guestCases||[]).find(row=>row.id===(requirement.guestCaseId||requirement.sourceRef));return guestConsequenceQueueItem(requirement,guestCase,runtime.tasks||[]);};
export async function GET(_:Request,{params}:{params:Promise<{id:string}>}){const user=await actor();if(!user)return Response.json({error:"Authentication required."},{status:401});if(!await userHasPermissionResolved(user,"OPERATIONS_VIEW"))return permissionDenied("OPERATIONS_VIEW");const profile=await resolvedAccessProfileForUser(user);if(!profile)return Response.json({error:"Access profile unavailable."},{status:403});const {id}=await params;const requirement=await getRequirementDetail(id);if(!requirement)return Response.json({error:"Requirement not found."},{status:404});const [events,control,mode,tools,activeRequirements,personId,houseDoc,controlQueue]=await Promise.all([listOperationalEvents({requirementId:id,limit:250}),getRequirementLifecycleControl(id),readOperatingMode(),toolsState(),listAllRequirements({propertyId:PROPERTY_ID,activeOnly:true}),currentPersonId(user.id),getSharedDocument("house"),getRetainedControlQueue()]);const canManage=hasPermission(profile,"RESPONSIBLE_PERSON_SET"),canAudit=hasPermission(profile,"SYSTEM_AUDIT_VIEW"),canExecute=hasPermission(profile,"SHIFT_EXECUTION"),deadlineAuthority=extensionAuthority(requirement),canExtendDeadline=canManage&&roleCanExtendDeadline(user.role,deadlineAuthority),people=(tools.people||[]).filter((person:RosterPerson)=>person.active).map(person=>({id:person.id,name:person.name,primaryFunction:person.primaryFunction})).sort((a,b)=>a.name.localeCompare(b.name)),operatingDate=houseDoc?.state&&typeof houseDoc.state==="object"&&!Array.isArray(houseDoc.state)&&typeof (houseDoc.state as Record<string,unknown>).operatingDate==="string"?(houseDoc.state as Record<string,unknown>).operatingDate as string:null,visibleRequirements=activeRequirements.filter(row=>controlQueue.items.some(item=>item.requirementId===row.id)),dependencies=visibleRequirements.filter(row=>row.id!==id).map(row=>({id:row.id,observation:row.observation,owner:row.assignedPersonId||row.ownerFunction,priority:row.priority})).slice(0,100),management=controlQueue.items.find(item=>item.requirementId===id)?.management||null;return Response.json({ok:true,requirement,control,clocks:requirementClockSummary(requirement,control),...responseSnapshot(requirement,control),management,guestConsequenceVerification:guestConsequenceSnapshot(requirement,houseDoc),operatingMode:mode.state.mode,accountabilityEnforced:mode.state.mode==="LIVE",actionAccess:{canExecute,canManage,canAudit,canExtendDeadline,deadlineExtensionAuthority:deadlineAuthority,canAcceptTransfer:Boolean(control?.transfer&&!control.transfer.acceptedAt&&personId===control.transfer.nextPersonId)},people:canManage?people:[],dependencyOptions:canExecute?dependencies:[],events},{headers:{"cache-control":"no-store"}})}
async function patchHandler(request:Request,{params}:{params:Promise<{id:string}>}){const user=await actor();if(!user)return Response.json({error:"Authentication required."},{status:401});const {id}=await params;const requirement=await getRequirementDetail(id);if(!requirement)return Response.json({error:"Requirement not found."},{status:404});const body=await request.json().catch(()=>null);const type=body&&typeof body==="object"&&!Array.isArray(body)?(body as Record<string,unknown>).type:null;if(typeof type!=="string"||!knownActions.has(type))return Response.json({error:"A recognized Requirement lifecycle action is required."},{status:400});const action=body as RequirementLifecycleAction;if(action.type==='REASSIGN'&&requirement.policy.guestOperationalHandoff)return Response.json({ok:false,error:'This operational handoff is bound to the named case recipient. Do not transfer it independently of the case.'},{status:409,headers:{'cache-control':'no-store'}});if(action.type==='ACCEPT_TRANSFER'&&requirement.policy.guestOperationalHandoff){try{return Response.json({ok:true,handoff:await acceptGuestHandoffRequirement(id,user)},{headers:{'cache-control':'no-store'}});}catch{return Response.json({ok:false,error:'Operational handoff acceptance is unconfirmed or not authorized. Check the saved work before trying again.'},{status:409,headers:{'cache-control':'no-store'}});}}const access=await authorizeAction(user,action,requirement);if(!access.ok)return access.response;
 if(action.type==='REASSIGN'&&'handoverVersion' in action){
  const confirmed=await confirmHandoverRecipient(access.profile,requirement,action.nextPersonId,action.handoverVersion).catch(()=>false);
  if(!confirmed)return Response.json({ok:false,code:'HANDOVER_CHANGED',error:'Coverage or ownership changed. Refresh and check the recipient again.'},{status:409,headers:{'cache-control':'no-store'}});
 }
 try{const result=await applyRequirementLifecycleAction(id,action,{id:user.id,name:user.displayName}),[mode,controlQueue]=await Promise.all([readOperatingMode(),getRetainedControlQueue()]),response=requirementResponseState(result.requirement,result.control),management=controlQueue.items.find(item=>item.requirementId===id)?.management||null;if(action.type==="ACCEPT_TRANSFER"&&!hasPermission(access.profile,"OPERATIONS_VIEW"))return Response.json({ok:true},{headers:{"cache-control":"no-store"}});return Response.json({ok:true,...result,clocks:requirementClockSummary(result.requirement,result.control),response,responseIntervention:requirementResponseIntervention(result.requirement,response),management,operatingMode:mode.state.mode,accountabilityEnforced:mode.state.mode==="LIVE"},{headers:{"cache-control":"no-store"}})}catch(error){return Response.json({error:action.type==="ACCEPT_TRANSFER"&&!hasPermission(access.profile,"OPERATIONS_VIEW")?"Ownership acceptance could not be confirmed. Refresh the saved personal view before trying again.":error instanceof Error?error.message:"Requirement lifecycle action failed."},{status:400})}}

export const PATCH=withHumanAttribution(patchHandler);
