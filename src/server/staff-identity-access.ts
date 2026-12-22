import {volunteerEditor} from '@/domain/volunteers';
import {cookies} from 'next/headers';
import {sessionUser,getSharedDocumentRaw,readSharedDocumentFields} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {projectToolsState,scheduleReadPermissions} from '@/server/scoped-tools-access';
import {canonicalStaffPerson,standingLink,standingResponsibilities,type StaffIdentitySurface} from '@/domain/staff-identity';
import type {RosterPerson,ToolsState} from '@/domain/tools';
import {scheduleTouchesDate} from '@/domain/schedule-roster';
import {operatingDateFor} from '@/domain/operating-day';

export const STAFF_PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
export class StaffIdentityError extends Error{constructor(message:string,public status=400){super(message);}}
export const privatePhotoHeaders={'cache-control':'private, no-store, max-age=0','vary':'Cookie','x-content-type-options':'nosniff'};
export async function staffAccess(){
 const jar=await cookies(),token=jar.get('houseos_session')?.value,user=await sessionUser(token);
 if(!user||!user.active)throw new StaffIdentityError('Sign in to access staff identity.',401);
 const profile=await resolvedAccessProfileForUser(user);
 if(!profile||!hasPropertyAccess(profile,STAFF_PROPERTY_ID))throw new StaffIdentityError('Property access required.',403);
 return {user,profile,token};
}
export async function recheckStaffAccess(access:Awaited<ReturnType<typeof staffAccess>>,standing=false){
 const current=await staffAccess();if(current.user.id!==access.user.id)throw new StaffIdentityError('Session identity changed. Refresh before saving.',409);
 requireStaffEditor(current.profile,standing);return current;
}
export function requireStaffEditor(profile:AccessProfile,standing=false){
 if(!hasPermission(profile,'USER_EDIT')||standing&&!hasPermission(profile,'RESPONSIBLE_PERSON_SET'))throw new StaffIdentityError(standing?'USER_EDIT and RESPONSIBLE_PERSON_SET are required.':'USER_EDIT is required.',403);
}
export function requireStaffPhotoOwner(access:Awaited<ReturnType<typeof staffAccess>>){
 if(access.user.role!=='Owner')throw new StaffIdentityError('Only the authenticated Owner can upload staff photos during the pilot.',403);
 requireStaffEditor(access.profile);
}
export async function recheckStaffPhotoOwner(access:Awaited<ReturnType<typeof staffAccess>>){
 const current=await recheckStaffAccess(access);requireStaffPhotoOwner(current);return current;
}
/** Photo upload follows existing per-person read visibility, not profile-edit authority. */
export function requireStaffPhotoUpload(access:Awaited<ReturnType<typeof staffAccess>>,state:ToolsState,person:RosterPerson,surface:StaffIdentitySurface,context?:string){
 if(person.staffType==='VOLUNTEER'&&!volunteerEditor(state.people,access.user))throw new StaffIdentityError('Volunteer management access required.',403);
 if(!canReadStaffPhoto(state,access.profile,access.user,person,surface,context))throw new StaffIdentityError('Staff photo is outside this authorized identity surface.',403);
}
export async function recheckStaffPhotoUpload(access:Awaited<ReturnType<typeof staffAccess>>,personId:string,surface:StaffIdentitySurface,context?:string){
 const [current,doc]=await Promise.all([staffAccess(),staffTools(true)]);
 if(current.user.id!==access.user.id)throw new StaffIdentityError('Session identity changed. Refresh before saving.',409);
 const person=staffPerson(doc.state,personId);requireStaffPhotoUpload(current,doc.state,person,surface,context);return current;
}
export async function staffTools(operationalOnly=false){const doc=operationalOnly?await readSharedDocumentFields('tools',['people','standingResponsibilityLinks','scheduleAssignments','scheduleTemplateWeeks','scheduleResponsibilityDefinitions','schedulePublications','staffPhotoJobs']):await getSharedDocumentRaw('tools');if(!doc||!doc.state||typeof doc.state!=='object')throw new StaffIdentityError('Canonical People source is unavailable.',503);return {...doc,state:doc.state as ToolsState};}
export function staffPerson(state:ToolsState,id:string){const person=canonicalStaffPerson(state.people||[],id);if(!person)throw new StaffIdentityError('Active canonical Person not found.',404);return person;}
export function canReadStaffPhoto(state:ToolsState,profile:AccessProfile,actor:{id:string;userCode?:string},person:RosterPerson,surface:StaffIdentitySurface,context?:string){
 if(!hasPropertyAccess(profile,STAFF_PROPERTY_ID))return false;
 if(surface==='PEOPLE')return hasPermission(profile,'USER_VIEW');
 if(surface==='SCHEDULE'){
  if(!hasPermission(profile,'TOOLS')&&!scheduleReadPermissions.some(p=>hasPermission(profile,p)))return false;
  const projection=projectToolsState(state,profile,actor) as Partial<ToolsState>;
  return Boolean(projection.people?.some(p=>p.id===person.id));
 }
 if(surface==='COVERAGE'&&(hasPermission(profile,'HOUSE_COVERAGE_VIEW')||hasPermission(profile,'STAFF_OVERVIEW_VIEW'))){
  const standing=standingResponsibilities.find(row=>row.key===context);
  if(standing)return standingLink(state.standingResponsibilityLinks,STAFF_PROPERTY_ID,standing.key)?.personId===person.id;
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  return state.scheduleAssignments.some(row=>row.id===context&&row.personId===person.id&&row.status==='PUBLISHED'&&scheduleTouchesDate(row,today));
 }
 return false;
}
/** Read-only display authority. A caller's date/context never establishes a
 * historical roster. Keep standing, People, Schedule and upload rules intact. */
export async function canReadStaffPhotoForDisplay(state:ToolsState,profile:AccessProfile,actor:{id:string;userCode?:string},person:RosterPerson,surface:StaffIdentitySurface,context?:string){
 if(surface!=='COVERAGE'||standingResponsibilities.some(row=>row.key===context))return canReadStaffPhoto(state,profile,actor,person,surface,context);
 if(!hasPropertyAccess(profile,STAFF_PROPERTY_ID)||!hasPermission(profile,'HOUSE_COVERAGE_VIEW')&&!hasPermission(profile,'STAFF_OVERVIEW_VIEW'))return false;
 const matches=(state.scheduleAssignments||[]).filter(row=>row.id===context);
 if(matches.length!==1||matches[0].personId!==person.id||matches[0].status!=='PUBLISHED')return false;
 // Staff Overview already exposes property-wide operational coverage. House
 // readers retain the same canonical own/department/property projection.
 if(!hasPermission(profile,'STAFF_OVERVIEW_VIEW')){
  const visible=projectToolsState(state,profile,actor) as Partial<ToolsState>;
  if(!visible.scheduleAssignments?.some(row=>row.id===context&&row.personId===person.id))return false;
 }
 if(canReadStaffPhoto(state,profile,actor,person,surface,context))return true;
 const date=operatingDateFor();
 if(!scheduleTouchesDate(matches[0],date))return false;
 // Only this saved field is needed; never run the House rollover/write barrier.
 const house=await readSharedDocumentFields('house',['operatingDate']);
 return (house?.state as {operatingDate?:unknown}|undefined)?.operatingDate===date;
}
export function staffError(error:unknown){return Response.json({ok:false,error:error instanceof StaffIdentityError?error.message:'Staff identity is unavailable. Refresh before retrying.'},{status:error instanceof StaffIdentityError?error.status:503,headers:privatePhotoHeaders});}
