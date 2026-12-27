import {oneShiftChange,scheduleAccessHash} from '@/domain/schedule-assignment-readback';
import {assignmentReadbackEnvelope} from './schedule-one-assignment-confirmation';
import type {ToolsState} from '@/domain/tools';
import {applyScheduleChanges,scheduleChanges,type ScheduleChange} from '@/domain/schedule-write';
import {cleanScheduleWeek} from '@/domain/schedule-week-reset';
import {applyRecurringStaffing} from '@/domain/schedule-recurring-staffing';
import {templateEqual} from '@/domain/schedule-templates';
import {weekStartForDate} from '@/domain/schedule-roster';
import {publishScheduleWeek} from '@/domain/schedule-commands';
export type ScheduleSavePhase='IDLE'|'SAVING'|'CHECKING'|'CONFIRMED'|'UNCONFIRMED'|'REJECTED';
export type ScheduleSaveFeedback={phase:ScheduleSavePhase;message:string;recovered?:boolean};
export class ScheduleSaveError extends Error{constructor(message:string,readonly uncertain:boolean){super(message);this.name='ScheduleSaveError'}}
type Envelope={scope:string;revision:number;state:ToolsState;updatedAt:string|null;updatedBy:string|null};
type Options={body:Record<string,unknown>;before:ToolsState;revision:number;accessIdentity?:string|null;latestRevision?:()=>number;isCurrent:()=>boolean;accept:(envelope:Envelope)=>void;feedback:(value:ScheduleSaveFeedback)=>void;request?:typeof fetch};
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
// Only server-owned attribution may differ; business values/IDs are still exact.
function withoutAttribution(value:unknown):unknown{if(Array.isArray(value))return value.map(withoutAttribution);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>key!=='humanAttribution').map(([key,v])=>[key,withoutAttribution(v)]));return value;}
const equal=(a:unknown,b:unknown)=>templateEqual(withoutAttribution(a),withoutAttribution(b));
function currentValue(state:ToolsState,change:ScheduleChange){if(!Object.prototype.hasOwnProperty.call(state,change.key))return {valid:false,value:null};const value=state[change.key];if(change.key==='scheduleStatus')return {valid:true,value};if(change.key==='schedulePublications')return {valid:!!value&&typeof value==='object',value:object(value)[change.id]??null};if(!Array.isArray(value))return {valid:false,value:null};const matches=value.filter(row=>object(row).id===change.id);return {valid:matches.length<2,value:matches[0]??null};}
/** Expected source stays in the current authorized runtime only, never diagnostics/storage. */
export function scheduleSavedMatcher(before:ToolsState,body:Record<string,unknown>):((state:ToolsState,receipt:Record<string,unknown>|null)=>boolean){
 if(body.mode==='PUBLISH'){
  const week=String(body.week),expected=publishScheduleWeek(before,week,'PUBLISHED','Expected publisher',body.openCoverage as import('@/domain/schedule-open-coverage').ScheduleOpenCoverage|undefined),intended=expected.scheduleAssignments.filter(row=>weekStartForDate(row.date)===week);
  const definition=expected.scheduleTemplateWeeks?.filter(row=>row.weekStart===week);
  return state=>{
   const publication=state.schedulePublications?.[week],actual=state.scheduleAssignments?.filter(row=>weekStartForDate(row.date)===week);
   return intended.length>0&&actual?.length===intended.length&&intended.every(row=>actual.filter(value=>value.id===row.id&&equal(value,row)).length===1)&&publication?.weekStart===week&&publication.status==='PUBLISHED'&&typeof publication.publishedBy==='string'&&!!publication.publishedBy&&typeof publication.publishedAt==='string'&&Number.isFinite(Date.parse(publication.publishedAt))&&equal(publication.openCoverage,body.openCoverage)&&equal(state.scheduleTemplateWeeks?.filter(row=>row.weekStart===week),definition);
  };
 }
 if(body.mode==='ACTIVITY_TIME')return (state,receipt)=>{
  if(receipt?.confirmed!==true)return false;const c=object(body.correction),events=state.calendarEvents?.filter(row=>row.id===c.eventId),assignments=state.scheduleAssignments?.filter(row=>row.id===receipt.assignmentId),event=events?.[0],row=assignments?.[0];
  return events?.length===1&&assignments?.length===1&&receipt.eventId===c.eventId&&!!event&&!!row&&event.start===c.start&&event.end===c.end&&event.type==='ACTIVITY'&&row.function==='Activities'&&row.position===event.title&&row.activityId===event.id&&row.date===event.date&&row.personId===c.personId&&row.start===c.start&&row.end===c.end;
 };
 let next:ToolsState;const generated=new Set<string>();
 if(body.mode==='EDIT')next=applyScheduleChanges(before,body.changes);
 else if(body.mode==='NEW'||body.mode==='CLEAR')next=cleanScheduleWeek(before,String(body.week),body.mode);
 else if(body.mode==='APPLY_RECURRING'){let serial=0;next=applyRecurringStaffing(before,String(body.week),String(body.responsibilityId),()=>{let id:string;do{id=`LOCAL-EXPECTED-${++serial}`}while(before.scheduleAssignments.some(row=>row.id===id));generated.add(id);return id;});}
 else throw new ScheduleSaveError('Unsupported Schedule command. Nothing was sent.',false);
 const changes=scheduleChanges(before,next);
 return state=>changes.every(change=>{
  if(change.key==='scheduleAssignments'&&generated.has(change.id)){
   const desired=object(change.next),matches=state.scheduleAssignments?.filter(row=>!before.scheduleAssignments.some(prior=>prior.id===row.id)&&equal({...row,id:undefined},{...desired,id:undefined}));return matches?.length===1;
  }
  const current=currentValue(state,change);return current.valid&&equal(current.value,change.next);
 });
}
/** One deliberate PATCH, then read-only recovery. Never replays a write. */
export function createScheduleSaveRecovery(){
 let pending:{options:Options;matches:ReturnType<typeof scheduleSavedMatcher>;receipt:Record<string,unknown>|null;minimum:number}|null=null,busy=false;
 const emit=(value:ScheduleSaveFeedback)=>{if(pending?.options.isCurrent())pending.options.feedback(value)};
 const check=async(recovered:boolean,fullRead=false)=>{
  const attempt=pending;if(!attempt)throw new ScheduleSaveError('No unresolved Schedule save is available to check.',false);
  const {options}=attempt;if(!options.isCurrent()){pending=null;throw new ScheduleSaveError('Access changed. Reopen Schedule under the current account.',true)}
  emit({phase:'CHECKING',recovered,message:'Checking the saved schedule… No second write is being sent.'});
  try{
   let envelope:Envelope|null=null;
   const candidate=oneShiftChange(options.body),c=candidate?.assignment,proof=object(attempt.receipt?.shiftMutation);
   // An explicit check must still work when the assignment endpoint was the failure.
   // The full authorized read uses the same revision, identity and intent checks below.
   const eligible=!fullRead&&c&&options.accessIdentity&&options.latestRevision&&attempt.receipt?.revision===options.revision+1&&proof.version===1&&proof.id===c.id&&proof.fromRevision===options.revision&&proof.revision===attempt.receipt.revision&&proof.completeOneShift===true&&options.latestRevision()===options.revision;
   let accessHash:string|null=null;if(eligible)try{accessHash=await scheduleAccessHash(options.accessIdentity!)}catch{/* Full canonical read when digest support is unavailable. */}
   if(eligible&&accessHash){
    const response=await (options.request||fetch)('/api/schedule?assignment='+encodeURIComponent(c.id)+(candidate?.hours?'&templateWeek='+encodeURIComponent(candidate.hours.weekId):''),{cache:'no-store',signal:AbortSignal.timeout(15000)}),projection=await response.json().catch(()=>null);
    if(!options.isCurrent()){pending=null;throw new ScheduleSaveError('Access changed. Reopen Schedule under the current account.',true)}
    if(!response.ok)throw Error('Current assignment confirmation is unavailable.');
    envelope=assignmentReadbackEnvelope(projection,{body:options.body,before:options.before,baseRevision:options.revision,latestRevision:options.latestRevision!(),receipt:attempt.receipt!,accessHash});
   }
   if(!envelope){const response=await (options.request||fetch)('/api/shared/tools',{cache:'no-store',signal:AbortSignal.timeout(15000)});envelope=await response.json().catch(()=>null);if(!response.ok)throw Error('Canonical confirmation is unavailable.');}
   if(!options.isCurrent()){pending=null;throw new ScheduleSaveError('Access changed. Reopen Schedule under the current account.',true)}
   if(envelope?.scope!=='tools'||!envelope.state||!Number.isSafeInteger(envelope.revision)||envelope.revision<Math.max(attempt.minimum,options.latestRevision?.()??0)||!attempt.matches(envelope.state,attempt.receipt))throw Error('Matching saved state is not yet confirmed.');
   options.accept(envelope);
   const warning=typeof attempt.receipt?.auditWarning==='string'?attempt.receipt.auditWarning:recovered&&!attempt.receipt?'The matching schedule is saved; the original response and audit receipt were not recovered.':'';
   emit({phase:'CONFIRMED',recovered,message:(recovered?'Saved after checking.':'Saved · confirmed.')+(warning?' '+warning:'')});pending=null;return;
  }catch(error){if(!pending)throw error;const message='Save unconfirmed. Your editor remains open. Check saved schedule before trying another write.';emit({phase:'UNCONFIRMED',message});throw new ScheduleSaveError(message,true)}
 };
 return {
  unresolved:()=>pending!==null,
  async save(options:Options){
   if(busy||pending)throw new ScheduleSaveError('Check the previous Schedule save before sending another change.',true);
   if(!options.isCurrent())throw new ScheduleSaveError('Access changed. Reopen Schedule under the current account.',false);
   const body=structuredClone(options.body),matches=scheduleSavedMatcher(options.before,body);pending={options:{...options,body},matches,receipt:null,minimum:options.revision+1};busy=true;emit({phase:'SAVING',message:'Saving schedule… Keep this editor open.'});
   try{
    let recovered=false;
    try{
     const response=await (options.request||fetch)('/api/schedule',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)}),receipt=await response.json().catch(()=>null);
     if(!options.isCurrent()){pending=null;throw new ScheduleSaveError('Access changed. Reopen Schedule under the current account.',true)}
     if([400,401,403,404,409,413,422].includes(response.status)){const message=typeof receipt?.error==='string'?receipt.error:'Schedule change rejected. Nothing is confirmed saved.';emit({phase:'REJECTED',message});pending=null;throw new ScheduleSaveError(message,false)}
     if(!response.ok||receipt?.ok!==true||!Number.isSafeInteger(receipt.revision)||receipt.revision<options.revision)throw Error('Reply unavailable.');
     pending!.receipt=receipt;pending!.minimum=receipt.revision;
    }catch(error){if(error instanceof ScheduleSaveError)throw error;recovered=true;emit({phase:'UNCONFIRMED',message:'The reply is unconfirmed. Checking saved state without resending…'});}
    await check(recovered);
   }finally{busy=false;}
  },
  async check(){if(busy)throw new ScheduleSaveError('The saved-state check is already running.',true);busy=true;try{await check(true,true)}finally{busy=false}},
 };
}
export function scheduleFeedbackLabel(phase:ScheduleSavePhase|undefined,sync:string,editable:boolean){
 if(phase==='SAVING')return 'Saving…';if(phase==='CHECKING')return 'Checking saved schedule…';if(phase==='CONFIRMED')return 'Last change saved · confirmed';if(phase==='UNCONFIRMED')return 'Save unconfirmed';if(phase==='REJECTED')return 'Not saved';if(sync==='SAVING')return 'Syncing shared source…';return sync==='SYNCED'?(editable?'Synced':'Read only · Synced'):sync==='LOADING'?'Loading schedule…':editable?'Saved source unavailable':'Read only · source unavailable';
}
