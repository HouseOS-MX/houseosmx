import {createHash,randomUUID} from 'node:crypto';
import {apapacho} from '@/config/properties/apapacho';
import {alertKind,alertKinds,type IncidentTime,type Intake,type PublicAlert,type SafetyEvent} from '@/domain/ops-safety';
import type {GuestCase} from '@/domain/types';
import {getSharedDocument,readSharedDocumentFields,saveSharedDocument,type StoredUser} from './house-store';

const property=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
const scope='ops-safety-'+property;
type Actor=Pick<StoredUser,'id'|'displayName'>;
type Entry=SafetyEvent & {actorId:string;alertId?:string;caseId?:string;kind?:string;location?:string};
type Board={active:PublicAlert[];journal:Entry[]};
const invalid=(message:string):never=>{throw new Error(message)};
function text(value:unknown,max:number,min=0){
 if(typeof value!=='string'||value.trim().length<min||value.trim().length>max)throw Error('Check the length of the incident details.');
 return value.trim();
}
function record(input:unknown):Record<string,unknown>{
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Check the incident details.');
 return input as Record<string,unknown>;
}
function submission(user:Actor,value:unknown){
 const key=text(value,36,36);
 if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(key))throw Error('Invalid safety submission identity.');
 return createHash('sha256').update(JSON.stringify([user.id,property,key])).digest('hex').slice(0,32);
}
export function incidentTime(value:unknown):IncidentTime{
 const {precision,at}=record(value);
 if(precision==='unknown')return {precision};
 if(precision!=='exact'&&precision!=='estimated'||typeof at!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(at)||!Number.isFinite(Date.parse(at))||Date.parse(at)>Date.now())
  throw Error('Enter a valid incident time up to now, or choose unknown.');
 return {precision,at:new Date(at).toISOString()};
}
export function readIntake(value:unknown):Intake|undefined{
 // Clients already open at release can still file. Never backfill a missing clock.
 if(value===undefined)return undefined;
 const row=record(value),risk=row.risk;
 if(risk!=='yes'&&risk!=='no'&&risk!=='unsure'&&risk!=='unknown')throw Error('Check the immediate risk answer.');
 const happened=incidentTime(row.happened),received=incidentTime(row.received);
 if(happened.precision==='exact'&&received.precision==='exact'&&received.at&&happened.at&&received.at<happened.at)throw Error('Check the incident and first contact times.');
 const alertId=row.alertId?text(row.alertId,40,35):undefined;
 if(alertId&&!/^SA-[a-f0-9]{32}$/.test(alertId))throw Error('Check the original alert.');
 return {risk,happened,received,receivedBy:text(row.receivedBy,100),reportedBy:text(row.reportedBy,100),
  channel:text(row.channel,60),firstAction:text(row.firstAction,400),...(alertId?{alertId}:{})};
}

function roomLabel(roomId:unknown){
 const room=apapacho.rooms.find(r=>r.id===roomId);
 return room?'Room '+room.id.slice(5).padStart(2,'0'):'Location pending';
}
export const caseAlertKind=(row:GuestCase)=>alertKind({category:row.category,severity:row.severity,
 policyLevel:row.conduct?.policyLevel,risk:row.intake?.risk});
function entry(user:Actor,action:string,extra:Partial<Entry>={}):Entry{
 return {id:randomUUID(),actorId:user.id,by:user.displayName,at:new Date().toISOString(),action,...extra};
}
function active(value:unknown):PublicAlert[]{
 if(!Array.isArray(value))throw Error('Safety alerts unavailable. Contact management directly.');
 return value;
}
export async function activeAlerts(){
 const doc=await readSharedDocumentFields(scope,['active']);
 return doc?active(record(doc.state).active):[];
}
async function readBoard(){
 const doc=await getSharedDocument(scope);
 if(!doc)return {scope,expectedRevision:0,state:{active:[],journal:[]} as Board};
 const state=record(doc.state);
 if(!Array.isArray(state.journal))throw Error('Safety history unavailable. Contact management directly.');
 return {scope,expectedRevision:doc.revision,state:{active:active(state.active),journal:state.journal as Entry[]}};
}
async function change<T>(user:Actor,apply:(board:Board)=>{value:T,changed:boolean}){
 for(let attempt=0;attempt<5;attempt++){
  const {state,expectedRevision}=await readBoard();
  const result=apply(state);
  if(!result.changed||(await saveSharedDocument(scope,state,expectedRevision,user.displayName)).ok)return result.value;
 }
 throw Error('The safety response changed on another device. Refresh and retry.');
}
function addAlert(board:Board,user:Actor,id:string,kind:string,roomId:unknown,caseId?:string){
 const location=roomLabel(roomId);
 const logged=entry(user,'Alert raised',{alertId:id,kind,location,note:kind+' · '+location,caseId});
 const alert:PublicAlert={id,kind,raisedBy:user.displayName,raisedAt:logged.at,location,caseId};
 board.active.push(alert);
 board.journal.push(logged);
 return alert;
}
export function raiseAlert(user:Actor,body:Record<string,unknown>){
 const id='SA-'+submission(user,body.requestId),kind=alertKinds.find(k=>k===body.kind);
 if(!kind)throw Error('Choose a safety alert type.');
 return change(user,board=>{
  const prior=board.active.find(a=>a.id===id);
  if(prior)return {value:prior,changed:false};
  const previous=board.journal.find(e=>e.alertId===id&&e.action==='Alert raised');
  if(previous)return {value:{id,raisedBy:previous.by,raisedAt:previous.at,kind:previous.kind||kind,location:previous.location||'Location pending',resolved:true},changed:false};
  return {value:addAlert(board,user,id,kind,body.roomId),changed:true};
 });
}

