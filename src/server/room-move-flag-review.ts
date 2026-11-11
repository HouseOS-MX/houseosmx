import {createHash} from 'node:crypto';
import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import type {GuestCase} from '@/domain/types';
import type {RoomMoveEvent} from '@/domain/room-move';
import {LIVE_REFRESH_MS} from '@/server/live-source-policy';

const PROPERTY='8335835769864192';
const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const identity=(row:GuestCase)=>{
 const match=/^FD-AUTO-MOVE-([^-]+)-(\d+-\d+)-(\d{4}-\d{2}-\d{2})$/.exec(row.id);
 return match?{reservationID:match[1],unitId:match[2],date:match[3]}:null;
};
export const roomMoveCaseFingerprint=(row:GuestCase)=>digest(row);
type LinkedWork={id:string;guestCaseId?:string;sourceRef:string;status:string;assignedPersonId?:string;evidenceIds:string[];verification?:unknown};
type Unit={id:string;houseRoomId:string;occupied:boolean|null;blocked:boolean|null};
/** A trusted saved-source adapter must resolve this evidence. An Owner's note,
 * a missing reservation, a newer occupant or an old date is not a retraction.
 * No HTTP route or Production writer is registered by this review package. */
export type SavedAssignmentRetraction={
 id:string;propertyId:string;caseId:string;caseFingerprint:string;reservationID:string;unitId:string;
 sourceRef:string;observedAt:string;authoritative:true;current:true;
 result:'ORIGINAL_ASSIGNMENT_CHANGE_DISPROVED';
};
export type RoomMoveFlagReviewInput={
 propertyId:string;modePropertyId:string;mode:string;houseRevision:number;modeRevision:number;reviewedAt:string;
 source:{scope:string;revision:number;propertyId:string;freshness:string;confirmedAt:string;operatingDate:string;units:Unit[];currentReservationIds:string[]};
 cases:GuestCase[];moves:RoomMoveEvent[];linkedWork:LinkedWork[];humanTouchedCaseIds:string[];
 retractions:SavedAssignmentRetraction[];
};
export type FlagClassification='CURRENT_SOURCE'|'PROTECTED_HUMAN_OR_SAFETY'|'HISTORICAL_MOVE_WITHOUT_RELEASE'|'INSUFFICIENT_EVIDENCE'|'PROVEN_SOURCE_ERROR';
export function previewRoomMoveFlagRetirement(input:RoomMoveFlagReviewInput){
 const age=Date.parse(input.reviewedAt)-Date.parse(input.source.confirmedAt);
 const sourceSafe=input.propertyId===PROPERTY&&input.modePropertyId===PROPERTY&&input.source.propertyId===PROPERTY
  &&input.source.scope===`canonical:${PROPERTY}:pms-today`&&input.source.freshness==='LIVE'
  &&Number.isFinite(age)&&age>=0&&age<=LIVE_REFRESH_MS;
 const sourceGate=sourceSafe&&input.mode==='DEVELOPMENT';
 const cases=input.cases.filter(row=>row.status!=='RESOLVED'&&(row.blockedUnitIds?.length??0)>0);
 const decisions=cases.map(row=>{
  const parsed=identity(row),units=row.blockedUnitIds||[],linked=input.linkedWork.filter(r=>r.guestCaseId===row.id||r.sourceRef===row.id);
  const base={caseId:row.id,unitIds:[...units],requirementIds:linked.map(r=>r.id).sort(),fingerprint:roomMoveCaseFingerprint(row)};
  const result=(classification:FlagClassification,reason:string,evidenceRef?:string)=>({...base,classification,reason,evidenceRef});
  // These protections outrank all source-only cleanup evidence.
  if(row.containment||row.conduct||row.noShow||['high','critical'].includes(row.severity)
   ||(row.followUpStatus&&row.followUpStatus!=='NOT_REQUIRED')||row.followUpDue||row.guestOutcome!=='UNKNOWN'
   ||(row.operationalOutcome&&row.operationalOutcome!=='UNCONFIRMED')||row.followUpNote||row.operationalOutcomeNote
   ||row.operationalOutcomeAt||row.guestOutcomeAt
   ||row.lifecycleHistory?.length||row.followUpHistory?.length||row.humanAttribution
   ||input.humanTouchedCaseIds.includes(row.id)||row.status!=='OPEN'
   ||linked.some(r=>r.status!=='OPEN'||r.assignedPersonId||r.evidenceIds.length||r.verification))
   return result('PROTECTED_HUMAN_OR_SAFETY','Human activity, an independent hold or linked execution/evidence remains protected.');
  if(!sourceGate||!parsed||row.category!=='Room move turnover'||row.immediateAction!=='AUTO_DETECTED · Room move turnover'
   ||parsed.reservationID!==row.reservationID||units.length!==1||units[0]!==parsed.unitId
   ||!Number.isFinite(Date.parse(row.time))||!input.source.units.some(u=>u.id===parsed.unitId&&u.houseRoomId===row.roomId))
   return result('INSUFFICIENT_EVIDENCE','Fresh property-scoped source, exact automatic-case provenance, unit mapping and original timestamp are required.');
  const unit=input.source.units.find(u=>u.id===parsed.unitId)!;
  if(unit.blocked===true)return result('PROTECTED_HUMAN_OR_SAFETY','The authoritative PMS retains an independent physical block.');
  if(unit.blocked!==false||unit.occupied===null)return result('INSUFFICIENT_EVIDENCE','Current physical occupancy/block evidence is unknown.');
  const physicalMoves=input.moves.filter(m=>m.reservationID===parsed.reservationID&&m.operatingDate===parsed.date
   &&m.fromPhase==='IN_HOUSE'&&m.toPhase==='IN_HOUSE'&&m.removedUnits.some(u=>u.roomID===parsed.unitId)&&m.addedUnits.length>0);
  if(input.source.currentReservationIds.includes(parsed.reservationID))return result('CURRENT_SOURCE','The exact originating reservation is currently checked in; retain its recorded turnover obligation.');
  const retraction=input.retractions.find(r=>r.propertyId===PROPERTY&&r.caseId===row.id&&r.caseFingerprint===base.fingerprint
   &&r.reservationID===parsed.reservationID&&r.unitId===parsed.unitId&&r.authoritative===true&&r.current===true
   &&r.result==='ORIGINAL_ASSIGNMENT_CHANGE_DISPROVED'&&Boolean(r.id&&r.sourceRef)
   &&Number.isFinite(Date.parse(r.observedAt))&&Date.parse(r.observedAt)>=Date.parse(row.time));
  // Contradictory evidence requires review, never an automatic decision.
  if(retraction&&!physicalMoves.length)return result('PROVEN_SOURCE_ERROR','An exact authoritative source retraction disproves the original assignment change.',retraction.sourceRef);
  if(physicalMoves.length)return result('HISTORICAL_MOVE_WITHOUT_RELEASE','A retained in-house physical assignment change exists; no authoritative release is established.');
  return result('INSUFFICIENT_EVIDENCE','The original source comparison or authoritative retraction is not retained. Absence, age and subsequent occupancy do not establish clearance.');
 });
 const eligible=decisions.filter(row=>row.classification==='PROVEN_SOURCE_ERROR');
 const beforeUnits=[...new Set(cases.flatMap(row=>row.blockedUnitIds||[]))].sort();
 const selected=new Set(eligible.map(row=>row.caseId));
 const afterUnits=[...new Set(cases.filter(row=>!selected.has(row.id)).flatMap(row=>row.blockedUnitIds||[]))].sort();
 const fingerprint=digest(input); // Includes all linked protections, proofs and source revisions.
 return{propertyId:PROPERTY,sourceGate,fingerprint,houseRevision:input.houseRevision,modeRevision:input.modeRevision,
  sourceRevision:input.source.revision,confirmation:input.source.confirmedAt,decisions,eligible,
  before:{cases:cases.length,units:beforeUnits.length},proposedAfter:{cases:cases.length-eligible.length,units:afterUnits.length},
  preservedUnitIds:afterUnits,meaning:'SOURCE FLAG RETIREMENT ONLY — NOT CLEANING, READY OR GUEST RECOVERY'};
}
/** Prepare an explicit reviewed command, not a write. The eventual existing CAS
 * transaction must bind this exact fingerprint and append its mandatory audit.
 * Keeping this unregistered prevents a client from supplying its own evidence. */
