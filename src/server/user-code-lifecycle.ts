import {createHash} from 'node:crypto';
import {availableUserCodes,validAccessCode} from '@/domain/user-code-policy';
import type {RosterPerson,ToolsState} from '@/domain/tools';
import type {Permission,Position,PropertyScope} from '@/config/access/permissions';
import {changeInactiveUserCode,createUser,getSharedDocumentRaw,listAllUsers,revokeUserSessions,saveSharedDocument,updateUserProfile,type StoredUser} from './house-store';
import {resolvedAccessProfileForUser,userHasPermissionResolved} from './access-control';
import {getUserAccessAssignment,setUserAccessAssignment} from './access-assignments';
import {userGrantDenial} from './user-grant-policy';
import {wouldRemoveLastAdministrator} from './admin-safety';
import {identityAuditFields} from './identity-audit';
import {appendAuditLedger} from './audit-ledger';
import {appendOperationalEvent,listOperationalEvents,type OperationalEvent} from './binding-store';

export class UserCodeLifecycleError extends Error{constructor(message:string,readonly status=409,readonly code='ACCESS_CODE_CONFLICT'){super(message);}}
const stateOf=(value:unknown)=>(value&&typeof value==='object'&&!Array.isArray(value)?value:{}) as Partial<ToolsState>;
async function authority(actor:StoredUser,target:StoredUser,permissions:Permission[]){
 if(!actor.active||!validAccessCode(actor.userCode))throw new UserCodeLifecycleError('Active authenticated access is required.',403);
 for(const permission of permissions)if(!await userHasPermissionResolved(actor,permission))throw new UserCodeLifecycleError(`Permission required: ${permission}.`,403);
 if(actor.id===target.id)throw new UserCodeLifecycleError('You cannot release or reassign your own authenticated access.',403);
 const assignment=await getUserAccessAssignment(target.id),grant={role:target.role as Position,permissions:assignment?.permissions??'ROLE_DEFAULT' as const,properties:assignment?.properties??(target.role==='Owner'?'ALL' as const:[process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192'])};
 const denied=userGrantDenial(await resolvedAccessProfileForUser(actor),grant,grant);if(denied)throw new UserCodeLifecycleError(denied,403);
 return grant;
}
function attachedPerson(state:Partial<ToolsState>,userId:string){const matches=(state.people||[]).filter(person=>person.authUserId===userId);if(matches.length!==1)throw new UserCodeLifecycleError('One explicit Person binding is required before code lifecycle changes. Reconcile the binding first.');return matches[0];}
async function evidence(actor:StoredUser,user:StoredUser,person:RosterPerson,eventType:'USER_CODE_RELEASED'|'USER_CODE_ASSIGNED',details:Record<string,unknown>,eventIdentity?:{id:string;occurredAt:string}){
 const identity=await identityAuditFields(actor),payload={...identity,...details,authUserId:user.id,personId:person.id};
 await appendAuditLedger({actor:actor.displayName,...identity,targetUserId:user.id,targetPersonId:person.id,action:eventType,scope:'users',target:user.id,changedKeys:['userCode'],source:'HOUSE_OS',beforeRevision:null,afterRevision:null,note:`${person.name}: access code ${details.code} ${eventType==='USER_CODE_RELEASED'?'released for reuse':'assigned'}. Permanent identity retained.`,details:payload});
 let occurredAt=eventIdentity?.occurredAt;
 if(eventType==='USER_CODE_ASSIGNED'){const prior=await listOperationalEvents({entityType:'AUTH_USER',entityId:user.id,limit:1000});const latest=Math.max(0,...prior.map(event=>Date.parse(event.occurredAt)));if(!Number.isFinite(latest))throw new Error('Assignment history has an invalid timestamp.');occurredAt=new Date(Math.max(Date.now(),latest+1)).toISOString();}
 await appendOperationalEvent({...eventIdentity,occurredAt,propertyId:process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192',eventType,source:'HOUSE_OS',entityType:'AUTH_USER',entityId:user.id,personId:person.id,actor:actor.displayName,payload});
}
async function releaseCycle(userId:string,code:string,personId:string){
 const events=await listOperationalEvents({entityType:'AUTH_USER',entityId:userId,limit:1000});
 const relevant=events.filter(event=>event.payload.code===code).sort((a,b)=>b.occurredAt.localeCompare(a.occurredAt)||b.id.localeCompare(a.id));
 const assignment=relevant.find(event=>event.eventType==='USER_CODE_ASSIGNED');
 const release=relevant.find(event=>event.eventType==='USER_CODE_RELEASED'&&event.payload.personId===personId&&(!assignment||event.occurredAt>assignment.occurredAt)&&
  (event.payload.releaseAssignmentEventId===undefined||event.payload.releaseAssignmentEventId===(assignment?.id||null)));
 return{assignment,release};
}
function releaseEventIdentity(userId:string,code:string,assignment?:OperationalEvent){
 const hash=createHash('sha256').update(JSON.stringify(['USER_CODE_RELEASED',userId,code,assignment?.id||null])).digest('hex');
 const id=hash.slice(0,8)+'-'+hash.slice(8,12)+'-5'+hash.slice(13,16)+'-a'+hash.slice(17,20)+'-'+hash.slice(20,32);
 const assignedAt=assignment?Date.parse(assignment.occurredAt):0;if(!Number.isFinite(assignedAt))throw new Error('Assignment evidence has an invalid timestamp.');
 return{id,occurredAt:new Date(Math.max(Date.now(),assignedAt+1)).toISOString()};
}
function checkedReleaseState(state:Partial<ToolsState>,users:StoredUser[],userId:string,code:string){
 availableUserCodes({users,people:state.people||[],retiredUserCodes:state.retiredUserCodes,recyclableUserCodes:state.recyclableUserCodes,pendingUserCodeReleases:state.pendingUserCodeReleases});
 const person=attachedPerson(state,userId),user=users.find(row=>row.id===userId);
 if(!user||user.active||person.active||person.userCode!==code||user.userCode&&user.userCode!==code)throw new Error('Inactive release state changed. Reconcile the Person/Auth binding.');
 if((state.retiredUserCodes||[]).includes(code))throw new Error('Code is permanently retired.');
 return{user,person};
}
export async function releaseUserCode(actor:StoredUser,userId:string,expectedCode:string){
 if(!validAccessCode(expectedCode))throw new UserCodeLifecycleError('Expected access code must be 01–99.',400);
 const users=await listAllUsers(),target=users.find(user=>user.id===userId);if(!target)throw new UserCodeLifecycleError('Authentication user not found.',404);
 const grant=await authority(actor,target,['USER_EDIT','USER_SUSPEND']);
 const initial=stateOf((await getSharedDocumentRaw('tools'))?.state),person=attachedPerson(initial,userId);
 availableUserCodes({users,people:initial.people||[],retiredUserCodes:initial.retiredUserCodes,recyclableUserCodes:initial.recyclableUserCodes,pendingUserCodeReleases:initial.pendingUserCodeReleases});
 if(person.staffType==='VOLUNTEER')throw new UserCodeLifecycleError('Volunteers have profiles only.');
 if(target.active||person.active)throw new UserCodeLifecycleError('Deactivate the Person and suspend the attached login before releasing its code.');
 if(target.userCode&&target.userCode!==expectedCode||person.userCode!==expectedCode)throw new UserCodeLifecycleError('Expected current/last code changed. Reconcile the Person/Auth binding before release.');
 if((initial.retiredUserCodes||[]).includes(expectedCode))throw new UserCodeLifecycleError('This code is permanently retired and cannot be released for reuse.');
 const safety=await Promise.all(users.map(async user=>({id:user.id,active:user.active,profile:await resolvedAccessProfileForUser(user)})));
 if(wouldRemoveLastAdministrator({users:safety,targetId:userId,nextActive:false,nextPermissions:grant.permissions==='ALL'?'ALL':[],nextProperties:grant.properties}))throw new UserCodeLifecycleError('The last Full Access administrator must remain available.');
 await revokeUserSessions(userId); // both stores verify zero sessions before quarantine
 const cycle=await releaseCycle(userId,expectedCode,person.id);
 if(!target.userCode&&!initial.pendingUserCodeReleases?.includes(expectedCode)&&initial.recyclableUserCodes?.includes(expectedCode)&&cycle.release)return{ok:true as const,user:target,personId:person.id,code:expectedCode,released:true};
 let quarantined=false;
 try{
  // Persist quarantine before clearing Auth, even if an older certification exists.
  for(let attempt=0;attempt<4;attempt++){
   const doc=await getSharedDocumentRaw('tools'),state=stateOf(doc?.state);
   checkedReleaseState(state,await listAllUsers(),userId,expectedCode);
   if(state.pendingUserCodeReleases?.includes(expectedCode)){quarantined=true;break;}
   const saved=await saveSharedDocument('tools',{...state,pendingUserCodeReleases:[...(state.pendingUserCodeReleases||[]),expectedCode]},doc?.revision||0,actor.displayName);
   if(saved.ok){quarantined=true;break;}
  }
  if(!quarantined)throw new Error('Release quarantine conflicted.');
  const beforeClear=checkedReleaseState(stateOf((await getSharedDocumentRaw('tools'))?.state),await listAllUsers(),userId,expectedCode);
  if(beforeClear.user.userCode)await changeInactiveUserCode(userId,expectedCode,null);
  const released=checkedReleaseState(stateOf((await getSharedDocumentRaw('tools'))?.state),await listAllUsers(),userId,expectedCode);
  if(released.user.userCode)throw new Error('Auth code was not cleared.');
  const currentCycle=await releaseCycle(userId,expectedCode,person.id);
  if((currentCycle.assignment?.id||null)!==(cycle.assignment?.id||null))throw new Error('Current assignment cycle changed.');
  if(!currentCycle.release){
   const eventIdentity=releaseEventIdentity(userId,expectedCode,currentCycle.assignment);
   try{await evidence(actor,released.user,released.person,'USER_CODE_RELEASED',{code:expectedCode,releasedAt:eventIdentity.occurredAt,releaseAssignmentEventId:currentCycle.assignment?.id||null,priorActiveState:false,priorPersonActiveState:false,sessionsRevoked:true},eventIdentity);}
   catch(error){const confirmed=await releaseCycle(userId,expectedCode,person.id);if(confirmed.release?.id!==eventIdentity.id)throw error;}
  }
  // Evidence must succeed before one final Tools commit clears quarantine.
  for(let attempt=0;attempt<4;attempt++){
   const doc=await getSharedDocumentRaw('tools'),state=stateOf(doc?.state);
   const current=checkedReleaseState(state,await listAllUsers(),userId,expectedCode);
   if(current.user.userCode)throw new Error('Auth code is no longer NULL.');
   const confirmed=await releaseCycle(userId,expectedCode,person.id);
   if(!confirmed.release||(confirmed.assignment?.id||null)!==(cycle.assignment?.id||null))throw new Error('Current release evidence is incomplete.');
   if(!state.pendingUserCodeReleases?.includes(expectedCode)&&state.recyclableUserCodes?.includes(expectedCode))return{ok:true as const,user:current.user,personId:person.id,code:expectedCode,released:true};
   if(!state.pendingUserCodeReleases?.includes(expectedCode))throw new Error('Release quarantine is missing.');
   const saved=await saveSharedDocument('tools',{...state,recyclableUserCodes:[...new Set([...(state.recyclableUserCodes||[]),expectedCode])],pendingUserCodeReleases:state.pendingUserCodeReleases.filter(code=>code!==expectedCode)},doc?.revision||0,actor.displayName);
   if(saved.ok)return{ok:true as const,user:current.user,personId:person.id,code:expectedCode,released:true};
  }
  throw new Error('Release finalization conflicted.');
 }catch(error){throw new UserCodeLifecycleError('Release incomplete. '+(quarantined?'The login is suspended and the code is quarantined. Complete release before this code can be reused. ':'Quarantine was not confirmed; the current code has not been cleared by this attempt. ')+(error instanceof Error?error.message:''),409,'RECONCILIATION_REQUIRED');}
}
async function savePersonAssignment(actor:StoredUser,personId:string,user:StoredUser){
 for(let attempt=0;attempt<4;attempt++){
  const doc=await getSharedDocumentRaw('tools'),state=stateOf(doc?.state),person=(state.people||[]).find(row=>row.id===personId);
  if(person?.staffType==='VOLUNTEER')throw new UserCodeLifecycleError('Volunteers have profiles only.');
  if(!person?.active)throw new UserCodeLifecycleError('Reactivate the Person explicitly before enabling access.');
  if(person.authUserId&&person.authUserId!==user.id||(state.people||[]).some(row=>row.id!==personId&&row.authUserId===user.id))throw new UserCodeLifecycleError('This Person/Auth binding changed. No identity was transferred.');
  const retired=[...(state.retiredUserCodes||[])];
  // A legacy snapshot that has not been certified must never disappear into the never-issued pool.
  if(person.userCode&&person.userCode!==user.userCode&&!(state.recyclableUserCodes||[]).includes(person.userCode))retired.push(person.userCode);
  const saved=await saveSharedDocument('tools',{...state,retiredUserCodes:[...new Set(retired)],people:(state.people||[]).map(row=>row.id===personId?{...row,authUserId:user.id,userCode:user.userCode}:row)},doc?.revision||0,actor.displayName);
  if(saved.ok)return{...person,authUserId:user.id,userCode:user.userCode};
 }
 throw new UserCodeLifecycleError('Person binding changed concurrently. Access remains suspended; reconcile before retrying.');
}
export async function assignReturningUserCode(actor:StoredUser,userId:string,requestedCode?:string){
 const users=await listAllUsers(),target=users.find(user=>user.id===userId);if(!target)throw new UserCodeLifecycleError('Authentication user not found.',404);
 await authority(actor,target,['USER_EDIT','USER_REACTIVATE']);
 const state=stateOf((await getSharedDocumentRaw('tools'))?.state),person=attachedPerson(state,userId);
 if(person.staffType==='VOLUNTEER')throw new UserCodeLifecycleError('Volunteers have profiles only.');
 if(!person.active||target.active)throw new UserCodeLifecycleError('Person must be explicitly active and login suspended before restoring access.');
 if(target.userCode&&person.userCode&&target.userCode!==person.userCode)throw new UserCodeLifecycleError('Current Person/Auth codes conflict. Reconcile the binding before restoring access.');
 if((state.pendingUserCodeReleases||[]).some(code=>code===target.userCode||code===person.userCode))throw new UserCodeLifecycleError('Complete the pending release before restoring access.');
 if(!target.userCode&&person.userCode&&!(state.recyclableUserCodes||[]).includes(person.userCode))throw new UserCodeLifecycleError('Complete the prior release certification before assigning returning access.');
 const available=availableUserCodes({users,people:state.people||[],retiredUserCodes:state.retiredUserCodes,recyclableUserCodes:state.recyclableUserCodes,pendingUserCodeReleases:state.pendingUserCodeReleases});
 const code=target.userCode||requestedCode||available[0];
 if(!validAccessCode(code)||requestedCode&&requestedCode!==code||!target.userCode&&!available.includes(code))throw new UserCodeLifecycleError('That code is no longer available. Refresh and retry.');
 await revokeUserSessions(userId);
 const assigned=target.userCode?target:await changeInactiveUserCode(userId,null,code);
 try{const savedPerson=await savePersonAssignment(actor,person.id,assigned);await evidence(actor,assigned,savedPerson,'USER_CODE_ASSIGNED',{code,assignedAt:new Date().toISOString(),assignmentKind:'RETURNING_AUTH',previousCode:person.userCode||null,sessionsRevoked:true});const active=await updateUserProfile(userId,{active:true});return{ok:true as const,user:active,personId:person.id,code};}
 catch(error){await updateUserProfile(userId,{active:false});throw new UserCodeLifecycleError(`Assignment requires reconciliation; this login remains suspended. ${error instanceof Error?error.message:''}`,409,'RECONCILIATION_REQUIRED');}
}
export async function createPersonAccess(actor:StoredUser,input:{personId:string;displayName:string;role:Position;pin:string;userCode?:string;permissions:'ROLE_DEFAULT'|'ALL'|Permission[];properties:PropertyScope}){
 if(!actor.active||!validAccessCode(actor.userCode))throw new UserCodeLifecycleError('Active authenticated access is required.',403);
 for(const permission of ['USER_CREATE','USER_EDIT'] as Permission[])if(!await userHasPermissionResolved(actor,permission))throw new UserCodeLifecycleError(`Permission required: ${permission}.`,403);
 const grant={role:input.role,permissions:input.permissions,properties:input.properties},actorProfile=await resolvedAccessProfileForUser(actor);
 const denied=userGrantDenial(actorProfile,grant)||userGrantDenial(actorProfile,{role:input.role,permissions:'ROLE_DEFAULT',properties:input.role==='Owner'?'ALL':[process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192']});if(denied)throw new UserCodeLifecycleError(denied,403);
 if(input.permissions==='ALL'&&!await userHasPermissionResolved(actor,'USER_FULL_ACCESS_GRANT')||Array.isArray(input.permissions)&&!await userHasPermissionResolved(actor,'USER_PERMISSION_CHANGE')||!await userHasPermissionResolved(actor,'USER_PROPERTY_CHANGE'))throw new UserCodeLifecycleError('Permission required to grant this access assignment.',403);
 const state=stateOf((await getSharedDocumentRaw('tools'))?.state),person=(state.people||[]).find(row=>row.id===input.personId),users=await listAllUsers();
 if(person?.staffType==='VOLUNTEER')throw new UserCodeLifecycleError('Volunteers have profiles only.');
 if(!person?.active||person.authUserId)throw new UserCodeLifecycleError('An active Person without an existing login binding is required.');
 const available=availableUserCodes({users,people:state.people||[],retiredUserCodes:state.retiredUserCodes,recyclableUserCodes:state.recyclableUserCodes,pendingUserCodeReleases:state.pendingUserCodeReleases}),code=input.userCode||available[0];
 if(!validAccessCode(code)||!available.includes(code))throw new UserCodeLifecycleError('That access code is not eligible or is already assigned. Refresh and retry.');
 let user:StoredUser|undefined;
 try{
  user=await createUser(person.name,input.role,input.pin,code,false);
  await setUserAccessAssignment(user.id,{permissions:input.permissions,properties:input.properties},actor.displayName,{...await identityAuditFields(actor),targetPersonId:person.id});
  const savedPerson=await savePersonAssignment(actor,person.id,user);
  await evidence(actor,user,savedPerson,'USER_CODE_ASSIGNED',{code,assignedAt:new Date().toISOString(),assignmentKind:'NEW_AUTH'});
  return{user:await updateUserProfile(user.id,{active:true}),person:savedPerson};
 }catch(error){if(user)await updateUserProfile(user.id,{active:false});throw new UserCodeLifecycleError(`${user?'Access setup is incomplete; the created login remains suspended. ':''}${error instanceof Error?error.message:'Access assignment failed.'}`);}
}
