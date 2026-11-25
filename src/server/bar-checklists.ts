import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {operatingDateFor} from '@/domain/operating-day';
import {BAR_CHECKLIST_PROPERTY,BarChecklistError,isBarChecklistDate,parseBarChecklistCommand,readBarChecklistDay,type BarChecklistCommand,type BarChecklistDay,type BarChecklistSnapshot} from '@/domain/bar-checklists';
import {authorizeDataAccess} from './data-access';
import {getSharedDocumentRaw,saveSharedDocument,type SharedDocument} from './house-store';
import {appendAuditLedger} from './audit-ledger';

const scopeFor=(date:string)=>`bar-checklists:${BAR_CHECKLIST_PROPERTY}:${date}`;
const fail=(status:number,error:string)=>Response.json({ok:false,error},{status,headers:{'cache-control':'no-store'}});
function readDay(document:SharedDocument|null,date:string):BarChecklistDay{
 if(!document)return {version:1,propertyId:BAR_CHECKLIST_PROPERTY,date,history:[]};
 if(document.scope!==scopeFor(date)||!Number.isSafeInteger(document.revision)||document.revision<1)throw new BarChecklistError('Saved checklist receipt is unavailable.',503);
 const day=readBarChecklistDay(document.state,date);
 if(day.history.length!==document.revision||day.history.some((row,index)=>row.requestedRevision!==index))throw new BarChecklistError('Saved checklist history is inconsistent. Nothing was reset.',503);
 return day;
}
function envelope(document:SharedDocument|null,date:string,operatingDate:string,warning?:string){
 const day=readDay(document,date),data:BarChecklistSnapshot={version:1,date,operatingDate,revision:document?.revision||0,completions:day.history.map(({phase,itemId,operationId,completedAt,completedBy})=>({phase,itemId,operationId,completedAt,completedBy}))};
 return Response.json({ok:true,data,...(warning?{warning}:{})},{headers:{'cache-control':'no-store'}});
}
async function access(write=false){
 const result=await authorizeDataAccess(['BAR_VIEW']);if('response' in result)return result;
 if(!hasPropertyAccess(result.profile,BAR_CHECKLIST_PROPERTY)||!hasPermission(result.profile,'BAR_VIEW')||write&&!hasPermission(result.profile,'BAR_CHECKLIST_EXECUTE'))return{response:fail(403,'Bar checklist access to Apapacho is required.')};
 return result;
}

/** Read only, including a day with no document. Never rolls over House or creates checklist tasks. */
export async function readBarChecklist(request:Request){
 const auth=await access();if('response' in auth)return auth.response;
 const url=new URL(request.url);if([...url.searchParams.keys()].some(k=>k!=='date')||url.searchParams.getAll('date').length>1)return fail(400,'Choose one operating date.');
 const current=operatingDateFor(),date=url.searchParams.get('date')??current;
 if(!isBarChecklistDate(date)||date>current)return fail(400,'Choose a valid current or past operating day.');
 return envelope(await getSharedDocumentRaw(scopeFor(date)),date,current);
}

/** One explicit completion, one canonical revision-checked save. No other operational consequence. */
export async function completeBarChecklist(request:Request){
 const auth=await access(true);if('response' in auth)return auth.response;
 if(new URL(request.url).search)return fail(400,'Checklist completions do not accept query parameters.');
 const text=await request.text();if(Buffer.byteLength(text)>2000)return fail(413,'Checklist completion is too large.');
 let command:BarChecklistCommand;try{command=parseBarChecklistCommand(JSON.parse(text));}catch(error){return fail(400,error instanceof BarChecklistError?error.message:'Invalid checklist completion. Nothing was saved.');}
 const before=await getSharedDocumentRaw(scopeFor(command.date)),day=readDay(before,command.date),prior=day.history.find(row=>row.operationId===command.operationId),current=operatingDateFor();
 if(prior){
  if(prior.actorUserId!==auth.user.id||prior.phase!==command.phase||prior.itemId!==command.itemId||prior.requestedRevision!==command.expectedRevision)return fail(409,'That save identifier belongs to another action. Refresh the saved list.');
  return envelope(before,command.date,current);
 }
 if(command.date!==current)return fail(409,'The operating day changed or is read only. Refresh before completing work.');
 if((before?.revision||0)!==command.expectedRevision)return fail(409,'The checklist changed. Refresh the saved list before recording more work.');
 if(day.history.some(row=>row.phase===command.phase&&row.itemId===command.itemId))return fail(409,'This task is already completed. Refresh to see the saved record.');
 const next:BarChecklistDay={...day,history:[...day.history,{phase:command.phase,itemId:command.itemId,operationId:command.operationId,requestedRevision:command.expectedRevision,completedAt:new Date().toISOString(),completedBy:auth.user.displayName,actorUserId:auth.user.id,actorRole:auth.user.role}]};
 const saved=await saveSharedDocument(scopeFor(command.date),next,command.expectedRevision,auth.user.displayName);
 if(!saved.ok)return fail(409,'The checklist changed while saving. Refresh the saved list; no concurrent work was overwritten.');
 if(saved.document.scope!==scopeFor(command.date)||saved.document.revision!==command.expectedRevision+1||JSON.stringify(readDay(saved.document,command.date))!==JSON.stringify(next))throw new BarChecklistError('Completion receipt is unconfirmed. Refresh the saved list before retrying.',503);
 let warning:string|undefined;
 try{await appendAuditLedger({actor:auth.user.displayName,action:'BAR_CHECKLIST_COMPLETED',scope:scopeFor(command.date),target:command.phase+':'+command.itemId,changedKeys:['history'],source:'HOUSE_OS',beforeRevision:command.expectedRevision,afterRevision:saved.document.revision,details:{operationId:command.operationId,meaning:'REPORTED_COMPLETION_ONLY',actorUserId:auth.user.id}});}catch{warning='Completion saved with its dated history. The central audit ledger is unavailable; do not repeat the task.';}
 return envelope(saved.document,command.date,operatingDateFor(),warning);
}
