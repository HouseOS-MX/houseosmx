import {createHash} from 'node:crypto';
import {hasPermission,type AccessProfile,type Permission} from '@/config/access/permissions';
import type {MaintenanceTicket,RosterPerson,ToolsState} from '@/domain/tools';
import {explicitPersonForAuthUser} from '@/domain/person-auth-binding';
import {nextMaintenanceStep,parseMaintenanceStepCommand,type MaintenanceStepCommand,type MaintenanceStep,type MaintenanceWorkSteps} from '@/domain/maintenance-steps';
import {authorizeDataAccess} from './data-access';
import {getSharedDocument,saveSharedDocument} from './house-store';
import {maintenanceReadPermissions,projectToolsState,toolsActorScope} from './scoped-tools-access';
import {appendAuditLedger} from './audit-ledger';

type Actor={id:string;displayName:string;userCode?:string};
export class MaintenanceStepError extends Error{constructor(message:string,readonly status=409){super(message);}}
const fail=(status:number,error:string)=>Response.json({ok:false,error},{status,headers:{'cache-control':'no-store'}});
const fingerprint=(command:MaintenanceStepCommand)=>createHash('sha256').update(JSON.stringify(command)).digest('hex');
function workFor(ticket:MaintenanceTicket):MaintenanceWorkSteps{
 const work=ticket.workSteps;if(!work)return{revision:0,steps:[],history:[]};
 if(!Number.isSafeInteger(work.revision)||work.revision<0||!Array.isArray(work.steps)||!Array.isArray(work.history)||work.revision!==work.history.length||new Set(work.steps.map(s=>s.id)).size!==work.steps.length||work.steps.some(s=>!s.id||!s.action||!s.personId||!['PENDING','IN_PROGRESS','BLOCKED','COMPLETED'].includes(s.status)))throw new MaintenanceStepError('Saved repair-step history is unavailable or inconsistent. Nothing was reset.',503);
 return work;
}
/** Builds only an additive ticket-local change; never changes the repair, money or bathroom lifecycle. */
export function transitionMaintenanceStep(ticket:MaintenanceTicket,people:RosterPerson[],profile:AccessProfile,actor:Actor,command:MaintenanceStepCommand,at:string){
 const work=workFor(ticket),hash=fingerprint(command),receipt=work.history.find(r=>r.id===command.operationId);
 if(receipt){if(receipt.actorUserId!==actor.id||receipt.fingerprint!==hash)throw new MaintenanceStepError('This save identifier belongs to a different action.',409);return{ticket,recovered:true};}
 if(ticket.ownerClosure)throw new MaintenanceStepError('This ticket was closed by the Owner. Its step history is read-only.');
 if(!['OPEN','DIAGNOSING','ASSIGNED'].includes(ticket.status))throw new MaintenanceStepError('Repair steps are locked after submission. Use the existing authorized repair reopen workflow first.');
 if(command.expectedRevision!==work.revision)throw new MaintenanceStepError('Repair steps changed. Refresh and review the current owner and order before trying again.');
 const need=(permission:Permission)=>{if(!hasPermission(profile,permission))throw new MaintenanceStepError(`Permission required: ${permission}.`,403);};
 const person=explicitPersonForAuthUser(people,actor.id,actor.userCode);
 const selected=work.steps.find(s=>s.id===command.stepId),index=selected?work.steps.indexOf(selected):-1;
 let next:MaintenanceStep;
 if(command.type==='ADD'||command.type==='EDIT'){
  need('MAINTENANCE_ASSIGN');const assignee=people.find(p=>p.id===command.personId&&p.active);
  if(!assignee||!command.action?.trim())throw new MaintenanceStepError('Choose an active canonical Person and a clear action.',400);
  if(command.type==='ADD'){
   if(work.steps.length>=50)throw new MaintenanceStepError('This ticket already has 50 repair steps. No step was added.',400);
   next={id:'step-'+command.operationId,action:command.action.trim(),personId:assignee.id,personName:assignee.name,status:'PENDING'};
  }else{
   if(!selected||selected.status==='COMPLETED')throw new MaintenanceStepError('A completed step must be explicitly reopened before changing its action or owner.');
   if(!command.note?.trim())throw new MaintenanceStepError('Record why the step or its owner is changing.',400);
   next={...selected,action:command.action.trim(),personId:assignee.id,personName:assignee.name,status:'PENDING',note:command.note.trim()};
  }
 }else{
  if(!selected)throw new MaintenanceStepError('Repair step not found.',404);
  if(command.type==='REOPEN'){
   need('MAINTENANCE_REOPEN');if(selected.status!=='COMPLETED')throw new MaintenanceStepError('Only a completed step can be reopened.');
   if(work.steps.slice(index+1).some(s=>s.status!=='PENDING'))throw new MaintenanceStepError('Later work has progressed. Reopen later completed steps first; history will be preserved.');
   if(!command.note?.trim())throw new MaintenanceStepError('Record why this step is being reopened.',400);
   next={...selected,status:'PENDING',note:command.note.trim()};
  }else{
   need(command.type==='START'?'MAINTENANCE_ACCEPT':command.type==='COMPLETE'?'MAINTENANCE_COMPLETE':'MAINTENANCE_UPDATE');
   if(!person||person.id!==selected.personId)throw new MaintenanceStepError('Only the explicitly linked current step owner can record this work.',403);
   if(nextMaintenanceStep(work)?.id!==selected.id)throw new MaintenanceStepError('Finish the preceding step before starting or completing this step.');
   if(command.type==='START'){
    if(selected.status!=='PENDING')throw new MaintenanceStepError('Only a pending step can be started.');
    next={...selected,status:'IN_PROGRESS'};
   }else{
    if(!command.note?.trim())throw new MaintenanceStepError(command.type==='BLOCK'?'Explain what is blocking this step.':'Record what was completed before handing over.',400);
    next={...selected,status:command.type==='BLOCK'?'BLOCKED':'COMPLETED',note:command.note.trim()};
   }
  }
 }
 const steps=command.type==='ADD'?[...work.steps,next]:work.steps.map(s=>s.id===next.id?next:s);
 const history=[...work.history,{id:command.operationId,fingerprint:hash,at,actorUserId:actor.id,...(person?{actorPersonId:person.id}:{}),actorName:actor.displayName,type:command.type,stepId:next.id,before:selected??null,after:next}];
 return{ticket:{...ticket,workSteps:{revision:work.revision+1,steps,history}},recovered:false};
}

