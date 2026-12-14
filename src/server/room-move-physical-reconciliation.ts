import {cloudbedsServiceHold} from '@/domain/room-physical-state';
import {randomUUID} from 'node:crypto';
import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {automaticRoomMoveIdentity,commissioningRoomMoveHistory} from '@/domain/commissioning-room-move';
import {roomMoveCaseSafetyKey,type RoomMovePhysicalReconciliation} from '@/domain/room-move-physical-reconciliation';
import {cloudbedsRequirementSourceRef,cloudbedsWorkScope,normalizeCloudbedsWorkRecord} from '@/domain/cloudbeds-work';
import {openBedBlockUnitIds} from '@/domain/front-desk-controls';
import {activeBlockingTurnoverDefects} from '@/domain/housekeeping-defects';
import {normalizeRoomMoveLedger,roomMovesForOperatingDate} from '@/domain/room-move';
import {lateCheckoutScope} from '@/domain/late-checkout';
import {activeRequirement} from '@/domain/requirement';
import type {GuestCase,RuntimeState} from '@/domain/types';
import type {ToolsState} from '@/domain/tools';
import {getSharedDocument,commitRoomMoveDocuments,type StoredUser,type RoomMoveWrite} from './house-store';
import {readCanonicalData} from './canonical-data';
import type {CloudbedsTodaySnapshot} from './cloudbeds';
import {buildCloudbedsOperationsQueue} from './cloudbeds-operations';
import {getCurrentRequirementPopulation} from './current-requirement-demand';
import {controlsFromLifecycleDocument,REQUIREMENT_LIFECYCLE_SCOPE} from './requirement-lifecycle-store';
import {listRequirementsBySourceRefs,listOperationalEvents} from './binding-store';
import {operatingDateFor} from '@/domain/operating-day';

const PROPERTY='8335835769864192',LEDGER='cloudbeds-room-move-ledger-v1';
export type RoomMoveReconciliationCommand={date:string;workId:string;caseId:string;operationId:string;note:string;physicallyConfirmed:true;expectedHouseRevision:number;expectedWorkRevision:number};
const headers={'cache-control':'no-store'};
const reply=(error:string,status=409,committed:boolean|'UNKNOWN'=false)=>Response.json({ok:false,error,committed},{status,headers});
const receipt=(proof:RoomMovePhysicalReconciliation,auditId:string,duplicate=false)=>Response.json({ok:true,committed:true,duplicate,auditId,reconciliation:proof,meaning:'PHYSICAL_RECONCILIATION_ONLY_NOT_CLEANING_OR_READY_OR_GUEST_RECOVERY'},{headers});