export function prepareRoomMoveFlagRetirement(input:RoomMoveFlagReviewInput,command:{requestId:string;expectedActorId:string;previewFingerprint:string;caseIds:string[];reason:string},actor:{id:string;name:string;role:string;active:boolean;profile:AccessProfile},at:string){
 if(!actor.active||actor.role!=='Owner'||actor.id!==command.expectedActorId||!hasPropertyAccess(actor.profile,PROPERTY)
  ||!hasPermission(actor.profile,'SYSTEM_CONFIG_EDIT')||!hasPermission(actor.profile,'BED_DISCREPANCY_RECONCILE'))throw Error('Active Owner property and reconciliation authority required.');
 if(input.mode!=='DEVELOPMENT')throw Error('Source-flag retirement is restricted to DEVELOPMENT.');
 const preview=previewRoomMoveFlagRetirement(input);
 const age=Date.parse(at)-Date.parse(input.source.confirmedAt);
 if(!preview.sourceGate||!Number.isFinite(age)||age<0||age>LIVE_REFRESH_MS||preview.fingerprint!==command.previewFingerprint)throw Error('Source, case, mode or linked work changed or expired. Review a new preview; do not replay.');
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(command.requestId)
  ||command.reason.trim().length<10||command.reason.length>2000||!Number.isFinite(Date.parse(at)))throw Error('Valid request identity, timestamp and concrete reason required.');
 if(!command.caseIds.length||new Set(command.caseIds).size!==command.caseIds.length
  ||command.caseIds.some(id=>!preview.eligible.some(row=>row.caseId===id)))throw Error('Every selected case requires an exact proven source retraction.');
 const selected=preview.eligible.filter(row=>command.caseIds.includes(row.caseId));
 return{action:'RETIRE_SOURCE_BLOCK' as const,requestId:command.requestId,expectedHouseRevision:input.houseRevision,
  expectedModeRevision:input.modeRevision,expectedSourceRevision:input.source.revision,previewFingerprint:preview.fingerprint,
  mandatoryAudit:{action:'RETIRE_SOURCE_BLOCK',requestId:command.requestId,actorId:actor.id,actorName:actor.name,
   at,reason:command.reason.trim(),propertyId:PROPERTY,cases:selected.map(row=>({caseId:row.caseId,originalFingerprint:row.fingerprint,unitIds:row.unitIds,evidenceRef:row.evidenceRef,requirementIds:row.requirementIds})),
   disposition:'ORIGINAL SOURCE ERROR — HISTORY AND INDEPENDENT OBLIGATIONS PRESERVED'},
  preservation:{originalCases:true,originalStatusAndOutcomes:true,allRequirementReferences:true,otherCaseBlocks:true,pms:true,cleaningAndVerification:true}};
}
