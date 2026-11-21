import type {CalendarEvent,EventDepartmentWork,EventPlan,RosterPerson} from '@/domain/tools';
import type {HumanActorAttribution} from '@/domain/human-attribution';
import {sameEventResults} from '@/domain/event-results-draft';
import {isAssignedEventLead} from '@/domain/event-debrief-access';
import {hasPermission,hasPropertyAccess,type AccessProfile,type Permission} from '@/config/access/permissions';
import {expandPermissionCompatibility} from '@/config/access/permission-compat';
import {accessProfileForUser} from './access-control';
import {authorizeDataAccess} from './data-access';
import {attributeHumanWrite} from './human-attribution-writer';
import {readManagedEventExecution,commitManagedEventAction,type StoredUser} from './house-store';

type Access={user:StoredUser;profile:AccessProfile};
export type EventExecutionProjection={scope:'tools';revision:number;event:CalendarEvent;plan:EventPlan;people:RosterPerson[];user:StoredUser;
 assignment:null|{permissions:'ROLE_DEFAULT'|'ALL'|Permission[];properties:'ALL'|string[]};authority:{userVersion:string;accessRevision:number}};
const fail=(status:number,error:string)=>Response.json({ok:false,error},{status,headers:{'cache-control':'no-store'}});
const object=(v:unknown)=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;

async function projection(eventId:string,userId:string):Promise<EventExecutionProjection|null>{
 const value=await readManagedEventExecution(eventId,userId);if(value===null)return null;
 const p=value as EventExecutionProjection;
 if(!object(p)||p.scope!=='tools'||!Number.isSafeInteger(p.revision)||p.revision<1||p.event?.id!==eventId||p.plan?.eventId!==eventId||typeof p.plan.id!=='string'||!Array.isArray(p.people)
  ||typeof p.authority?.userVersion!=='string'||!Number.isSafeInteger(p.authority.accessRevision)||p.authority.accessRevision<0)throw Error('Canonical Event execution projection is invalid.');
 return p;
}

/** Evaluate exactly the existing role/override policy against the projection's
 * same-snapshot access assignment. Commit checks that authority version again.
 * Nothing is cached, and initial session/property/permission authorization stays.
 */
