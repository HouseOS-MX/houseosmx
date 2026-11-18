import {createHash,randomUUID} from 'node:crypto';
import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {historicalRoomMoveHold,roomMoveHoldFingerprint,HOLD_CLEARANCE_PROPERTY as PROPERTY,HOLD_CLEARANCE_MEANING,type RoomMoveHoldClearance} from '@/domain/room-move-hold-clearance';
import type {RuntimeState} from '@/domain/types';
import type {CloudbedsTodaySnapshot} from './cloudbeds';
import {mapCloudbedsUnit} from '@/config/integrations/cloudbeds-apapacho';
import {operatingDateFor} from '@/domain/operating-day';
import {getSharedDocumentRaw,commitRoomMoveHoldClearance,type StoredUser} from './house-store';
import {readCanonicalData} from './canonical-data';
import {listOperationalEvents} from './binding-store';

export type HoldClearanceCommand={action:'CLEAR_OWNER_PHYSICAL_HOLDS';operationId:string;preparedAt:string;expectedHouseRevision:number;expectedSourceRevision:number;note:string;physicallyConfirmed:true;cases:Array<{id:string;expectedVersion:number;fingerprint:string}>};
const headers={'cache-control':'no-store'},reply=(error:string,status=409,committed:boolean|'UNKNOWN'=false)=>Response.json({ok:false,error,committed},{status,headers});
const authority=(user:StoredUser,profile:AccessProfile)=>user.active&&user.role==='Owner'&&hasPropertyAccess(profile,PROPERTY)&&(['GUEST_VIEW','FRONT_DESK_VIEW','BED_DISCREPANCY_RECONCILE'] as const).every(p=>hasPermission(profile,p));
const validOperation=(s:unknown)=>typeof s==='string'&&/^[a-zA-Z0-9-]{8,100}$/.test(s);
const hash=(command:HoldClearanceCommand)=>createHash('sha256').update(JSON.stringify(command)).digest('hex');
async function savedReceipt(operationId:string,user:StoredUser,requestFingerprint?:string){
 const house=await getSharedDocumentRaw('house'),rows=(house?.state as RuntimeState|undefined)?.guestCases||[];
 const receipts=rows.flatMap(row=>row.roomMoveHoldClearances||[]).filter(r=>r.operationId===operationId);
 if(!receipts.length)return null;
 if(receipts.some(r=>r.actorId!==user.id||requestFingerprint&&r.requestFingerprint!==requestFingerprint))return reply('Operation identity belongs to another actor or command.');
 const events=await listOperationalEvents({entityType:'ROOM_MOVE_HOLD_BATCH',entityId:operationId,limit:5});
 const audit=events.find(e=>e.id===receipts[0].auditId&&e.eventType==='ROOM_MOVE_PHYSICAL_HOLDS_CLEARED');
 const ids=receipts.map(r=>r.caseId).sort(),expected=audit?.payload.caseIds;
 if(!audit||!Array.isArray(expected)||JSON.stringify(ids)!==JSON.stringify([...expected].sort())||receipts.some(r=>r.auditId!==audit.id||r.propertyId!==PROPERTY)||rows.some(row=>receipts.some(r=>r.caseId===row.id&&row.blockedUnitIds?.includes(r.unitId))))return reply('Saved clearance or its audit is incomplete. Do not submit a replacement command.',503,true);
 return Response.json({ok:true,committed:true,auditId:audit.id,operationId,receipts,meaning:HOLD_CLEARANCE_MEANING},{headers});
}
export async function readOwnerPhysicalHolds(user:StoredUser,profile:AccessProfile,operationId?:string){
 if(!authority(user,profile))return reply('Owner physical-hold authority for this property is required.',403);
 if(operationId){if(!validOperation(operationId))return reply('Invalid operation identity.',400);return await savedReceipt(operationId,user)??reply('No saved receipt is confirmed. Keep the original command; no write was made by this check.',404);}
 const [house,pms]=await Promise.all([getSharedDocumentRaw('house'),readCanonicalData<CloudbedsTodaySnapshot>('pms-today',PROPERTY)]),runtime=house?.state as RuntimeState|undefined;
 if(!house||!runtime?.operatingDate||runtime.operatingDate!==operatingDateFor()||!pms||pms.data.property?.id!==PROPERTY||pms.data.date!==runtime.operatingDate||!Number.isFinite(Date.parse(pms.sync.syncedAt))||Date.now()-Date.parse(pms.sync.syncedAt)<0||Date.now()-Date.parse(pms.sync.syncedAt)>300_000)return reply('Current saved property and operating-date evidence is unavailable. No provider refresh is requested.',503);
 const rows=runtime.guestCases.filter(row=>historicalRoomMoveHold(row,runtime.operatingDate));
 return Response.json({ok:true,preparedAt:new Date().toISOString(),expectedHouseRevision:house.revision,expectedSourceRevision:pms.sync.revision,date:runtime.operatingDate,sourceAt:pms.sync.syncedAt,cases:rows.map(row=>({id:row.id,label:row.location||row.roomId,fingerprint:roomMoveHoldFingerprint(row),expectedVersion:row.lifecycleVersion??0})),meaning:HOLD_CLEARANCE_MEANING},{headers});
}
export async function clearOwnerPhysicalHolds(command:HoldClearanceCommand,user:StoredUser,profile:AccessProfile){
 if(!authority(user,profile))return reply('Owner physical-hold authority for this property is required.',403);
 if(!command||Object.keys(command).some(k=>!['action','operationId','preparedAt','expectedHouseRevision','expectedSourceRevision','note','physicallyConfirmed','cases'].includes(k))||command.action!=='CLEAR_OWNER_PHYSICAL_HOLDS'||!validOperation(command.operationId)||typeof command.preparedAt!=='string'||typeof command.note!=='string'||command.note.trim().length<5||command.note.length>2000||command.physicallyConfirmed!==true||![command.expectedHouseRevision,command.expectedSourceRevision].every(n=>Number.isSafeInteger(n)&&n>0)||!Array.isArray(command.cases)||command.cases.length<1||command.cases.length>5||command.cases.some(c=>!c||Object.keys(c).some(k=>!['id','expectedVersion','fingerprint'].includes(k))||typeof c.id!=='string'||typeof c.fingerprint!=='string'||!Number.isSafeInteger(c.expectedVersion)||c.expectedVersion<0)||new Set(command.cases.map(c=>c.id)).size!==command.cases.length)return reply('Select one to five exact historical holds, with current revisions, physical confirmation and a concrete note.',400);
 const fingerprint=hash(command);let attempted=false,commitAcknowledged=false;
 try{
  const replay=await savedReceipt(command.operationId,user,fingerprint);if(replay)return replay;
  const prepared=Date.parse(command.preparedAt),now=Date.now();if(!Number.isFinite(prepared)||now<prepared||now-prepared>300_000)return reply('The prepared decision expired. Refresh and explicitly review the current holds.');
  const [house,pms]=await Promise.all([getSharedDocumentRaw('house'),readCanonicalData<CloudbedsTodaySnapshot>('pms-today',PROPERTY)]),runtime=house?.state as RuntimeState|undefined;
  if(!house||!runtime||house.revision!==command.expectedHouseRevision||!pms||pms.sync.revision!==command.expectedSourceRevision)return reply('Saved House or occupancy evidence changed. Nothing was cleared; refresh and explicitly review.');
  const checkedAt=Date.now(),age=checkedAt-Date.parse(pms.sync.syncedAt),sourceAge=checkedAt-Date.parse(pms.data.asOf);
  if(checkedAt-prepared>300_000||runtime.operatingDate!==operatingDateFor()||pms.data.property?.id!==PROPERTY||pms.data.date!==runtime.operatingDate||![age,sourceAge].every(a=>Number.isFinite(a)&&a>=0&&a<=300_000)||!pms.data.counts.housekeepingAvailable||!Array.isArray(pms.data.housekeeping))return reply('Fresh complete property, date and physical-unit source evidence is unavailable.');
  const auditId=randomUUID(),at=new Date(checkedAt).toISOString(),receipts:RoomMoveHoldClearance[]=[];
  for(const expected of command.cases){
   const matches=runtime.guestCases.filter(c=>c.id===expected.id),row=matches[0],identity=row&&historicalRoomMoveHold(row,runtime.operatingDate);
   if(matches.length!==1||!identity||roomMoveHoldFingerprint(row)!==expected.fingerprint||(row.lifecycleVersion??0)!==expected.expectedVersion)return reply('A selected case or its safety facts changed. No holds were cleared.');
   const units=pms.data.housekeeping.filter(u=>u.roomID===identity.unitId),mapping=units.length===1?mapCloudbedsUnit(identity.unitId,units[0].roomName):null;
   if(units.length!==1||!mapping||mapping.houseRoomId!==row.roomId||!['EXACT_ID','EXACT_LABEL'].includes(mapping.confidence)||!['VACANT','OCCUPIED'].includes(units[0].occupancyState??''))return reply('An exact selected physical unit cannot be established. No holds were cleared.');
   receipts.push({operationId:command.operationId,auditId,requestFingerprint:fingerprint,propertyId:PROPERTY,caseId:row.id,unitId:identity.unitId,sourceDate:identity.sourceDate,originalBlockedUnitIds:[...row.blockedUnitIds!],originalCaseFingerprint:expected.fingerprint,recordedAt:at,actorId:user.id,actorName:user.displayName,note:command.note.trim(),ownerPhysicallyConfirmed:true,sourceAt:pms.sync.syncedAt,sourceRevision:pms.sync.revision,meaning:HOLD_CLEARANCE_MEANING});
  }
  const next={...runtime,guestCases:runtime.guestCases.map(row=>{const receipt=receipts.find(r=>r.caseId===row.id);return receipt?{...row,blockedUnitIds:[],roomMoveHoldClearances:[...(row.roomMoveHoldClearances||[]),receipt]}:row;})};
  attempted=true;
  const committed=await commitRoomMoveHoldClearance([{scope:'house',state:next,expectedRevision:house.revision},{scope:pms.sync.scope,expectedRevision:pms.sync.revision,assertOnly:true}],user.displayName,{id:auditId,occurredAt:at,propertyId:PROPERTY,eventType:'ROOM_MOVE_PHYSICAL_HOLDS_CLEARED',source:'HOUSE_OS',sourceRef:command.operationId,entityType:'ROOM_MOVE_HOLD_BATCH',entityId:command.operationId,actor:user.displayName,correlationId:command.operationId,payload:{caseIds:receipts.map(r=>r.caseId),receipts,meaning:HOLD_CLEARANCE_MEANING}});
  if(!committed.ok)return reply('Canonical evidence changed. Nothing was cleared; refresh and explicitly review.');
  commitAcknowledged=true;
  return await savedReceipt(command.operationId,user,fingerprint)??reply('Commit reported success but saved receipts are unconfirmed. Check the original operation; do not create a new one.',503,true);
 }catch(error){return reply(attempted?'Save outcome is uncertain. Check the original operation before any retry.':error instanceof Error?error.message:'Physical holds are unavailable.',503,commitAcknowledged?true:attempted?'UNKNOWN':false);}
}
