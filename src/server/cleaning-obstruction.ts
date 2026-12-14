import {cloudbedsServiceHold} from '@/domain/room-physical-state';
import {isDeepStrictEqual} from 'node:util';
import {randomUUID,createHash} from 'node:crypto';
import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {createCleaningObstruction,clearCleaningObstruction,assertObstructionUnit,cleaningObstructionViews,type CleaningObstructionReason} from '@/domain/cleaning-obstruction';
import {cloudbedsWorkScope,cloudbedsRequirementSourceRef,normalizeCloudbedsWorkRecord} from '@/domain/cloudbeds-work';
import {explicitPersonForAuthUser} from '@/domain/person-auth-binding';
import {lateCheckoutScope} from '@/domain/late-checkout';
import {roomMovesForOperatingDate} from '@/domain/room-move';
import {mapCloudbedsUnit} from '@/config/integrations/cloudbeds-apapacho';
import {activeRequirement} from '@/domain/requirement';
import {applyRequirementLifecycle} from '@/domain/requirement-lifecycle';
import type {RuntimeState,GuestCase} from '@/domain/types';
import type {ToolsState} from '@/domain/tools';
import {getSharedDocument,saveSharedDocument,type StoredUser} from './house-store';
import {readCanonicalData} from './canonical-data';
import type {CloudbedsTodaySnapshot} from './cloudbeds';
import {buildCloudbedsOperationsQueue} from './cloudbeds-operations';
import {getCloudbedsRoomMoveLedger} from './room-move-store';
import {getCurrentRequirementPopulation} from './current-requirement-demand';
import {listRequirementLifecycleControls} from './requirement-lifecycle-store';
import {CLEANING_RECEIPT_MAX_BYTES} from '@/domain/cleaning-obstruction-receipt';
import {appendOperationalEvent,listOperationalEvents,getRequirementById} from './binding-store';

