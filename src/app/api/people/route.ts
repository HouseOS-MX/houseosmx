import {releaseRetiredEventOwners} from '@/domain/current-event-owner';
import {clearSuspendedVolunteerLogin} from '@/server/house-store';
import {volunteerEditor} from '@/domain/volunteers';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {createHash,randomUUID} from "node:crypto";
import {cookies} from "next/headers";
import {sessionUser,getSharedDocument,listAllUsers,saveSharedDocument} from "@/server/house-store";
import {bindUserToPerson,listCanonicalPeople} from "@/server/person-model";
import {identityAuditFields} from "@/server/identity-audit";
import {PersonLifecycleError,suspendAttachedPersonAccess} from "@/server/person-access-lifecycle";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {appendOperationalEvent,appendOperationalEventOnce} from "@/server/binding-store";
import {photoVersion,STAFF_PHOTO_UPLOAD_ONLY} from "@/domain/staff-identity";
import {cleanStaffPhotoJob} from "@/server/staff-photo-service";
import {STAFF_PROPERTY_ID} from "@/server/staff-identity-access";
import {personRemovalMode} from "@/domain/person-removal";
import type {RosterPerson,ToolFunction,ToolsState} from "@/domain/tools";
export const runtime="nodejs";export const dynamic="force-dynamic";
const FUNCTIONS:ToolFunction[]=["Front Desk","Cleaning","Bar","Maintenance","Management","Activities","Night"];
async function actor(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
const stateOf=(value:unknown)=>value&&typeof value==="object"&&!Array.isArray(value)?value as Partial<ToolsState>:{};
export async function GET(){const user=await actor();if(!user)return Response.json({error:"Unauthorized"},{status:401});if(!await userHasPermissionResolved(user,"USER_VIEW"))return permissionDenied("USER_VIEW");return Response.json({ok:true,people:await listCanonicalPeople()},{headers:{"cache-control":"no-store"}})}
async function postHandler(request:Request){
 const user=await actor();if(!user)return Response.json({error:"Unauthorized"},{status:401});if(!await userHasPermissionResolved(user,"USER_EDIT"))return permissionDenied("USER_EDIT");
 const identity=await identityAuditFields(user);
 const body=await request.json() as {action?:"CREATE";requestId?:string;userId?:string;personId?:string;person?:Partial<Omit<RosterPerson,"id"|"userCode">>};
 if(body.action==="CREATE"){
  if(body.person?.staffType==="VOLUNTEER")return Response.json({error:"Create a profile in Volunteers."},{status:409});
  if(body.person&&('photo' in body.person||'photoAudit' in body.person))return Response.json({error:'Use the authorized photo action after creating the Person.'},{status:400});
  const input=body.person||{},name=String(input.name||"").trim(),primary=String(input.primaryFunction||"Front Desk") as ToolFunction;if(name.length<2)return Response.json({error:"Person name is required."},{status:400});if(!FUNCTIONS.includes(primary))return Response.json({error:"Invalid primary function."},{status:400});if(input.staffType!==undefined&&!["STAFF","VOLUNTEER"].includes(input.staffType))return Response.json({error:"Invalid staff type."},{status:400});const selected=Array.isArray(input.functions)?input.functions.filter((value):value is ToolFunction=>FUNCTIONS.includes(value as ToolFunction)):[];const functions=selected.includes(primary)?selected:[primary,...selected];
  if(body.requestId!==undefined&&(typeof body.requestId!=="string"||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.requestId)))return Response.json({error:"Invalid person request ID."},{status:400});
  const digest=createHash("sha256").update(JSON.stringify([user.id,body.requestId||randomUUID()])).digest("hex");
  const personId="PERSON-"+digest.slice(0,32);
  const eventId=[digest.slice(0,8),digest.slice(8,12),digest.slice(12,16),digest.slice(16,20),digest.slice(20,32)].join("-");
  for(let attempt=0;attempt<4;attempt++){
   const doc=await getSharedDocument("tools"),state=stateOf(doc?.state),people=state.people||[],retired=state.retiredUserCodes||[];const person:RosterPerson={id:personId,name,primaryFunction:primary,staffType:input.staffType,functions,phone:String(input.phone||""),email:String(input.email||""),availability:String(input.availability||""),notes:String(input.notes||""),active:true,capabilities:Array.isArray(input.capabilities)?input.capabilities.filter(value=>typeof value==="string"):[]};const previous=people.find(row=>row.id===personId);
   if(previous){
    if(Object.entries(person).some(([k,v])=>JSON.stringify(previous[k as keyof RosterPerson])!==JSON.stringify(v)))return Response.json({error:"This Person already exists with different details. Review the saved Person."},{status:409});
   }else{
    const next={...state,people:[...people,person],retiredUserCodes:retired};
    const saved=await saveSharedDocument("tools",next,doc?.revision||0,user.displayName);if(!saved.ok)continue;
   }
   try{await appendOperationalEventOnce({id:eventId,propertyId:"8335835769864192",eventType:"PERSON_CREATED",source:"HOUSE_OS",entityType:"PERSON",entityId:person.id,personId:person.id,actor:user.displayName,payload:{...identity,name:person.name,userCode:person.userCode}});}catch{return Response.json({ok:false,personSaved:true,personId:person.id,error:"Person was created, but its audit event could not be recorded. Refresh before retrying."},{status:409});}return Response.json({ok:true,person},{headers:{"cache-control":"no-store"}});
  }
  return Response.json({error:"People state changed on another device. Try again."},{status:409});
 }
 if(!body.userId||!body.personId)return Response.json({error:"userId and personId are required."},{status:400});try{const person=await bindUserToPerson(body.userId,body.personId,user.displayName);try{await appendOperationalEvent({propertyId:"8335835769864192",eventType:"PERSON_AUTH_BOUND",source:"HOUSE_OS",entityType:"PERSON",entityId:body.personId,personId:body.personId,actor:user.displayName,payload:{...identity,authUserId:body.userId,name:person?.displayName,userCode:person?.userCode}});}catch{return Response.json({ok:false,bindingSaved:true,personId:body.personId,error:"Explicit binding was saved, but its audit event could not be recorded. Refresh before retrying."},{status:409});}return Response.json({ok:true,person});}catch(error){return Response.json({error:error instanceof Error?error.message:"Could not bind person."},{status:409})}
}
async function deleteHandler(request:Request){
 const user=await actor();if(!user)return Response.json({error:"Unauthorized"},{status:401});if(!await userHasPermissionResolved(user,"USER_EDIT"))return permissionDenied("USER_EDIT");
 const body=await request.json().catch(()=>null) as {personId?:string}|null,personId=body?.personId;if(!personId)return Response.json({error:"personId is required."},{status:400});
 const identity=await identityAuditFields(user);let accessStopped=false;
 try{
 for(let attempt=0;attempt<4;attempt++){
  const doc=await getSharedDocument("tools"),state=stateOf(doc?.state),people=state.people||[],person=people.find(row=>row.id===personId);if(!person)return Response.json({error:"Person not found."},{status:404});
  const complete={scheduleStatus:state.scheduleStatus||"DRAFT",scheduleAssignments:state.scheduleAssignments||[],schedulePublications:state.schedulePublications||{},people,retiredUserCodes:state.retiredUserCodes||[],calendarEvents:state.calendarEvents||[],eventPlans:state.eventPlans||[],marketingItems:state.marketingItems||[],checklists:state.checklists||[],standards:state.standards||[],trainingPrograms:state.trainingPrograms||[],trainingProgress:state.trainingProgress||[],messageTemplates:state.messageTemplates||[],maintenanceTickets:state.maintenanceTickets||[],exportHistory:state.exportHistory||[]} satisfies ToolsState;
  if(person.staffType==='VOLUNTEER'&&!volunteerEditor(people,user))return Response.json({error:'Volunteer management access required.'},{status:403});
  const mode=person.staffType==='VOLUNTEER'?'DEACTIVATE':personRemovalMode(complete,personId);
  if(STAFF_PHOTO_UPLOAD_ONLY&&mode==='DELETE'&&person.photo)return Response.json({error:'This Person has a saved photo. Directory deletion is disabled during the upload-only photo pilot; no Person data or login access was changed.'},{status:409});
  await suspendAttachedPersonAccess(user,person,people,await listAllUsers());accessStopped=Boolean(person.authUserId);
  const retired=complete.retiredUserCodes||[],next={...state,retiredUserCodes:mode==="DELETE"&&person.userCode?[...new Set([...retired,person.userCode])]:retired,people:mode==="DELETE"?people.filter(row=>row.id!==personId):people.map(row=>row.id===personId?{...row,active:false}:row)};
  if(state.calendarEvents)next.calendarEvents=releaseRetiredEventOwners(state.calendarEvents,people,person);
  const releasedEvents=next.calendarEvents?.filter((e,i)=>e!==state.calendarEvents?.[i]).map(e=>e.id);
  const previousPhoto=mode==="DELETE"?photoVersion(person.photo):null;
  if(previousPhoto&&!next.staffPhotoJobs?.some(job=>job.id===previousPhoto))next.staffPhotoJobs=[...(next.staffPhotoJobs||[]),{id:previousPhoto,propertyId:STAFF_PROPERTY_ID,personId,phase:"CLEANUP",createdAt:new Date().toISOString(),actorUserId:user.id}];
  const saved=await saveSharedDocument("tools",next,doc?.revision||0,user.displayName);if(!saved.ok)continue;
  const photoCleanupPending=previousPhoto?!await cleanStaffPhotoJob(previousPhoto,user.displayName):false;
  try{await appendOperationalEvent({propertyId:"8335835769864192",eventType:mode==="DELETE"?"PERSON_DIRECTORY_DELETED":"PERSON_DEACTIVATED",source:"HOUSE_OS",entityType:"PERSON",entityId:personId,personId,actor:user.displayName,payload:{...identity,name:person.name,userCode:person.userCode||null,authUserId:person.authUserId||null,sessionsRevoked:accessStopped,mode,releasedEvents}});}catch{return Response.json({ok:false,lifecycleApplied:true,error:"Person lifecycle was saved and attached access suspended, but its audit event could not be recorded. Reconcile before repeating."},{status:409});}
  if(photoCleanupPending)return Response.json({ok:false,lifecycleApplied:true,error:"Person removal was saved, but private photo cleanup is pending. Refresh before retrying."},{status:409});
  return Response.json({ok:true,mode,personId,name:person.name,userCode:person.userCode||null},{headers:{"cache-control":"no-store"}});
 }
 return Response.json({error:accessStopped?"Attached login is suspended and sessions revoked, but the Person save conflicted. The Person was not removed. Refresh and retry explicitly.":"People state changed on another device. Try again."},{status:409});
 }catch(error){return Response.json({error:error instanceof Error?error.message:"Person lifecycle failed.",personId},{status:error instanceof PersonLifecycleError?error.status:409});}
}

