import type {CloudbedsWorkQueue,CloudbedsWorkState} from './cloudbeds-work';
import type {GuestCase} from './types';
import {operatingDateFor} from './operating-day';
import {automaticRoomMoveIdentity} from './commissioning-room-move';
import {routineRoomMoveTurnover} from './room-move-presentation';
import type {PhysicalBlockContext} from './room-move-physical-reconciliation';
import {canonicalHousekeepingActionDateAllowed} from './housekeeping-day-view';
import {mapCloudbedsUnit} from '@/config/integrations/cloudbeds-apapacho';
import {turnoverAcceptanceRecord} from './turnover-acceptance';
import {effectiveCloudbedsWorkState} from './cloudbeds-readiness';

export function roomMoveBlockContext(queue:CloudbedsWorkQueue,work:Record<string,CloudbedsWorkState>):PhysicalBlockContext{
 return{date:queue.date,asOf:queue.asOf,items:queue.turnover,work,propertyId:queue.property?.id,sourceFreshness:queue.sourceFreshness,housekeepingAvailable:queue.housekeepingAvailable,destinations:queue.roomMoveDestinations,unavailableWorkIds:queue.turnoverGovernance?.issues.map(issue=>issue.workId)};
}

function currentSource(context:PhysicalBlockContext){const age=Date.now()-Date.parse(context.asOf);return context.propertyId==='8335835769864192'&&context.sourceFreshness==='LIVE'&&context.housekeepingAvailable===true&&canonicalHousekeepingActionDateAllowed(context.date)&&Number.isFinite(age)&&age>=0&&age<=300000;}
function acceptedDestination(destination:NonNullable<CloudbedsWorkQueue['roomMoveDestinations']>[number],context:PhysicalBlockContext){
 if(!currentSource(context)||!destination.houseRoomId||!destination.mappingConfirmed||!destination.assignmentConfirmed||!destination.occupancyKnown||destination.sourceBlocked
  ||mapCloudbedsUnit(destination.unitId,destination.label).houseRoomId!==destination.houseRoomId)return null;
 const id=`turnover-${context.date}-${destination.unitId}`,saved=context.work[id],acceptance=turnoverAcceptanceRecord(saved?.acceptance);
 const moved=Date.parse(destination.changedAt),source=Date.parse(context.asOf),verified=Date.parse(acceptance?.verifiedAt||''),worked=Date.parse(saved?.updatedAt||'');
 const vacated=destination.latestVacatedAt===null?null:Date.parse(destination.latestVacatedAt||'');
 if(!saved||saved.status!=='VERIFIED'||!acceptance||saved.verifier!==acceptance.verifiedBy
  ||!Number.isFinite(moved)||moved>source||!Number.isFinite(verified)||verified>moved||!canonicalHousekeepingActionDateAllowed(context.date,new Date(verified))||!Number.isFinite(worked)||worked<verified||worked>source
  ||vacated!==null&&(!Number.isFinite(vacated)||vacated>verified)||context.unavailableWorkIds?.includes(id))return null;
 const candidates=context.items.filter(item=>item.roomID===destination.unitId);
 if(candidates.length>1)return null;
 const item=candidates[0];
 if(item&&(item.id!==id||item.kind!=='TURNOVER'||item.ownerFunction!=='Cleaning'||item.houseRoomId!==destination.houseRoomId||item.mappingConfidence==='UNMAPPED'||item.roomBlocked||item.workReleased===false||effectiveCloudbedsWorkState(item,saved).status!=='VERIFIED'))return null;
 return acceptance;
}

/** A move does not itself revoke the destination's earlier exact-bed acceptance.
 * Occupancy/assignment conflicts and independent holds always remain exceptions.
 * This is a read-only evidence label, never admission or physical handover. */