export async function reconcileRoomMovePhysical(command:RoomMoveReconciliationCommand,user:StoredUser,profile:AccessProfile){
 let attempted=false;
 try{
  if(!user.active||!hasPropertyAccess(profile,PROPERTY)||!(['FRONT_DESK_VIEW','BED_DISCREPANCY_RECONCILE','GUEST_VIEW'] as const).every(p=>hasPermission(profile,p)))return reply('Front Desk physical-reconciliation authority for this property is required.',403);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(command.date)||!command.caseId||!command.workId||!command.operationId||command.operationId.length>100||command.note.trim().length<5||command.note.length>2000||command.physicallyConfirmed!==true||![command.expectedHouseRevision,command.expectedWorkRevision].every(n=>Number.isSafeInteger(n)&&n>=0))return reply('Exact dated work, revisions, physical confirmation and investigation note are required.',400);
  const [house,workDoc,toolsDoc,today,ledgerDoc,controlDoc,late]=await Promise.all([
   getSharedDocument('house'),getSharedDocument(cloudbedsWorkScope(command.date)),getSharedDocument('tools'),readCanonicalData<CloudbedsTodaySnapshot>('pms-today',PROPERTY),getSharedDocument(LEDGER),getSharedDocument(REQUIREMENT_LIFECYCLE_SCOPE),getSharedDocument(lateCheckoutScope(command.date)),
  ]);
  const runtime=house?.state as RuntimeState|undefined,tools=toolsDoc?.state as ToolsState|undefined;
  const row=runtime?.guestCases?.find(c=>c.id===command.caseId),id=row&&automaticRoomMoveIdentity(row);
  const replay=row?.roomMovePhysicalReconciliations?.find(p=>p.operationId===command.operationId);
  if(replay){
   if(replay.actorId!==user.id||replay.note!==command.note.trim()||replay.date!==command.date||replay.workId!==command.workId)return reply('Operation identity belongs to another reconciliation.');
   const events=await listOperationalEvents({entityType:'GUEST_CASE',entityId:row!.id,limit:100});const audit=events.find(e=>e.eventType==='ROOM_MOVE_PHYSICAL_RECONCILED'&&e.correlationId===command.operationId);
   return audit?receipt(replay,audit.id,true):reply('Saved reconciliation audit is unconfirmed. Review canonical evidence; do not replay.',503,'UNKNOWN');
  }
  if(!runtime||!tools||!row||!id||row.status==='RESOLVED'||commissioningRoomMoveHistory(row)||row.containment||row.cleaningObstruction||row.conduct||row.noShow||!['low','medium'].includes(row.severity))return reply('An unresolved exact automatic room-move case without another safety condition is required.');
  if(house!.revision!==command.expectedHouseRevision||(workDoc?.revision||0)!==command.expectedWorkRevision)return reply('Canonical work changed. Refresh and review; nothing was reconciled.');
  const sourceAt=Date.parse(today?.data.asOf||''),confirmedAt=Date.parse(today?.sync.syncedAt||''),now=Date.now();
  if(!today||today.data.property?.id!==PROPERTY||today.data.date!==command.date||runtime.operatingDate!==operatingDateFor()||today.sync.scope!==`canonical:${PROPERTY}:pms-today`||today.sync.freshness!=='LIVE'||!Number.isSafeInteger(today.sync.revision)||today.sync.revision<1||![sourceAt,confirmedAt].every(at=>Number.isFinite(at)&&at<=now&&now-at<=5*60_000)||!today.data.counts.housekeepingAvailable||!Array.isArray(today.data.inHouse)||today.data.counts.inHouseReservations!==today.data.inHouse.length)return reply('Fresh complete property, occupancy and assignment evidence is unavailable.');
  const units=today.data.housekeeping.filter(u=>u.roomID===id.unitId),party=today.data.inHouse.filter(s=>s.reservationID===id.reservationID);
  const occupied=today.data.inHouse.some(s=>s.assignedRooms.some(u=>u.roomID===id.unitId));
  if(units.length!==1||units[0].roomOccupied!==false||units[0].roomBlocked!==false||units[0].occupancyState!=='VACANT'||cloudbedsServiceHold(units[0],today.data.property.id)||occupied||party.length!==1||!['checked_in','in_house','inhouse'].includes(party[0].status.toLowerCase().replaceAll('-','_').replaceAll(' ','_'))||!party[0].assignedRooms.length)return reply('Exact-unit vacancy and the original party’s current assignment away from it are not established.');
  const ledger=normalizeRoomMoveLedger(ledgerDoc?.state),move=ledger.moves.find(m=>m.operatingDate===id.sourceDate&&m.reservationID===id.reservationID&&m.fromPhase==='IN_HOUSE'&&m.toPhase==='IN_HOUSE'&&m.removedUnits.some(u=>u.roomID===id.unitId));
  if(!move)return reply('The original retained in-house move evidence is unavailable.');
  if(openBedBlockUnitIds(runtime.guestCases.filter(c=>c.id!==row.id)).has(id.unitId)||['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].includes(runtime.rooms?.[row.roomId!]||''))return reply('An independent physical hold remains.');
  const queue={...buildCloudbedsOperationsQueue(today.data,{lateCheckoutState:late?.state,roomMoves:roomMovesForOperatingDate(ledger,command.date),sourceConfirmation:{at:today.sync.syncedAt,current:today.sync.freshness==='LIVE'}}),sourceFreshness:'LIVE'};
  const items=queue.turnover.filter(i=>i.id===command.workId&&i.roomID===id.unitId&&i.houseRoomId===row.roomId);
  const item=items[0];if(items.length!==1||item.kind!=='TURNOVER'||item.ownerFunction!=='Cleaning'||item.workReleased!==true||item.roomOccupied!==false||item.roomBlocked!==false||!['EXACT_ID','EXACT_LABEL'].includes(item.mappingConfidence||''))return reply('No exact current released turnover can bind. Original terminal records were not reopened.');
  if([item.id,`turnover-${id.sourceDate}-${id.unitId}`].some(workId=>activeBlockingTurnoverDefects(tools.maintenanceTickets||[],workId).length))return reply('An independent blocking Maintenance defect remains.');
  const sourceRef=cloudbedsRequirementSourceRef(item),controls=controlsFromLifecycleDocument(controlDoc);
  const [population,originals]=await Promise.all([getCurrentRequirementPopulation({sourceRefs:[sourceRef],runtime,tools,queue,today,workDocument:workDoc,controls}),listRequirementsBySourceRefs({propertyId:PROPERTY,source:'GUEST',sourceRefs:[row.id],fresh:true})]);
  const current=population.retainedRequirements.filter(r=>r.source==='CLOUDBEDS'&&r.sourceRef===sourceRef&&activeRequirement(r)&&!r.policy.creationIssue&&r.policy.source==='PUBLISHED_STANDARD'&&r.policy.standardId==='std-cloudbeds-turnover');
  const original=originals.filter(r=>r.guestCaseId===row.id&&r.sourceRef===row.id&&r.policy.standardId==='std-frontdesk-room-move-turnover');
  if(!population.sourceEstablished||current.length!==1||original.length!==1||!activeRequirement(original[0])||[current[0].id,original[0].id].some(key=>{const c=controls[key];return Boolean(c?.block||c?.dispute||c?.deferral||c?.dependencyIds?.length||c?.statusOverride);}))return reply('Exact current turnover/original room-move backing is unavailable or independently controlled. No terminal record was reopened.');
  const at=new Date().toISOString(),proof:RoomMovePhysicalReconciliation={operationId:command.operationId,caseId:row.id,caseSafetyKey:roomMoveCaseSafetyKey(row),originalRequirementId:original[0].id,propertyId:PROPERTY,date:command.date,unitId:id.unitId,workId:item.id,sourceRef,requirementId:current[0].id,reconciledAt:at,actorId:user.id,actorName:user.displayName,note:command.note.trim(),sourceAt:today.data.asOf,sourceRevision:today.sync.revision};
  const previousWork=(workDoc?.state||{}) as Record<string,Record<string,unknown>>,prior=previousWork[item.id]||{};
  const nextWork={...prior,status:'OPEN',evidence:prior.evidence||[],verifier:undefined,acceptance:undefined,rejectionReason:undefined,updatedAt:at,updatedBy:user.displayName};
  const nextHouse={...runtime,guestCases:runtime.guestCases.map(c=>c.id===row.id?{...c,roomMovePhysicalReconciliations:[...(c.roomMovePhysicalReconciliations||[]),proof]}:c)};
  const assertions:RoomMoveWrite[]=[{scope:today.sync.scope,expectedRevision:today.sync.revision,assertOnly:true},...[[toolsDoc,'tools'],[ledgerDoc,LEDGER],[controlDoc,REQUIREMENT_LIFECYCLE_SCOPE],[late,lateCheckoutScope(command.date)]].map(([doc,scope])=>({scope:scope as string,expectedRevision:(doc as typeof house)?.revision||0,assertOnly:true}))];
  const auditId=randomUUID();attempted=true;
  const saved=await commitRoomMoveDocuments([{scope:'house',state:nextHouse,expectedRevision:house!.revision},{scope:cloudbedsWorkScope(command.date),state:{...previousWork,[item.id]:nextWork},expectedRevision:workDoc?.revision||0},...assertions],user.displayName,{id:auditId,occurredAt:at,propertyId:PROPERTY,eventType:'ROOM_MOVE_PHYSICAL_RECONCILED',source:'HOUSE_OS',sourceRef,entityType:'GUEST_CASE',entityId:row.id,requirementId:current[0].id,actor:user.displayName,correlationId:command.operationId,payload:{reconciliation:proof,previousWork:prior,meaning:'PHYSICAL_RECONCILIATION_ONLY_NOT_CLEANING_OR_READY_OR_GUEST_RECOVERY'}});
  if(!saved.ok)return reply('Source or canonical work changed. Nothing was reconciled; refresh and review.');
  const [check,checkWork,events]=await Promise.all([getSharedDocument('house'),getSharedDocument(cloudbedsWorkScope(command.date)),listOperationalEvents({entityType:'GUEST_CASE',entityId:row.id,limit:100})]);
  const persisted=(check?.state as RuntimeState)?.guestCases.find(c=>c.id===row.id)?.roomMovePhysicalReconciliations?.some(p=>p.operationId===proof.operationId);
  if(!persisted||!normalizeCloudbedsWorkRecord(checkWork?.state)[item.id]||!events.some(e=>e.id===auditId))return reply('Reconciliation committed but independent readback is unconfirmed. Review saved evidence; do not replay blindly.',503,true);
  return receipt(proof,auditId);
 }catch(error){return reply(attempted?'Save outcome is uncertain. Review canonical work and audit before any explicit retry.':error instanceof Error?error.message:'Physical reconciliation unavailable.',503,attempted?'UNKNOWN':false);}
}
