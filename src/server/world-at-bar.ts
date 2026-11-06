import {createHash} from 'node:crypto';
import {commitWorldBarDocument,getSharedDocumentRaw,readWorldBarEventRows,type WorldBarEventRow} from './house-store';
import {decodeWorldBarState,parseWorldBarCommand,prepareWorldBar,projectWorldBar,worldBarParts,worldBarScope,WorldBarError,type WorldBarActor,type WorldBarCommand,type WorldBarEvent,worldBarWindow} from '@/domain/world-at-bar';

export const worldBarProperty=()=>process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
const idFor=(property:string,actor:string,requestId:string)=>{const h=createHash('sha256').update([property,actor,requestId].join('\0')).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20,32)}`;};
export function worldBarReceiptId(property:string,actor:string,requestId:string){return idFor(property,actor,requestId);}
async function document(property:string){const doc=await getSharedDocumentRaw(worldBarScope(property));if(!doc&&(await readWorldBarEventRows(property,{limit:1})).length)throw new WorldBarError('The game projection is missing but history exists. Recording is paused; history was not replaced.',503);return doc;}
export async function readWorldBar(property:string,actor:WorldBarActor){const doc=await document(property);return projectWorldBar(doc?decodeWorldBarState(doc.state):null,doc?.revision??0,actor,new Date().toISOString());}
export async function changeWorldBar(property:string,input:unknown,authorize:()=>Promise<WorldBarActor>){
 let actor=await authorize();const command=parseWorldBarCommand(input);
 for(let attempt=0;attempt<8;attempt++){
  // Recheck canonical session/property authority on retries, not a cached role supplied by a browser.
  if(attempt)actor=await authorize();if(command.expectedActorId!==actor.id)throw new WorldBarError('The signed-in account changed. Discard the earlier pending action before recording.',409);
  const id=idFor(property,actor.id,command.requestId),hash=createHash('sha256').update(JSON.stringify(command)).digest('hex');
  const [rows,doc]=await Promise.all([readWorldBarEventRows(property,{id,limit:1}),document(property)]),existing=rows[0];
  if(existing){
   if(existing.payload_json.commandHash!==hash)throw new WorldBarError('This action ID already belongs to a different command.',409);
   const view=doc&&doc.revision>=Number(existing.payload_json.revision)?projectWorldBar(decodeWorldBarState(doc.state),doc.revision,actor,new Date().toISOString()):await readWorldBar(property,actor);
   if(view.revision<Number(existing.payload_json.revision))throw new WorldBarError('The saved receipt is newer than the available game. Retry the same action.',503);
   return {...view,receipt:{id,requestId:command.requestId,action:existing.payload_json.action,gameId:existing.payload_json.gameId,at:existing.occurred_at},replayed:true};
  }
  const at=new Date().toISOString(),next=prepareWorldBar(doc?decodeWorldBarState(doc.state):null,command,actor,at,id,hash,(doc?.revision??0)+1);
  const audit={id,occurredAt:at,propertyId:property,eventType:`WORLD_BAR_${command.action}`,source:'HOUSE_OS_MANUAL_GAME',entityType:'WORLD_AT_BAR',entityId:next.event.gameId,actor:actor.name,payload:next.event as unknown as Record<string,unknown>};
  // Do not retry an ambiguous transport error. The caller retains the same request ID.
  const result=await commitWorldBarDocument(property,next.state,doc?.revision??0,audit);
  if(!result.ok)continue;
  const receipt=(await readWorldBarEventRows(property,{id,limit:1}))[0];
  if(!receipt||receipt.payload_json.commandHash!==hash)throw new WorldBarError('Save outcome is unconfirmed. Retry this same action ID to check its receipt.',503);
  // The existing atomic RPC returns its committed revision. Do not reread the
  // full game after every tap; still independently verify the durable receipt.
  const committed=result.documents?.find(row=>row.scope===worldBarScope(property)&&row.revision===(doc?.revision??0)+1);
  const view=committed?projectWorldBar(decodeWorldBarState(committed.state),committed.revision,actor,new Date().toISOString()):await readWorldBar(property,actor);
  if(view.revision<Number(receipt.payload_json.revision))throw new WorldBarError('The saved receipt is newer than the available game. Retry the same action.',503);
  return {...view,receipt:{id,requestId:command.requestId,action:command.action,gameId:next.event.gameId,at:receipt.occurred_at},replayed:false};
 }
 throw new WorldBarError('The shared game is busy. This action is not confirmed; retry the same action.',409);
}
export async function worldBarActivity(property:string,window:ReturnType<typeof worldBarWindow>){
 const doc=await document(property),revision=doc?.revision??0,rows:WorldBarEventRow[]=[];let after:string|undefined;
 for(let page=0;page<21;page++){
  const batch=await readWorldBarEventRows(property,{from:window.from,to:window.to,after,limit:1000});rows.push(...batch);if(rows.length>20000)throw new WorldBarError('This activity window exceeds the safe report bound. Choose a shorter window.',503);
  if(batch.length<1000)break;after=batch.at(-1)!.id;if(page===20)throw new WorldBarError('Activity history is incomplete. Nothing is reported as zero.',503);
 }
 const events=rows.filter(r=>Number(r.payload_json.revision)<=revision).map(r=>({...r,event:r.payload_json as unknown as WorldBarEvent}));
 const reversed=new Set(events.filter(r=>r.event.action==='UNDO').map(r=>r.event.entryId)),adds=events.filter(r=>r.event.action==='ADD'),active=adds.filter(r=>!reversed.has(r.id)),opens=events.filter(r=>r.event.action==='OPEN');
 const operators=new Map<string,{id:string;name:string;recorded:number;drinks:number;opened:number;first:string|null;last:string|null}>();
 for(const r of [...events].sort((a,b)=>a.occurred_at.localeCompare(b.occurred_at)||a.id.localeCompare(b.id))){const e=r.event;if(!operators.has(e.actorUserId))operators.set(e.actorUserId,{id:e.actorUserId,name:e.actorName,recorded:0,drinks:0,opened:0,first:null,last:null});const op=operators.get(e.actorUserId)!;op.name=e.actorName;if(e.action==='OPEN')op.opened++;if(e.action==='ADD'){op.recorded++;op.first??=r.occurred_at;op.last=r.occurred_at;if(!reversed.has(r.id))op.drinks++;}}
 const countries:Record<string,number>={},hours:Record<string,number>={};for(const r of active){countries[r.event.country!]=(countries[r.event.country!]||0)+1;const p=worldBarParts(r.event.effectiveAt),label=`${p.date} ${p.hour}`;hours[label]=(hours[label]||0)+1;}
 return {window,revision,asOf:new Date().toISOString(),status:adds.length?'ACTIVELY_RECORDED':opens.length?'OPENED_WITHOUT_ENTRIES':'NO_RECORDED_ACTIVITY',total:active.length,recorded:adds.length,reversed:adds.length-active.length,contributingOperators:[...operators.values()].filter(o=>o.drinks>0).length,opened:opens.length,first:adds.map(r=>r.occurred_at).sort()[0]??null,last:adds.map(r=>r.occurred_at).sort().at(-1)??null,operators:[...operators.values()].sort((a,b)=>b.drinks-a.drinks||a.name.localeCompare(b.name)),countries,hours};
}
