import {createHash} from 'node:crypto';
import {sections} from '@/domain/house-manager-checklist';
import {validFields} from '@/domain/house-manager-day';
import {HANDOVER_PROPERTY} from '@/domain/handover-context';
import type {WorkAction,WorkItem} from '@/domain/handover-work';
import {requirementTimestamp} from '@/domain/requirement-timestamp';
import {getSharedDocumentRaw,saveSharedDocument} from './house-store';

type Entry={at:string;actor:string;by:string;label:string;note:string};
export type Track={
 key:string; day:string|null; requester:string; requesterName:string;
 task?:{title:string;due:string;createdAt:string;sectionId?:string};
 assigned?:string; offered?:string; blocker?:string; review?:boolean; closed?:boolean;
 history:Entry[];
};
type Ledger={version:1;records:Record<string,Track>};
export type Actor={id:string;name:string;personId:string|null;manager:boolean;eligible:Set<string>};
export class WorkError extends Error {
 constructor(message:string,public code=409){super(message)}
}
export function digest(fields:unknown){
 return createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}
const scope='handover-followups-v1:'+HANDOVER_PROPERTY;
export async function readLedger(){
 const doc=await getSharedDocumentRaw(scope);
 if(!doc)return {revision:0,records:{} as Record<string,Track>};
 const data=doc.state as Ledger;
 if(data?.version!==1||!data.records||Array.isArray(data.records)||typeof data.records!=='object'||
   Object.entries(data.records).some(([key,t])=>!t||t.key!==key||!Array.isArray(t.history)||!t.history.length||!t.requester))
    throw new WorkError('Follow-ups unavailable. Check saved work before continuing.',503);
 return {revision:doc.revision,records:data.records};
}
export async function saveTrack(book:Awaited<ReturnType<typeof readLedger>>,track:Track,actor:Actor){
 const state:Ledger={version:1,records:{...book.records,[track.key]:track}};
 const saved=await saveSharedDocument(scope,state,book.revision,actor.name);
 if(!saved.ok)throw new WorkError('Work changed on another screen. Refresh and check before saving again.');
 if((saved.document.state as Ledger)?.records?.[track.key]?.history?.length!==track.history.length)
   throw new WorkError('The save could not be confirmed. Refresh before trying again.',503);
}
function input(s:unknown,max=500){
 if(typeof s!=='string'||!s.trim()||s.trim().length>max)throw new WorkError('Enter a short, specific update.',400);
 return s.trim();
}
function person(id:unknown,a:Actor){
 if(typeof id!=='string'||!a.eligible.has(id))throw new WorkError('Choose a person with current Handover access.');
 return id;
}
function audit(a:Actor,label:string,note:string,at:string):Entry{
 return {at,actor:a.name,by:a.id,label,note};
}
function tracked(key:string,a:Actor,day:string|null):Track{
 return {key,requester:a.id,requesterName:a.name,day,history:[]};
}
// Only the stable section ID goes into the staff ledger. The reason is
// part of the House Manager entry and may contain manager-only information.
export async function checkSectionOrigin(day:string,id:string){
 const scope='house-manager-day:'+HANDOVER_PROPERTY+':'+day;
 const entry=await getSharedDocumentRaw(scope);
 if(entry){
  if(entry.scope!==scope||!validFields(entry.state))throw new WorkError('Cannot confirm the saved section. Refresh House Manager.',503);
  if(entry.state[id]?.trim())return;
 }
 throw new WorkError('Save the section note on this day before assigning a follow-up.');
}
export function newTask(body:Record<string,unknown>,a:Actor,day:string,now:string):Track{
 if(!a.manager)throw new WorkError('House Manager assignment access required.',403);
 const title=input(body.title,180),assigned=person(body.recipient,a);
 if(assigned===a.personId)throw new WorkError('Select a different person. The requester checks the completed work.',400);
 const date=String(body.due);
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(date))throw new WorkError('Choose the Mexico City deadline.',400);
 let due:string;
 try{due=requirementTimestamp(date)}catch{throw new WorkError('Choose a valid date and time.',400)}
 if(!/^[a-zA-Z0-9-]{12,80}$/.test(String(body.operationId)))throw new WorkError('Start a new follow-up.',400);
 const key=digest([HANDOVER_PROPERTY,a.id,body.operationId]);
 const blocker=body.note?input(body.note):undefined;
 const sectionId=body.sectionId;
 if(sectionId!==undefined&&(typeof sectionId!=='string'||!sections.some(s=>s.gapId===sectionId)))
   throw new WorkError('Choose a House Manager section.',400);
 return {...tracked(key,a,day),assigned,task:{title,due,createdAt:now,...(sectionId?{sectionId}:{})},blocker,
  history:[audit(a,'Assigned',blocker||'',now)]};
}
export function ownTask(t:Track):WorkItem{
 if(!t.task||!t.assigned)throw new WorkError('A saved assignment is incomplete.',503);
 return {id:'follow-up:'+t.key,...t.task,department:'House',source:'House Manager',ownerId:t.assigned,
  href:'/operations/house-manager?date='+t.day+'#follow-ups',permission:'HOUSE_MANAGER_DAILY'};
}
export function availableActions(item:WorkItem,t:Track|undefined,a:Actor,canLink:boolean):WorkAction[]{
 const allowed:WorkAction[]=[];
 if(t?.closed)return allowed;
 const mine=!!a.personId&&a.personId===item.ownerId;
 const requester=t?.requester===a.id;
 const lead=!!a.personId&&a.personId===item.leadId;
 const event=item.source==='Event';
 const native=!!t?.task;
 const assignable=event&&!item.ownerId&&!item.nextId&&!t?.offered;
 if(canLink&&a.manager&&!t?.day)allowed.push('link');
 if(item.sensitive)return allowed;
 if(a.manager&&!t&&!canLink)allowed.push('follow');
 if(t?.offered){
  if(t.offered===a.personId&&a.eligible.has(t.offered))allowed.push('accept','decline');
  if(mine||a.manager)allowed.push('withdraw');
 }else if(!item.nextId&&!t?.review){
  if(assignable&&a.manager)allowed.push('assign');
  // The underlying systems retain their own assignment authority.
  if((native||event&&(!!t?.assigned||!!item.ownerId&&item.ownerId===item.suggestedId&&!item.requirementId))&&(mine||a.manager))allowed.push('handoff');
  if(mine||a.manager||lead){
   if(t?.blocker)allowed.push('resume');
   else if(!item.blocked)allowed.push('block');
   if(mine&&!item.blocked&&!t?.blocker&&(native||event))allowed.push('submit');
  }
 }
 if(t?.review&&!mine&&(requester||a.manager||lead)){
  if(native&&!t.blocker&&!item.blocked)allowed.push('verify');
  allowed.push('return');
 }
 if(mine||a.manager||lead||requester)allowed.push('note');
 return allowed;
}
const labels:Record<WorkAction,string>={
 link:'Linked to House Manager',follow:'Following',assign:'Assigned',handoff:'Handoff requested',accept:'Accepted',
 decline:'Declined',withdraw:'Request withdrawn',block:'Blocked',resume:'Blocker cleared',note:'Update',
 submit:'Result submitted',verify:'Verified and closed',return:'Returned for follow-up'
};
export function transition(item:WorkItem,prior:Track|undefined,key:string,actor:Actor,
 body:Record<string,unknown>,day:string|null,now:string,names:Map<string,string>):Track{
 const action=body.action as WorkAction;
 if(!availableActions(item,prior,actor,!!day).includes(action))throw new WorkError('This action is unavailable for the current assignment.',403);
 const t={...(prior||tracked(key,actor,null))};
 let label=labels[action];
 const note=['return','note','block','submit','handoff','decline'].includes(action)||body.note?input(body.note):'';
 switch(action){
  case 'link':t.day=day;break;
  case 'assign':
  case 'handoff':{
   const id=person(body.recipient,actor);
   if(id===item.ownerId||t.task&&t.requester===actor.id&&id===actor.personId)
    throw new WorkError('Choose a different receiver.',400);
   if(action==='assign')t.assigned=id;
   else{
    // Keep the original staff member responsible until the receiver accepts,
    // even if the published shift changes in the meantime.
    if(!t.assigned&&item.source==='Event'&&item.ownerId&&item.ownerId===item.suggestedId)t.assigned=item.ownerId;
    t.offered=id;
   }
   label+=' · '+names.get(id);
   break;
  }
  case 'accept':t.assigned=t.offered;delete t.offered;break;
  case 'decline':case 'withdraw':delete t.offered;break;
  case 'block':t.blocker=note;break;
  case 'resume':delete t.blocker;break;
  case 'submit':
   // A submitted result belongs to its performer even after a shift edit.
   if(item.source==='Event'&&item.ownerId&&item.ownerId===item.suggestedId&&!item.requirementId)t.assigned=item.ownerId;
   t.review=true;break;
  case 'return':delete t.review;break;
  case 'verify':t.closed=true;delete t.review;break;
 }
 return {...t,history:[...t.history,audit(actor,label,note,now)]};
}
