import {volunteerOrigin} from '@/server/volunteer-origin';
import {editorRole,volunteerEditor,volunteerProperty,VolunteerError} from '@/domain/volunteers';
import type {ToolsState} from '@/domain/tools';
import {authorizeDataAccess} from '@/server/data-access';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {clearSuspendedVolunteerLogin,listAllUsers,saveSharedDocument,volunteerRoster} from '@/server/house-store';
import {suspendAttachedPersonAccess,PersonLifecycleError} from '@/server/person-access-lifecycle';
import {appendOperationalEvent} from '@/server/binding-store';

const reply=(error:string,status:number)=>Response.json({error},{status});
async function change(request:Request){
 let changedAccess=false;
 try{
  const access=await authorizeDataAccess(['USER_EDIT']);
  if('response'in access)return access.response;
  const {user}=access;
  if((process.env.CLOUDBEDS_PROPERTY_ID||volunteerProperty)!==volunteerProperty||!volunteerOrigin(request)||request.headers.get('content-type')!=='application/json')return reply('Access denied.',403);
  const body=await request.json(),doc=await volunteerRoster(),state=doc?.state as ToolsState;
  if(!doc||!volunteerEditor(state.people,user))return reply('Volunteer management access required.',403);
  const person=state.people.find(p=>p.id===body.id);
  if(!person?.active||editorRole(person.id)||person.staffType==='VOLUNTEER'||(person.authUserId||'')!==body.authUserId||body.confirm!==true||state.people.filter(p=>p.id===body.id).length!==1)return reply('Check the person and refresh.',409);
  if(person.authUserId){
   const users=await listAllUsers(),target=users.find(u=>u.id===person.authUserId);
   if(!target||target.role==='Owner'||target.role==='General Manager'||target.role==='Operations Manager'||target.userCode&&target.userCode!==person.userCode)return reply('Reconcile this login before changing the staff type.',409);
   changedAccess=true;
   await suspendAttachedPersonAccess(user,person,state.people,users);
   if(target.userCode)await clearSuspendedVolunteerLogin(target.id,target.userCode);
  }
  const people=state.people.map(p=>p.id===person.id?{...p,staffType:'VOLUNTEER' as const}:p);
  const saved=await saveSharedDocument('tools',{...state,people},doc.revision,user.displayName,undefined,false,true);
  if(!saved.ok)throw new VolunteerError('Refresh and check the staff type before retrying.',409);
  await appendOperationalEvent({propertyId:volunteerProperty,eventType:'PERSON_VOLUNTEER_PROFILE_ONLY',source:'HOUSE_OS',entityType:'PERSON',entityId:person.id,personId:person.id,actor:user.displayName,payload:{previousType:person.staffType||null,actorUserId:user.id}});
  return Response.json({ok:true});
 }catch(e){
  if(e instanceof PersonLifecycleError)return reply(e.message,e.status);
  return reply((changedAccess?'Login may already be suspended. ':'')+'Refresh and verify the profile before retrying.',409);
 }
}
export const POST=withHumanAttribution(change);