/** Reactivates the operational Person only. Login reactivation is a separate,
 * explicitly authorized action that revokes surviving sessions first. */
async function patchHandler(request:Request){
 const user=await actor();if(!user)return Response.json({error:"Unauthorized"},{status:401});if(!await userHasPermissionResolved(user,"USER_EDIT"))return permissionDenied("USER_EDIT");
 const body=await request.json().catch(()=>null) as {personId?:string;action?:string}|null;if(!body?.personId||body.action!=="REACTIVATE")return Response.json({error:"personId and REACTIVATE action are required."},{status:400});
 const identity=await identityAuditFields(user);
 for(let attempt=0;attempt<4;attempt++){
  const doc=await getSharedDocument("tools"),state=stateOf(doc?.state),people=state.people||[],person=people.find(row=>row.id===body.personId);if(!person)return Response.json({error:"Person not found."},{status:404});
  if(person.staffType==='VOLUNTEER'&&!volunteerEditor(people,user))return Response.json({error:'Volunteer management access required.'},{status:403});
  if(person.staffType==='VOLUNTEER'&&!person.active&&person.authUserId){
   const users=await listAllUsers(),target=users.find(u=>u.id===person.authUserId);
   if(!target||target.role!=='Volunteer'||target.userCode&&target.userCode!==person.userCode)return Response.json({error:'Check the linked account before reactivation.'},{status:409});
   if(target.active||target.userCode){
    await suspendAttachedPersonAccess(user,person,people,users);
    if(target.userCode)await clearSuspendedVolunteerLogin(target.id,target.userCode);
   }
  }
  const saved=await saveSharedDocument("tools",{...state,people:people.map(row=>row.id===person.id?{...row,active:true}:row)},doc?.revision||0,user.displayName);if(!saved.ok)continue;
  try{await appendOperationalEvent({propertyId:"8335835769864192",eventType:"PERSON_REACTIVATED",source:"HOUSE_OS",entityType:"PERSON",entityId:person.id,personId:person.id,actor:user.displayName,payload:{...identity,name:person.name,userCode:person.userCode,authUserId:person.authUserId||null,loginReactivated:false}});}catch{return Response.json({ok:false,lifecycleApplied:true,error:"Person was reactivated, but its audit event could not be saved. Login access was not changed."},{status:409});}
  return Response.json({ok:true,personId:person.id,loginReactivated:false},{headers:{"cache-control":"no-store"}});
 }
 return Response.json({error:"People state changed on another device. Try again."},{status:409});
}

export const POST=withHumanAttribution(postHandler);
export const DELETE=withHumanAttribution(deleteHandler);
export const PATCH=withHumanAttribution(patchHandler);