export function roomMoveDestinationExceptions(queue:CloudbedsWorkQueue,work:Record<string,CloudbedsWorkState>,blocked:ReadonlySet<string>,roomControls:Record<string,{status?:string}>={},rooms:Record<string,string>={}){
 if(!Array.isArray(queue.roomMoveDestinations)||queue.roomMoveDestinations.some(destination=>!destination
  ||['moveId','changedAt','reservationID','guestName','unitId','label'].some(key=>typeof destination[key as keyof typeof destination]!=='string'||!String(destination[key as keyof typeof destination]).trim())
  ||['mappingConfirmed','assignmentConfirmed','occupancyKnown','sourceBlocked'].some(key=>typeof destination[key as keyof typeof destination]!=='boolean')
  ||destination.latestVacatedAt!==null&&typeof destination.latestVacatedAt!=='string'))return null;
 return queue.roomMoveDestinations.flatMap(destination=>{
  let reason:string|null=null;
  if(!currentSource(roomMoveBlockContext(queue,work)))reason='Current destination readiness is unconfirmed.';
  else if(!destination.mappingConfirmed)reason='Exact destination bed is unmapped.';
  else if(!destination.assignmentConfirmed||!destination.occupancyKnown)reason='Current destination assignment or occupancy is ambiguous.';
  else if(destination.sourceBlocked||blocked.has(destination.unitId)||['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].some(status=>roomControls[destination.houseRoomId||'']?.status===status||rooms[destination.houseRoomId||'']===status))reason='An independent destination hold remains.';
  else{
   if(!acceptedDestination(destination,roomMoveBlockContext(queue,work)))
    reason='Matching recorded bed readiness is unavailable. Check this exact destination before guest use; a Cloudbeds assignment is not a physical handover.';
  }
  return reason?[{...destination,reason}]:[];
 });
}

/** A canonical, unambiguous vacated bed already has its Cleaning demand. This
 * removes only the duplicate automatic-case gate, never physical acceptance or
 * another case/House/Maintenance hold. No row, history or work state is changed. */
export function roomMoveHandledByTurnover(row:GuestCase,context:PhysicalBlockContext){
 const identity=automaticRoomMoveIdentity(row),now=Date.now(),source=Date.parse(context.asOf);
 if(!identity||!routineRoomMoveTurnover(row)||context.propertyId!=='8335835769864192'
  ||context.sourceFreshness!=='LIVE'||context.housekeepingAvailable!==true
  ||!canonicalHousekeepingActionDateAllowed(context.date)||identity.sourceDate>context.date
  ||!Number.isFinite(source)||source>now||now-source>300000)return false;
 const matches=context.items.filter(item=>item.roomID===identity.unitId);
 if(matches.length===0){
  const destinations=Array.isArray(context.destinations)?context.destinations.filter(destination=>destination?.unitId===identity.unitId&&destination.houseRoomId===row.roomId):[];
  const accepted=destinations.length===1?acceptedDestination(destinations[0],context):null,observed=Date.parse(row.time);
  return Boolean(accepted&&Number.isFinite(observed)&&observed<=source);
 }
 if(matches.length!==1)return false;
 // The automation stamps case creation with its own clock after reading PMS.
 // It is not the physical move clock and cannot create a second handoff.
 // A later canonical source must still cover this observation before work acts.
 const item=matches[0],changed=Date.parse(item.assignmentChangedAt||''),observed=Date.parse(row.time);
 // The fresh inspection replaces only the automatic move gate, never a
 // separate hold. It does not complete work or certify the bed as ready.
 if(!Number.isFinite(observed)||observed>source)return false;
 // After rollover a physical move becomes ordinary prior-release work. It
 // has a release day, not the timestamp of a block or occupancy recheck.
 const prior=item.priorReleaseDate;
 const recheck=item.readinessReason==='PRIOR_RELEASE'&&identity.sourceDate<context.date&&
  !row.cleaningObstruction&&!item.entryHold&&!item.confirmedCheckIn&&
  (item.conditionCheck||item.conditionCheckAfter
   ? Boolean(item.conditionCheck)&&Date.parse(item.conditionCheckAfter||'')>observed&&Date.parse(item.conditionCheckAfter||'')<=source
   : !!prior&&prior>=identity.sourceDate&&prior>=operatingDateFor(new Date(observed))&&prior<context.date&&
     Number.isFinite(Date.parse(prior))&&new Date(prior).toISOString().slice(0,10)===prior);
 const exactReleasedBed=item.id===`turnover-${context.date}-${identity.unitId}`+(recheck?'_prior':'')&&item.kind==='TURNOVER'&&item.ownerFunction==='Cleaning'
  &&Boolean(item.reservationID)&&item.houseRoomId===row.roomId
  &&['EXACT_ID','EXACT_LABEL'].includes(item.mappingConfidence||'')
  &&item.roomOccupied===false&&item.roomBlocked===false
  &&item.workReleased===true&&item.releaseState==='RELEASED'&&item.sourceObservedAt===context.asOf;
 if(!exactReleasedBed)return false;
 // A newer confirmed checkout of this same physical bed owns the existing
 // Cleaning cycle; an earlier untouched observation is not a second handoff.
 if(recheck||identity.sourceDate<context.date&&item.readinessReason==='DEPARTURE')return true;
 return item.readinessReason==='ROOM_MOVE'&&Number.isFinite(changed)&&changed<=source
  &&Boolean(item.roomMoveId?.startsWith(`room-move:${context.date}:${item.reservationID}:`))
  &&item.previousRoomIDs?.includes(identity.unitId)===true
  &&item.requirementSourceRef===`${item.id}:move:${item.roomMoveId}`;
}
