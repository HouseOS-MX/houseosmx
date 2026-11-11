import type {GuestCase} from './types';
import type {CloudbedsWorkItem,CloudbedsWorkState} from './cloudbeds-work';

export type CleaningObstructionReason='GUEST_BELONGINGS'|'OTHER';
export type CleaningObstruction={
 propertyId:string;workId:string;requirementId:string;sourceRef?:string;operatingDate:string;unitId:string;houseRoomId?:string;bedNumber?:number|null;
 reason:CleaningObstructionReason;version:number;
 history:{operationId:string;action:'REPORT'|'CLEAR_STARTED'|'CLEAR';actorId:string;actorName:string;at:string;note:string;workBeforeClear?:Record<string,unknown>;sourceProof?:Record<string,string>}[];
};
export type CleaningObstructionView={
 id:string;workId:string;requirementId:string;date:string;unitId:string;location:string;
 reason:CleaningObstructionReason;note:string;status:'OPEN'|'CLEARED';version:number;
 reportedAt:string;reportedBy:string;clearedAt?:string;clearedBy?:string;clearanceNote?:string;
};
export const cleaningObstructionReason=(reason:CleaningObstructionReason)=>reason==='GUEST_BELONGINGS'?'Guest belongings on bed':'Other obstruction';
export function cleaningObstructionViews(cases:readonly GuestCase[]):CleaningObstructionView[]{
 return cases.filter(c=>c.cleaningObstruction).map(c=>{
  const o=c.cleaningObstruction!,first=o.history[0],last=o.history.at(-1);
  return{id:c.id,workId:o.workId,requirementId:o.requirementId,date:o.operatingDate,unitId:o.unitId,location:c.location||'Unit unavailable',reason:o.reason,note:c.detail,status:c.status==='RESOLVED'?'CLEARED':'OPEN',version:o.version,reportedAt:first?.at||c.time,reportedBy:first?.actorName||'Unavailable',...(last?.action==='CLEAR'?{clearedAt:last.at,clearedBy:last.actorName,clearanceNote:last.note}:{})};
 });
}
export function assertObstructionUnit(item:CloudbedsWorkItem,date:string,unitId?:string){
 if(!item.roomID||!item.houseRoomId||!['EXACT_ID','EXACT_LABEL'].includes(item.mappingConfidence||'')||item.units!==1)throw Error('An exact mapped physical turnover unit is required.');
 if(item.kind!=='TURNOVER'||item.ownerFunction!=='Cleaning'||!date)throw Error('An active dated Cleaning turnover is required.');
 if(unitId&&item.roomID!==unitId)throw Error('The physical unit changed. Refresh before acting.');
}
export function createCleaningObstruction(input:{id:string;item:CloudbedsWorkItem;date:string;propertyId:string;requirementId:string;sourceRef?:string;reason:CleaningObstructionReason;note:string;operationId:string;actor:{id:string;name:string};at:string}):GuestCase{
 const {item,actor}=input;assertObstructionUnit(item,input.date);
 if(!['GUEST_BELONGINGS','OTHER'].includes(input.reason)||input.reason==='OTHER'&&input.note.trim().length<4)throw Error('Describe the obstruction before reporting.');
 if(input.note.length>2000||!input.operationId||input.operationId.length>100)throw Error('Invalid obstruction report.');
 const detail=input.note.trim()||cleaningObstructionReason(input.reason);
 return{id:input.id,time:input.at,guest:'Cleaning obstruction',category:'Cleaning obstruction',severity:'medium',detail,guestOwner:'Front Desk',opsOwner:'Front Desk',status:'OPEN',reservationID:item.reservationID,roomId:item.houseRoomId!,location:[item.houseRoomNumber?'Room '+item.houseRoomNumber:item.roomName,item.bedNumber?'Bed '+item.bedNumber:''].filter(Boolean).join(' · '),blockedUnitIds:[item.roomID!],followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN',cleaningObstruction:{propertyId:input.propertyId,workId:item.id,requirementId:input.requirementId,sourceRef:input.sourceRef||item.id,houseRoomId:item.houseRoomId!,bedNumber:item.bedNumber,operatingDate:input.date,unitId:item.roomID!,reason:input.reason,version:1,history:[{operationId:input.operationId,action:'REPORT',actorId:actor.id,actorName:actor.name,at:input.at,note:detail}]}};
}
export function clearCleaningObstruction(row:GuestCase,input:{expectedVersion:number;operationId:string;note:string;actor:{id:string;name:string};at:string;workBeforeClear?:Record<string,unknown>;sourceProof?:Record<string,string>}){
 const o=row.cleaningObstruction;if(!o)throw Error('Not a Cleaning obstruction.');
 if(input.note.trim().length<5||input.note.length>2000||!input.operationId||input.operationId.length>100)throw Error('Record the physical investigation and clearance.');
 const replay=o.history.find(h=>h.operationId===input.operationId);
 if(replay){if(replay.action!=='CLEAR'||replay.actorId!==input.actor.id||replay.note!==input.note.trim())throw Error('Operation ID belongs to another action.');return row;}
 if(row.status==='RESOLVED'||o.version!==input.expectedVersion)throw Error('Obstruction changed. Refresh and review before clearing.');
 return{...row,status:'RESOLVED' as const,cleaningObstruction:{...o,version:o.version+1,history:[...o.history,{operationId:input.operationId,action:'CLEAR' as const,actorId:input.actor.id,actorName:input.actor.name,at:input.at,note:input.note.trim(),...(input.workBeforeClear?{workBeforeClear:input.workBeforeClear}:{}),...(input.sourceProof?{sourceProof:input.sourceProof}:{})}]}};
}


/** Parallel saved House/work reads must not resurrect pre-clear verification. No records are changed. */
export function workAfterCleaningClearance(items:readonly CloudbedsWorkItem[],work:Record<string,CloudbedsWorkState>,views:readonly CleaningObstructionView[]){
 const result={...work};
 for(const item of items){
  const clear=views.filter(v=>v.unitId===item.roomID&&v.status==='CLEARED').reduce((latest,v)=>Math.max(latest,Date.parse(v.clearedAt||'')||0),0),saved=work[item.id];
  if(!clear||!saved||saved.status==='OPEN')continue;
  const changed=Date.parse(saved.updatedAt||'');
  if(!Number.isFinite(changed)||changed<=clear)result[item.id]={...saved,status:'OPEN',acceptance:undefined,verifier:undefined,rejectionReason:undefined};
 }
 return result;
}