export async function saveMaintenanceStep(ticketId:string,input:unknown){
 let command:MaintenanceStepCommand;
 try{if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['operationId','expectedRevision','type','stepId','action','personId','note'].includes(k)))throw Error('Invalid repair-step request.');command=parseMaintenanceStepCommand(input as MaintenanceStepCommand);}catch(error){return fail(400,error instanceof Error?error.message:'Invalid repair-step request.');}
 for(let attempt=0;attempt<3;attempt++){
  const access=await authorizeDataAccess(maintenanceReadPermissions);if('response' in access)return access.response;
  const {user,profile}=access,doc=await getSharedDocument('tools'),state=doc?.state as ToolsState|undefined;
  if(!state||!Array.isArray(state.maintenanceTickets)||!Array.isArray(state.people))return fail(503,'Canonical Maintenance is unavailable. Nothing was saved.');
  const ticket=state.maintenanceTickets.find(t=>t.id===ticketId);
  if(!ticket||!toolsActorScope(state,profile,user).maintenance(ticket as unknown as Record<string,unknown>))return fail(404,'Maintenance ticket is unavailable to this account.');
  let change:ReturnType<typeof transitionMaintenanceStep>;
  try{change=transitionMaintenanceStep(ticket,state.people,profile,user,command,new Date().toISOString());}catch(error){if(error instanceof MaintenanceStepError)return fail(error.status,error.message);throw error;}
  const envelope=(document:NonNullable<typeof doc>,recovered:boolean,auditWarning?:string)=>Response.json({ok:true,scope:'tools',revision:document.revision,state:projectToolsState(document.state,profile,user),updatedAt:document.updatedAt,updatedBy:document.updatedBy,recovered,auditWarning},{headers:{'cache-control':'no-store'}});
  if(change.recovered)return envelope(doc!,true,'Saved ticket receipt recovered. Central audit confirmation is not established by this retry; check step history rather than repeating as a new action.');
  const next={...state,maintenanceTickets:state.maintenanceTickets.map(t=>t.id===ticketId?change.ticket:t)};
  const saved=await saveSharedDocument('tools',next,doc!.revision,user.displayName,(before,_submitted,attributed)=>{
   const previous=before as ToolsState,stamped=attributed as ToolsState;
   return{...previous,maintenanceTickets:previous.maintenanceTickets.map(t=>t.id===ticketId?{...stamped.maintenanceTickets.find(t=>t.id===ticketId)!,workSteps:change.ticket.workSteps}:t)};
  });
  if(!saved.ok)continue;
  let auditWarning:string|undefined;
  try{await appendAuditLedger({actor:user.displayName,action:'MAINTENANCE_STEP_'+command.type,scope:'tools',target:ticketId,changedKeys:['maintenanceTickets.workSteps'],source:'HOUSE_OS',beforeRevision:doc!.revision,afterRevision:saved.document.revision,details:{operationId:command.operationId,stepId:change.ticket.workSteps!.history.at(-1)!.stepId,meaning:'WORK_PROGRESS_ONLY_NOT_SPENDING_OR_REPAIR_VERIFICATION'}});}catch{auditWarning='Step saved with its ticket history; the central audit ledger is unavailable. Do not repeat the action. Ask management to review the ticket receipt.';}
  return envelope(saved.document,false,auditWarning);
 }
 return fail(409,'Maintenance changed while saving. Refresh and retry the same action explicitly; no concurrent work was overwritten.');
}