function allowed(p:EventExecutionProjection,access:Access):Response|null{
 if(!p.user?.active||['id','userCode','displayName','role'].some(key=>p.user[key as keyof StoredUser]!==access.user[key as keyof StoredUser]))return fail(403,'Authenticated Event authority changed. Reopen before saving.');
 let profile=accessProfileForUser(access.user);if(!profile)return fail(403,'Event access is unavailable.');
 const assignment=p.assignment;
 if(assignment){
  if(!object(assignment)||assignment.permissions!=='ROLE_DEFAULT'&&assignment.permissions!=='ALL'&&(!Array.isArray(assignment.permissions)||assignment.permissions.some(p=>typeof p!=='string'))
   ||assignment.properties!=='ALL'&&(!Array.isArray(assignment.properties)||assignment.properties.some(p=>typeof p!=='string')))return fail(503,'Canonical Event access is unavailable.');
  profile={...profile,permissions:assignment.permissions==='ROLE_DEFAULT'?profile.permissions:assignment.permissions==='ALL'?'ALL':expandPermissionCompatibility(assignment.permissions),properties:assignment.properties};
 }
 if(!hasPropertyAccess(profile,process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192'))return fail(403,'Property access required.');
 const planner=hasPermission(profile,'EVENT_EDIT')&&(p.plan.status!=='PUBLISHED'||hasPermission(profile,'EVENT_PUBLISH'));
 const lead=hasPermission(profile,'EVENT_CHECKLIST_EXECUTE')&&isAssignedEventLead(access.user,p.event,p.people);
 return planner||lead?null:fail(403,'Execution requires existing Event planning authority or this event\'s explicitly assigned Event Lead with checklist permission. Display owners do not grant access.');
}

export async function readEventExecutionAtomic(eventId:string,access:Access){
 const p=await projection(eventId,access.user.id);if(!p)return fail(404,'A unique canonical event and plan are required.');
 const denied=allowed(p,access);if(denied)return denied;
 return Response.json({ok:true,event:p.event,plan:p.plan,revision:p.revision},{headers:{'cache-control':'no-store'}});
}

export function prepareEventActionAttribution(plan:EventPlan,action:EventDepartmentWork,patch:Partial<EventDepartmentWork>,actor:HumanActorAttribution){
 const next={...action,...patch,observation:patch.observation?.trim()??action.observation,blockedReason:patch.blockedReason?.trim()??action.blockedReason};
 if(next.observation!==action.observation){next.observedAt=new Date().toISOString();next.observedBy=actor.actorName;}
 const before={eventPlans:[plan]},submitted={eventPlans:[{...plan,departmentWork:plan.departmentWork!.map(row=>row.id===action.id?next:row)}]};
 return (attributeHumanWrite('tools',before,submitted,actor,true) as typeof before).eventPlans[0].departmentWork!.find(row=>row.id===action.id)!;
}

export async function saveEventExecutionAtomic(eventId:string,body:{actionId:string;expectedAction:unknown;patch:Partial<EventDepartmentWork>},initialAccess:Access){
 let access=initialAccess;
 for(let attempt=0;attempt<3;attempt++){
  if(attempt){const fresh=await authorizeDataAccess(['EVENT_EDIT','EVENT_CHECKLIST_EXECUTE']);if('response' in fresh)return fresh.response;if(fresh.user.id!==initialAccess.user.id)return fail(401,'Authenticated identity changed.');access=fresh;}
  const p=await projection(eventId,access.user.id);if(!p)return fail(404,'A unique canonical event and plan are required.');
  const denied=allowed(p,access);if(denied)return denied;
  if(p.event.briefArchive||p.event.status==='ARCHIVED'||p.plan.status==='ARCHIVED')return fail(409,'Archived event execution is preserved.');
  const actions=p.plan.departmentWork?.filter(a=>a.id===body.actionId)||[];
  if(actions.length!==1)return fail(404,'A unique canonical execution action is required.');
  const action=actions[0];if(!sameEventResults(action,body.expectedAction))return fail(409,'This action changed elsewhere. Refresh and review before saving.');
  const patch={...body.patch};for(const key of ['observation','blockedReason'] as const)if(typeof patch[key]==='string')patch[key]=patch[key]!.trim();
  if((patch.status??action.status)==='BLOCKED'&&!(patch.blockedReason??action.blockedReason)?.trim())return fail(400,'Blocked actions require a reason.');
  // Same immutable Person attribution as canonicalPersonForUser: unique explicit
  // binding + code consistency; active is additionally required for lead access.
  const person=p.people.length===1&&(!p.people[0].userCode||p.people[0].userCode===access.user.userCode)?p.people[0]:null;
  const actor:HumanActorAttribution={actorUserId:access.user.id,...(person?{actorPersonId:person.id}:{}),actorName:access.user.displayName,actorUserCode:access.user.userCode,actorRole:access.user.role};
  const attributedAction=prepareEventActionAttribution(p.plan,action,patch,actor);
  const result=await commitManagedEventAction({eventId,userId:access.user.id,expected:{event:p.event,plan:{id:p.plan.id,eventId:p.plan.eventId,status:p.plan.status},people:p.people,authority:p.authority},expectedAction:action,patch,actor,attributedAction}) as {ok?:boolean;kind?:string;event?:CalendarEvent;plan?:EventPlan;revision?:number};
  // Retry only an explicit, non-committed context change, with fresh authority.
  // Transport failure, missing receipt and action conflicts never replay a write.
  if(result?.ok===false&&result.kind==='CONTEXT_CHANGED')continue;
  if(result?.ok===false)return fail(result.kind==='MISSING'?404:result.kind==='AUTHORITY_CHANGED'?403:409,'Canonical execution changed. Your entries were not saved; reopen and review.');
  if(result?.ok!==true||result.event?.id!==eventId||result.plan?.id!==p.plan.id||result.plan.eventId!==eventId||!Number.isSafeInteger(result.revision)||(result.revision as number)<=p.revision)throw Error('Canonical checklist save receipt is unconfirmed.');
  const saved=result.plan.departmentWork?.filter(a=>a.id===action.id)||[];
  if(saved.length!==1||!sameEventResults(saved[0],attributedAction))throw Error('Canonical checklist action receipt is unconfirmed.');
  return Response.json({ok:true,plan:result.plan,revision:result.revision},{headers:{'cache-control':'no-store'}});
 }
 return fail(409,'Event authority or context kept changing. Your entries were not saved; reopen and review.');
}
