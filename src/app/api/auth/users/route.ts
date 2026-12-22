import {ownerSettings,mailReady} from '@/server/owner-email';
import {availableUserCodes} from '@/domain/user-code-policy';
import {createPersonAccess,releaseUserCode,assignReturningUserCode,UserCodeLifecycleError} from '@/server/user-code-lifecycle';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {stageOwnerInvitation,finishOwnerInvitation,createUser,nextUserCode,getSharedDocument,listAllUsers,resetUserPin,sessionUser,updateUserProfile} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved,resolvedAccessProfileForUser} from "@/server/access-control";
import {setUserAccessAssignment,listUserAccessAssignments,getUserAccessAssignment} from "@/server/access-assignments";
import {userGrantDenial,effectiveGrantPermissions} from "@/server/user-grant-policy";
import {allPermissions,positions,type Permission,type PropertyScope,type Position} from "@/config/access/permissions";
import {appendAuditLedger} from "@/server/audit-ledger";
import {wouldRemoveLastAdministrator} from "@/server/admin-safety";
import {bindUserToPerson,canonicalPersonForUser,canonicalPersonInPopulation,listCanonicalPeople} from "@/server/person-model";
import {identityAuditFields} from "@/server/identity-audit";
import type {ToolsState} from "@/domain/tools";
export const runtime="nodejs";
async function current(){const store=await cookies();return sessionUser(store.get("houseos_session")?.value)}
async function requirePermission(actor:NonNullable<Awaited<ReturnType<typeof current>>>,permission:Permission){return await userHasPermissionResolved(actor,permission)?null:permissionDenied(permission)}
const validPermissions=(value:unknown):value is "ROLE_DEFAULT"|"ALL"|Permission[]=>value==="ROLE_DEFAULT"||value==="ALL"||(Array.isArray(value)&&value.every(p=>allPermissions.includes(p as Permission)));
const validProperties=(value:unknown):value is PropertyScope=>value==="ALL"||(Array.isArray(value)&&value.every(p=>typeof p==="string"&&Boolean(p.trim())));
const nextIdentityCode=async()=>{try{return await nextUserCode();}catch(error){if(error instanceof Error&&error.message.includes("No eligible House OS access codes remain"))return "";throw error;}};
export async function GET(){const actor=await current();if(!actor)return Response.json({error:"Unauthorized"},{status:401});const denied=await requirePermission(actor,"USER_VIEW");if(denied)return denied;const users=await listAllUsers(),people=await listCanonicalPeople(users);const profiles=await Promise.all(users.map(async user=>({user,profile:await resolvedAccessProfileForUser(user),person:canonicalPersonInPopulation(user.id,people)})));const config=ownerSettings();const invite=config&&mailReady()&&actor.role==="Owner"&&!users.some(user=>user.id===config.id)&&await userHasPermissionResolved(actor,"USER_CREATE")&&await userHasPermissionResolved(actor,"USER_PROPERTY_CHANGE")&&!userGrantDenial(await resolvedAccessProfileForUser(actor),{role:"Owner",permissions:"ROLE_DEFAULT",properties:"ALL"});return Response.json({...(invite?{inviteOwnerEmail:config!.email}:{}),users:profiles,assignments:await listUserAccessAssignments(),nextUserCode:await nextIdentityCode()},{headers:{"cache-control":"no-store"}});}
async function postHandler(request:Request){
 const actor=await current();if(!actor)return Response.json({error:"Unauthorized"},{status:401});const denied=await requirePermission(actor,"USER_CREATE");if(denied)return denied;
 const body=await request.json() as {inviteOwner?:boolean;expectedRecipient?:string;personId?:string;displayName?:string;role?:Position;pin?:string;userCode?:string;permissions?:"ROLE_DEFAULT"|"ALL"|Permission[];properties?:PropertyScope};if(!positions.includes(body.role as Position))return Response.json({error:"Invalid position."},{status:400});if(body.permissions!==undefined&&!validPermissions(body.permissions))return Response.json({error:"Invalid permission selection."},{status:400});if(body.properties!==undefined&&!validProperties(body.properties))return Response.json({error:"Invalid property scope."},{status:400});
 if(body.role==='Volunteer')return Response.json({error:'Create a volunteer profile without a login.'},{status:400});
 const invite=body.inviteOwner===true;
 if(invite&&(request.headers.get('origin')!==new URL(request.url).origin||request.headers.get('content-type')?.split(';')[0]!=='application/json'||body.expectedRecipient!==ownerSettings()?.email||actor.role!=='Owner'||!ownerSettings()||!mailReady()||body.displayName!=='Owner 1'||body.role!=='Owner'||Object.keys(body).some(key=>!['inviteOwner','expectedRecipient','displayName','role'].includes(key))))
  return Response.json({error:'Owner invitation unavailable.'},{status:403});
 if(body.permissions==="ALL"){const no=await requirePermission(actor,"USER_FULL_ACCESS_GRANT");if(no)return no;}else if(Array.isArray(body.permissions)){const no=await requirePermission(actor,"USER_PERMISSION_CHANGE");if(no)return no;}
 const grant={role:body.role!,permissions:body.permissions??"ROLE_DEFAULT" as const,properties:body.properties??(body.role==="Owner"?"ALL" as const:[])};
 if(body.properties!==undefined||grant.properties==="ALL"){const no=await requirePermission(actor,"USER_PROPERTY_CHANGE");if(no)return no;}
 const actorProfile=await resolvedAccessProfileForUser(actor);
 // createUser is followed by assignment storage: authorize its initial role-default authority too.
 const initialGrant={role:body.role!,permissions:"ROLE_DEFAULT" as const,properties:body.role==="Owner"?"ALL" as const:[process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192"]};
 const grantError=userGrantDenial(actorProfile,initialGrant)||userGrantDenial(actorProfile,grant);if(grantError)return Response.json({error:grantError},{status:403});
 const displayName=String(body.displayName||"").trim(),people=(await listCanonicalPeople()).filter(person=>person.operational),selectedPerson=body.personId?people.find(person=>person.id===body.personId):undefined,requestedCode=body.userCode?.trim();
 if(body.personId&&!selectedPerson)return Response.json({error:"Selected Person not found."},{status:404});
 if(!selectedPerson&&people.some(person=>person.displayName.trim().toLowerCase()===displayName.toLowerCase()))return Response.json({error:"A directory name matches. Select the existing Person explicitly; a name cannot establish a login binding."},{status:409});
 if(selectedPerson){
  const denied=await requirePermission(actor,"USER_EDIT");if(denied)return denied;
  if(!selectedPerson.active)return Response.json({error:"Reactivate the Person explicitly before enabling access."},{status:409});
  const tools=await getSharedDocument("tools"),state=tools?.state as Partial<ToolsState>|undefined;
  if(state?.people?.find(person=>person.id===selectedPerson.id)?.authUserId)return Response.json({error:"This Person already has an explicit login binding. Reconcile that login instead of creating another."},{status:409});

 }
 if(selectedPerson){try{const result=await createPersonAccess(actor,{personId:selectedPerson.id,displayName,role:body.role!,pin:body.pin||'',userCode:requestedCode,permissions:grant.permissions,properties:grant.properties});return Response.json({...result,profile:await resolvedAccessProfileForUser(result.user)});}catch(error){return Response.json({error:error instanceof Error?error.message:'Access setup failed.',code:error instanceof UserCodeLifecycleError?error.code:undefined},{status:error instanceof UserCodeLifecycleError?error.status:409});}}
 const raw=(await getSharedDocument('tools'))?.state as Partial<ToolsState>|undefined;
 const eligible=availableUserCodes({users:await listAllUsers(),people:raw?.people||[],retiredUserCodes:raw?.retiredUserCodes,recyclableUserCodes:raw?.recyclableUserCodes,pendingUserCodeReleases:raw?.pendingUserCodeReleases});
 if(requestedCode&&(!eligible.includes(requestedCode)||(raw?.recyclableUserCodes||[]).includes(requestedCode)))return Response.json({error:'This code requires an eligible current assignment through an explicit Person.'},{status:409});
 if(!requestedCode&&!eligible.some(code=>!(raw?.recyclableUserCodes||[]).includes(code)))return Response.json({error:'Enable access through an explicit Person to assign a released code.'},{status:409});
 const identity=await identityAuditFields(actor);let created:Awaited<ReturnType<typeof createUser>>|undefined;
 try{
  const code=requestedCode||eligible.find(code=>!(raw?.recyclableUserCodes||[]).includes(code))||'';
  const user=invite?await stageOwnerInvitation(code):await createUser(displayName,body.role||'Reception',body.pin||'',code);created=user;
  await setUserAccessAssignment(user.id,{permissions:body.permissions??"ROLE_DEFAULT",properties:body.properties??(body.role==="Owner"?"ALL":[])},actor.displayName,identity);
  const person=null;
  let auditWarning:string|undefined;try{await appendAuditLedger({actor:actor.displayName,...identity,targetUserId:user.id,action:"CREATE_USER",scope:"users",target:user.id,changedKeys:["userCode","displayName","role","permissions","properties",...(person?["person"]:[])],source:"HOUSE_OS",beforeRevision:null,afterRevision:null,note:`Created ${user.userCode} · ${user.displayName} as ${user.role}. UNBOUND.`});}catch{auditWarning="Login was created, but its audit record could not be saved.";}
  if(invite){
   if(auditWarning)return Response.json({error:'Setup paused before mailing. Check the inactive account and audit log.'},{status:503});
   try{await finishOwnerInvitation();}catch{return Response.json({error:'Owner 1 is inactive. Delivery could not be confirmed. Check email settings and request a new link from sign-in.'},{status:503});}
  }
  return Response.json({user,profile:await resolvedAccessProfileForUser(user),person,auditWarning});
 }catch(error){
  if(created){try{await updateUserProfile(created.id,{active:false});}catch{return Response.json({error:"Login was created, but setup and suspension could not be confirmed. Stop and reconcile this login.",userId:created.id},{status:409});}return Response.json({error:`Login was created and suspended because setup was incomplete: ${error instanceof Error?error.message:"binding failed"}`,userId:created.id},{status:409});}
  return Response.json({error:error instanceof Error?error.message:"Could not create user."},{status:400});
 }
}
async function patchHandler(request:Request){
 const actor=await current();if(!actor)return Response.json({error:"Unauthorized"},{status:401});const body=await request.json() as {action?:string;expectedCode?:string;userCode?:string;userId?:string;displayName?:string;role?:Position;pin?:string;active?:boolean;permissions?:"ROLE_DEFAULT"|"ALL"|Permission[];properties?:PropertyScope};if(!body.userId?.trim())return Response.json({error:"userId is required."},{status:400});const users=await listAllUsers();const target=users.find(user=>user.id===body.userId);if(!target)return Response.json({error:"User not found."},{status:404});
 if(body.role==='Volunteer'||(((await getSharedDocument("tools"))?.state as Partial<ToolsState>)?.people||[]).some(p=>p.authUserId===target.id&&p.staffType==='VOLUNTEER'))return Response.json({error:'Volunteers have profiles only.'},{status:409});
 if(body.action!==undefined){if(Object.keys(body).some(key=>!['action','userId','expectedCode','userCode'].includes(key)))return Response.json({error:'Code lifecycle actions cannot include PIN, role, active-state or access changes.'},{status:400});try{if(body.action==='RELEASE_CODE')return Response.json(await releaseUserCode(actor,target.id,body.expectedCode||''));if(body.action==='ASSIGN_CODE')return Response.json(await assignReturningUserCode(actor,target.id,body.userCode));return Response.json({error:'Unknown access-code action.'},{status:400});}catch(error){return Response.json({error:error instanceof Error?error.message:'Code lifecycle failed.',code:error instanceof UserCodeLifecycleError?error.code:undefined},{status:error instanceof UserCodeLifecycleError?error.status:409});}}
 if(body.active!==undefined&&typeof body.active!=="boolean")return Response.json({error:"active must be a boolean."},{status:400});if(body.pin!==undefined&&!/^\d{4}$/.test(body.pin))return Response.json({error:"PIN must contain exactly four digits."},{status:400});
 if(body.displayName!==undefined){const no=await requirePermission(actor,"USER_EDIT");if(no)return no;}if(body.role!==undefined){const no=await requirePermission(actor,"USER_ROLE_CHANGE");if(no)return no;if(!positions.includes(body.role))return Response.json({error:"Invalid position."},{status:400});}if(body.pin!==undefined){const no=await requirePermission(actor,"USER_PIN_RESET");if(no)return no;}if(body.active!==undefined&&(body.active===false||body.active!==target.active)){const no=await requirePermission(actor,body.active?"USER_REACTIVATE":"USER_SUSPEND");if(no)return no;if(!body.active&&actor.id===target.id)return Response.json({error:"You cannot suspend your own active session."},{status:400});}
 if(body.permissions!==undefined){if(!validPermissions(body.permissions))return Response.json({error:"Invalid permission selection."},{status:400});const no=await requirePermission(actor,body.permissions==="ALL"?"USER_FULL_ACCESS_GRANT":"USER_PERMISSION_CHANGE");if(no)return no;}if(body.properties!==undefined){if(!validProperties(body.properties))return Response.json({error:"Invalid property scope."},{status:400});const no=await requirePermission(actor,"USER_PROPERTY_CHANGE");if(no)return no;}
 const assignment=await getUserAccessAssignment(target.id);
 const previousGrant={role:target.role as Position,permissions:assignment?.permissions??"ROLE_DEFAULT" as const,properties:assignment?.properties??(target.role==="Owner"?"ALL" as const:[process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192"])};
 const nextGrant={role:body.role??previousGrant.role,permissions:body.permissions??previousGrant.permissions,properties:body.properties??previousGrant.properties};
 const actorProfile=await resolvedAccessProfileForUser(actor);
 // A role write precedes an assignment write; never permit a temporarily broader role-default grant.
 const interimGrant={...previousGrant,role:nextGrant.role};
 const grantError=userGrantDenial(actorProfile,nextGrant,previousGrant)||userGrantDenial(actorProfile,interimGrant);if(grantError)return Response.json({error:grantError},{status:403});
 const safetyUsers=await Promise.all(users.map(async user=>({id:user.id,active:user.active,profile:await resolvedAccessProfileForUser(user)})));
 const nextPermissions=effectiveGrantPermissions(nextGrant);const nextProperties=nextGrant.properties;const nextActive=body.active??target.active;
 if(wouldRemoveLastAdministrator({users:safetyUsers,targetId:target.id,nextActive,nextPermissions,nextProperties}))return Response.json({error:"Cannot remove access. House OS requires at least one active Full Access administrator with access to all properties."},{status:409});
 if(body.active===true&&!target.userCode)return Response.json({error:'Assign a current access code through the returning-person action before reactivation.'},{status:409});
 if(body.userCode!==undefined)return Response.json({error:'Current codes can only change through the explicit code lifecycle action.'},{status:409});
 if(body.active===true){const tools=await getSharedDocument("tools"),state=tools?.state as Partial<ToolsState>|undefined;if(state?.people?.some(person=>person.authUserId===target.id&&(!person.active||Boolean(person.userCode&&person.userCode!==target.userCode))))return Response.json({error:"Reactivate the explicitly bound Person before reactivating login access."},{status:409});}
 const identity=await identityAuditFields(actor);
 try{let updated=target;if(body.displayName!==undefined||body.role!==undefined||body.active!==undefined)updated=await updateUserProfile(target.id,{displayName:body.displayName,role:body.role,active:body.active});if(body.pin!==undefined)await resetUserPin(target.id,body.pin);if(body.permissions!==undefined||body.properties!==undefined){const currentProfile=await resolvedAccessProfileForUser(updated);await setUserAccessAssignment(target.id,{permissions:body.permissions??(currentProfile?.mode==="ROLE"?"ROLE_DEFAULT":currentProfile?.permissions||"ROLE_DEFAULT"),properties:body.properties??currentProfile?.properties??[]},actor.displayName,identity);}const person=await canonicalPersonForUser(updated.id);let auditWarning:string|undefined;try{await appendAuditLedger({actor:actor.displayName,...identity,targetUserId:target.id,...(person?{targetPersonId:person.id}:{}),action:"UPDATE_USER",scope:"users",target:target.id,changedKeys:Object.keys(body).filter(key=>key!=="userId"&&key!=="pin").concat(body.pin!==undefined?["sessionsRevoked"]:[]),source:"HOUSE_OS",beforeRevision:null,afterRevision:null,note:`Updated ${updated.userCode} · ${updated.displayName}.${body.pin!==undefined?" PIN reset; previous sessions revoked.":""}`});}catch{auditWarning="Access change was saved, but its audit record could not be saved.";}return Response.json({user:updated,profile:await resolvedAccessProfileForUser(updated),person,auditWarning});}catch(error){return Response.json({error:error instanceof Error?error.message:"Could not update user."},{status:409});}
}

export const POST=withHumanAttribution(postHandler);
export const PATCH=withHumanAttribution(patchHandler);