const PROPERTY='8335835769864192';
export type ObstructionCommand={action:'REPORT'|'CLEAR';date:string;workId:string;operationId:string;reason?:CleaningObstructionReason;note:string;caseId?:string;expectedVersion?:number;};
const failure=(message:string,status=409,committed=false)=>Response.json({ok:false,error:message,committed},{status,headers:{'cache-control':'no-store'}});
function receiptResponse(row:GuestCase,revision:number,auditId:string,duplicate=false){
 const body={ok:true,...(duplicate?{duplicate:true}:{committed:true}),propertyId:PROPERTY,auditId,houseRevision:revision,obstruction:cleaningObstructionViews([row])[0]},json=JSON.stringify(body);
 if(Buffer.byteLength(json)>CLEANING_RECEIPT_MAX_BYTES)return failure('Action was saved but its receipt exceeds the safe response limit. Review canonical saved state before any explicit retry.',503,true);
 return new Response(json,{headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
}
async function confirmAudit(row:GuestCase,operationId:string,user:StoredUser){
 const o=row.cleaningObstruction!,h=o.history.find(h=>h.operationId===operationId)||o.history[0];
 const hex=createHash('sha256').update(row.id+':'+h.operationId).digest('hex').slice(0,32),id=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
 const find=async()=>(await listOperationalEvents({requirementId:o.requirementId,entityType:'GUEST_CASE',entityId:row.id,limit:20})).find(e=>e.id===id&&e.sourceRef===o.workId);
 if(await find())return id;
 if(h.actorId!==user.id)throw Error('The saved issue audit is unconfirmed; original reporter confirmation is required.');
 try{await appendOperationalEvent({id,occurredAt:h.at,propertyId:o.propertyId,eventType:h.action==='REPORT'?'TURNOVER_OBSTRUCTION_REPORTED':'TURNOVER_OBSTRUCTION_CLEARED',source:'HOUSE_OS',sourceRef:o.workId,entityType:'GUEST_CASE',entityId:row.id,requirementId:o.requirementId,actor:user.displayName,correlationId:h.operationId,payload:{caseId:row.id,workId:o.workId,unitId:o.unitId,operatingDate:o.operatingDate,requirementId:o.requirementId,action:h.action,note:h.note,workBeforeClear:h.workBeforeClear||null,sourceProof:h.sourceProof||null,meaning:'PHYSICAL_OBSTRUCTION_ONLY_NOT_CHECKOUT_OR_READY'}});}catch(error){if(!await find())throw error;}
 if(!await find())throw Error('Saved obstruction audit could not be independently confirmed.');return id;
}
function assertReleased(c:Awaited<ReturnType<typeof context>>,unitId:string){
 if(c.item)assertObstructionUnit(c.item,c.queue.date,unitId);
 const units=c.today.data.housekeeping.filter(u=>u.roomID===unitId);
 const stillOccupied=c.today.data.inHouse.some(s=>['checked_in','in_house','inhouse'].includes(s.status.toLowerCase().replaceAll('-','_').replaceAll(' ','_'))&&s.assignedRooms.some(u=>u.roomID===unitId));
 if(units.length!==1||units[0].roomOccupied!==false||units[0].roomBlocked!==false||units[0].occupancyState==='INCOMPLETE'||units[0].occupancyBasis==='CONTRADICTORY'||stillOccupied||c.item?.roomOccupied===true||c.item?.roomBlocked===true||c.item?.workReleased===false||cloudbedsServiceHold(units[0],c.today.data.property?.id))throw Error('The unit is occupied, held or its physical release is unconfirmed. Reconcile the source first.');
}
/** Saved-source reads only. No producer, enrichment, roster scan or upstream client. */
async function context(command:ObstructionCommand){
 const [today,house,toolsDoc,workDoc,controls,ledger]=await Promise.all([
  readCanonicalData<CloudbedsTodaySnapshot>('pms-today',PROPERTY),getSharedDocument('house'),getSharedDocument('tools'),getSharedDocument(cloudbedsWorkScope(command.date)),listRequirementLifecycleControls(),getCloudbedsRoomMoveLedger(),
 ]);
 if(!today||today.data.property?.id!==PROPERTY||!Number.isFinite(today.sync.ageMs)||today.sync.ageMs>5*60_000||today.sync.ageMs<0||!today.data.counts?.housekeepingAvailable)throw Error('Fresh current saved Cloudbeds physical source is unavailable. No release was inferred.');
 const runtime=house?.state as RuntimeState|undefined,tools=(toolsDoc?.state||{}) as Partial<ToolsState>;
 if(!runtime||runtime.operatingDate!==today.data.date||!Array.isArray(runtime.guestCases)||command.date>today.data.date||command.action==='REPORT'&&command.date!==today.data.date)throw Error('Current dated House state is unavailable.');
 const [late,currentWorkDoc]=await Promise.all([getSharedDocument(lateCheckoutScope(today.data.date)),today.data.date===command.date?Promise.resolve(workDoc):getSharedDocument(cloudbedsWorkScope(today.data.date))]);
 const queue={...buildCloudbedsOperationsQueue(today.data,{lateCheckoutState:late?.state,roomMoves:roomMovesForOperatingDate(ledger,today.data.date),sourceConfirmation:{at:today.sync.syncedAt,current:today.sync.freshness==='LIVE'}}),sourceFreshness:'LIVE'};
 const linked=command.action==='CLEAR'?runtime.guestCases.find(g=>g.id===command.caseId)?.cleaningObstruction:undefined;
 const matches=queue.turnover.filter(i=>command.action==='REPORT'?i.id===command.workId:i.roomID===linked?.unitId);
 if(matches.length>1||command.action==='REPORT'&&matches.length!==1)throw Error('Exact-unit turnover identity is unavailable.');
 const item=matches[0]||null;
 if(item)assertObstructionUnit(item,today.data.date);
 let currentRequirement=null;
 if(item){
  const ref=cloudbedsRequirementSourceRef(item);
  const population=await getCurrentRequirementPopulation({sourceRefs:[ref],runtime,tools,queue,today,controls,workDocument:currentWorkDoc});
  currentRequirement=population.current.find(r=>r.source==='CLOUDBEDS'&&r.sourceRef===ref&&!r.policy.creationIssue)
   ||population.selectedTurnoverActions?.find(r=>r.sourceRef===ref)||null;
  if(!population.sourceEstablished||!currentRequirement||!activeRequirement(applyRequirementLifecycle(currentRequirement,population.controls[currentRequirement.id]||null))||!population.retainedRequirements.some(r=>r.id===currentRequirement!.id))throw Error('Current canonical turnover backing is unavailable.');
 }
 const requirement=linked?await getRequirementById(linked.requirementId):currentRequirement;
 if(!requirement||requirement.propertyId!==PROPERTY||requirement.source!=='CLOUDBEDS'||linked&&requirement.sourceRef!==(linked.sourceRef||linked.workId))throw Error('The original retained turnover identity is unavailable.');
 if(linked){
  const units=today.data.housekeeping.filter(u=>u.roomID===linked.unitId);
  if(units.length!==1)throw Error('The exact physical unit is unavailable or ambiguous.');
  const mapping=mapCloudbedsUnit(units[0].roomID,units[0].roomName);
  const original=runtime.guestCases.find(g=>g.id===command.caseId)!;
  if(mapping.confidence==='UNMAPPED'||mapping.houseRoomId!==(linked.houseRoomId||original.roomId)||linked.bedNumber!=null&&mapping.bedNumber!==linked.bedNumber)throw Error('The exact physical room/bed mapping changed. Reconcile before clearance.');
 }
 const carriedWorkId=linked?`turnover-${today.data.date}-${linked.unitId}`:null;
 const currentWorkId=item?.id||(carriedWorkId&&Object.hasOwn((currentWorkDoc?.state||{}) as object,carriedWorkId)?carriedWorkId:null);
 return{today,house:house!,runtime,tools,workDoc,currentWorkDoc,queue,item,requirement,currentRequirement,currentWorkId};
}
export async function actOnCleaningObstruction(command:ObstructionCommand,user:StoredUser,profile:AccessProfile){
 let committed=false;
 try{
  if(!hasPropertyAccess(profile,PROPERTY)||!hasPermission(profile,command.action==='REPORT'?'CLEANING_START':'BED_DISCREPANCY_RECONCILE'))return failure('Property/action access required.',403);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(command.date)||!command.workId||command.workId.length>200||!command.operationId||command.operationId.length>100||command.note.length>2000)return failure('Invalid obstruction command.',400);
  const id='cleaning-obstruction-'+randomUUID(),at=new Date().toISOString();
  for(let attempt=0;attempt<3;attempt++){
   const c=await context(command),work=normalizeCloudbedsWorkRecord(c.workDoc?.state),stored=work[command.workId];
   let next:GuestCase,duplicate=false;
   if(command.action==='REPORT'){
    const person=explicitPersonForAuthUser(c.tools.people||[],user.id,user.userCode)?.id;
    if(c.requirement.assignedPersonId&&person!==c.requirement.assignedPersonId&&!hasPermission(profile,'HOUSEKEEPING_REASSIGN'))return failure('This turnover is assigned to another person.',403);
    const replay=c.runtime.guestCases.find(g=>g.cleaningObstruction?.history.some(h=>h.operationId===command.operationId));
    if(replay){
     const h=replay.cleaningObstruction!.history.find(h=>h.operationId===command.operationId)!;
     if(h.actorId!==user.id||h.action!=='REPORT'||replay.cleaningObstruction!.workId!==command.workId||replay.cleaningObstruction!.reason!==command.reason||replay.detail!==(command.note.trim()||'Guest belongings on bed'))return failure('Operation ID belongs to another report.');
     next=replay;duplicate=true;
    }else{
     const existing=c.runtime.guestCases.find(g=>g.status!=='RESOLVED'&&g.cleaningObstruction?.propertyId===PROPERTY&&g.cleaningObstruction.unitId===c.item!.roomID);
     if(existing){next=existing;duplicate=true;}
     else{
      if(stored&&!['OPEN','IN_PROGRESS','REJECTED'].includes(stored.status))return failure('Cannot clean is available before submission, on this original turnover only.');
      next=createCleaningObstruction({id,item:c.item!,date:command.date,propertyId:PROPERTY,requirementId:c.requirement.id,sourceRef:c.requirement.sourceRef,reason:command.reason!,note:command.note,operationId:command.operationId,actor:{id:user.id,name:user.displayName},at});
     }
    }
   }else{
    const existing=c.runtime.guestCases.find(g=>g.id===command.caseId),o=existing?.cleaningObstruction;
    if(!existing||!o||o.propertyId!==PROPERTY||o.workId!==command.workId||o.operatingDate!==command.date||o.requirementId!==c.requirement.id)return failure('The original linked obstruction is unavailable.');
    assertReleased(c,o.unitId);
    const original=((c.workDoc?.state||{}) as Record<string,Record<string,unknown>>)[command.workId]||{};
    const before=Object.fromEntries(['status','updatedAt','updatedBy','verifier','acceptance'].filter(key=>key in original).map(key=>[key,original[key]]));
    const resets=[{date:command.date,id:command.workId,document:c.workDoc}];
    if(c.currentWorkId&&(c.today.data.date!==command.date||c.currentWorkId!==command.workId)){
     resets.push({date:c.today.data.date,id:c.currentWorkId,document:c.currentWorkDoc});
     const successor=((c.currentWorkDoc?.state||{}) as Record<string,Record<string,unknown>>)[c.currentWorkId]||{};
     before.currentCycle={date:c.today.data.date,workId:c.currentWorkId,requirementId:c.currentRequirement?.id||null,metadata:Object.fromEntries(['status','updatedAt','updatedBy','verifier','acceptance'].filter(key=>key in successor).map(key=>[key,successor[key]]))};
    }
    next=clearCleaningObstruction(existing,{expectedVersion:command.expectedVersion!,operationId:command.operationId,note:command.note,actor:{id:user.id,name:user.displayName},at,workBeforeClear:before});
    duplicate=next===existing;
    if(!duplicate){
     // Preserve original verification metadata durably before invalidating it.
     // A failed later phase leaves this history and the physical hold intact.
     let prepared:GuestCase={...existing,cleaningObstruction:{...o,version:o.version+1,history:[...o.history,{operationId:command.operationId+':prepare',action:'CLEAR_STARTED',actorId:user.id,actorName:user.displayName,at,note:command.note.trim(),workBeforeClear:before}]}};
     const preparing=await saveSharedDocument('house',{...c.runtime,guestCases:c.runtime.guestCases.map(g=>g.id===existing.id?prepared:g)},c.house.revision,user.displayName);
     if(!preparing.ok)continue;
     // Compare the attributed canonical receipt, not the pre-attribution draft.
     prepared=(preparing.document.state as RuntimeState).guestCases.find(g=>g.id===existing.id)!;
     committed=true;
     // Invalidate any concurrent submission/verification before releasing this hold.
     // A late work CAS must retry against OPEN; all existing evidence is retained.
     for(const plan of resets){
      const rawRecord=(plan.document?.state||{}) as Record<string,Record<string,unknown>>,rawWork=rawRecord[plan.id];
      if(!rawWork)continue; // Missing work is OPEN/unknown; never invent a row.
      const reset={...rawWork,status:'OPEN' as const,evidence:rawWork.evidence||[],acceptance:undefined,verifier:undefined,rejectionReason:undefined,updatedAt:at,updatedBy:user.displayName};
      const saved=await saveSharedDocument(cloudbedsWorkScope(plan.date),{...rawRecord,[plan.id]:reset},plan.document?.revision||0,user.displayName);
      if(!saved.ok)return failure('Clearance investigation was saved; work changed before reset. The hold remains. Refresh and review.',409,true);
     }
     // Fresh source + original case version are checked again after the work reset.
     const fresh=await context(command),current=fresh.runtime.guestCases.find(g=>g.id===existing.id);
     if(fresh.today.data.date!==c.today.data.date||fresh.currentWorkId!==c.currentWorkId)return failure('Current turnover cycle changed during clearance. The hold remains protected.',409,true);
     assertReleased(fresh,o.unitId);
     if(!current||!isDeepStrictEqual(current,prepared))return failure('Work was conservatively reset; obstruction changed. Refresh and review. Its hold has not been cleared.',409,true);
     next=clearCleaningObstruction(current,{expectedVersion:prepared.cleaningObstruction!.version,operationId:command.operationId,note:command.note,actor:{id:user.id,name:user.displayName},at:new Date().toISOString(),workBeforeClear:before,sourceProof:{date:fresh.today.data.date,sourceAt:fresh.today.data.asOf,confirmedAt:fresh.today.sync.syncedAt,unitId:o.unitId,...(fresh.item?{currentWorkId:fresh.item.id,currentRequirementId:fresh.currentRequirement!.id}:{})}});
     c.house=fresh.house;c.runtime=fresh.runtime;
    }
   }
   if(duplicate){committed=true;const auditId=await confirmAudit(next,command.operationId,user);return receiptResponse(next,c.house.revision,auditId,true);}
   const state={...c.runtime,guestCases:command.action==='REPORT'?[next,...c.runtime.guestCases]:c.runtime.guestCases.map(g=>g.id===next.id?next:g)};
   const saved=await saveSharedDocument('house',state,c.house.revision,user.displayName);
   if(!saved.ok){if(committed)return failure('Work was conservatively reset; House changed before clearance. The block remains. Refresh and review.',409,true);continue;}
   committed=true;const auditId=await confirmAudit(next,command.operationId,user);
   return receiptResponse(next,saved.document.revision,auditId);
  }
  return failure('The canonical work changed. Refresh and review before an explicit retry.',409,committed);
 }catch(error){return failure(error instanceof Error?error.message:'Obstruction action unavailable.',409,committed);}
}