/** Build only. The caller commits both revisions together with the guest case and any room hold. */
export async function prepareCaseAlert(row:GuestCase,user:Actor,creation:boolean){
 const write=await readBoard(),board=write.state;
 const early=creation?row.intake?.alertId:undefined;
 const kind=caseAlertKind(row);
 if(early){
  const origin=board.journal.find(e=>e.action==='Alert raised'&&e.alertId===early);
  if(!origin||origin.actorId!==user.id||board.journal.some(e=>e.alertId===early&&e.caseId&&e.caseId!==row.id))
   throw Error('The early alert could not be matched to this report. Confirm the original reporter and alert.');
  board.journal.push(entry(user,'Alert linked to report',{alertId:early,caseId:row.id}));
 }
 const prior=board.active.find(a=>a.caseId===row.id||early&&a.id===early);
 if(prior){
  prior.caseId=row.id;
  if(kind&&kind!=='Risk assessment')prior.kind=kind;
  if(row.roomId)prior.location=roomLabel(row.roomId);
  if(!creation)board.journal.push(entry(user,'Alert updated',{caseId:row.id,alertId:prior.id,note:prior.kind}));
 }else if(kind&&(!early||!board.journal.some(e=>e.alertId===early&&e.action==='Alert raised'&&e.kind===kind))){
  // Linking paperwork after the same response was completed must not page everyone twice.
  // A different risk or a formal reopening requires a fresh acknowledgment.
  addAlert(board,user,'SA-'+randomUUID().replaceAll('-',''),kind,row.roomId,row.id);
 }
 return write;
}
export function respond(user:Actor,id:string,action:'ack'|'resolve',note:unknown){
 return change(user,board=>{
  const target=board.active.find(a=>a.id===id)??invalid('The alert is no longer active. Refresh to see the response.');
  const link={caseId:target.caseId,alertId:id};
  if(action==='ack'){
   if(target.ack){
    if(board.journal.some(e=>e.alertId===id&&e.action==='Management acknowledged'&&e.actorId===user.id))return {value:target,changed:false};
    throw Error('Another manager has taken charge. Refresh for details.');
   }
   const logged=entry(user,'Management acknowledged',link);
   target.ack={by:logged.by,at:logged.at};
   board.journal.push(logged);
  }else{
   if(!target.ack)throw Error('A manager must take charge before resolving the alert.');
   board.journal.push(entry(user,'Alert resolved',{...link,note:text(note,1000,5)}));
   board.active=board.active.filter(a=>a.id!==id);
  }
  return {value:target,changed:true};
 });
}
const actions=['First contact','Incident time','Staff response','Manager notified','Emergency call','Help arrived','Handover'];
function history(board:Board,caseId:string):SafetyEvent[]{
 const ids=new Set(board.journal.filter(e=>e.caseId===caseId&&e.alertId).map(e=>e.alertId));
 return board.journal.filter(e=>e.caseId===caseId||e.alertId&&ids.has(e.alertId))
  .map(({id,action,by,at,note,when})=>({id,action,by,at,note,when}));
}
export async function timeline(caseId:string){return history((await readBoard()).state,caseId)}
export function logResponse(user:Actor,caseId:string,body:Record<string,unknown>){
 const action=actions.find(a=>a===body.event);
 if(!action)throw Error('Choose a response type.');
 const id=submission(user,body.requestId),note=text(body.note,1000,3),when=incidentTime(body.when);
 return change(user,board=>{
  const prior=board.journal.find(e=>e.id===id);
  if(prior&&(prior.caseId!==caseId||prior.action!==action||prior.note!==note||prior.when?.precision!==when.precision||prior.when?.at!==when.at))
   throw Error('This submission was saved with different details. Refresh to check the timeline.');
  if(!prior)board.journal.push(entry(user,action,{caseId,id,note,when}));
  return {value:history(board,caseId),changed:!prior};
 });
}
