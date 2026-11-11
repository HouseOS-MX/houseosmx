import type {GuestCase} from './types';
import type {CloudbedsWorkItem,CloudbedsWorkState} from './cloudbeds-work';
import {turnoverAcceptanceRecord} from './turnover-acceptance';
import {effectiveCloudbedsWorkState} from './cloudbeds-readiness';

export type RoomMoveCommissioningDisposition={
 schemaVersion:1;kind:'DEVELOPMENT_HISTORY';propertyId:'8335835769864192';sourceDate:string;cutoffDay:string;
 requestId:string;actorUserId:string;actor:string;recordedAt:string;reason:string;originalCaseFingerprint:string;
 caseVersion:number;originalStatus:'OPEN';unitId:string;reservationID:string;sourceScope:string;
 sourceRevision:number;sourceConfirmedAt:string;requirementIds:string[];physicalReadiness:'UNCONFIRMED';
};
export function automaticRoomMoveIdentity(row:GuestCase){
 const m=/^FD-AUTO-MOVE-([^-]+)-(\d+-\d+)-(\d{4}-\d{2}-\d{2})$/.exec(row.id);
 if(!m||m[1]!==row.reservationID||row.category!=='Room move turnover'||row.immediateAction!=='AUTO_DETECTED · Room move turnover'
  ||row.blockedUnitIds?.length!==1||row.blockedUnitIds[0]!==m[2]||!/^room-\d+$/.test(row.roomId||''))return null;
 if(!Number.isFinite(Date.parse(m[3]+'T12:00:00Z'))||new Date(m[3]+'T12:00:00Z').toISOString().slice(0,10)!==m[3])return null;
 return{reservationID:m[1],unitId:m[2],sourceDate:m[3]};
}
export function roomMoveHumanProtection(row:GuestCase){
 return row.status!=='OPEN'||row.severity!=='medium'||Boolean(row.containment||row.conduct||row.noShow)
  ||row.guestOutcome!=='UNKNOWN'||Boolean(row.operationalOutcome&&row.operationalOutcome!=='UNCONFIRMED')
  ||Boolean(row.followUpStatus&&row.followUpStatus!=='NOT_REQUIRED')||Boolean(row.followUpDue||row.followUpNote||row.operationalOutcomeNote||row.operationalOutcomeAt||row.guestOutcomeAt)
  ||Boolean(row.lifecycleHistory?.length||row.followUpHistory?.length||row.humanAttribution&&(Object.keys(row.humanAttribution).length>0))
  ||(row.lifecycleVersion??0)!==0;
}
/** Exact unstarted engine materialization is a projection, not human work.
 * Keep its canonical row/history; every other referenced task stays protected. */
export function untouchedAutomaticRoomMoveTask(value:unknown,requirementId:string,checklistId?:string){
 if(!value||typeof value!=='object'||Array.isArray(value)||!checklistId)return false;
 const t=value as Record<string,unknown>,empty=(v:unknown)=>v===undefined||v===null||Array.isArray(v)&&v.length===0;
 return t.source==='REQUIREMENT'&&t.requirementId===requirementId&&t.sourceRef===requirementId
  &&t.checklistId===checklistId&&typeof t.checklistItemId==='string'&&Boolean(t.checklistItemId)
  &&t.id===`requirement:${requirementId}:${t.checklistItemId}`&&t.status==='OPEN'
  &&empty(t.evidence)&&empty(t.performedByUserIds)&&!t.assignedPersonId&&!t.submittedByUserId&&!t.verifiedByUserId&&!t.verifier&&!t.rejectionReason
  &&t.verifiedAt==null&&t.recoveryVerification==null
  &&(!t.humanAttribution||typeof t.humanAttribution==='object'&&Object.keys(t.humanAttribution).length===0);
}
/** Server-owned administrative history, not a factual resolution. New human
 * lifecycle activity invalidates its active-queue exclusion conservatively. */
export function commissioningRoomMoveHistory(row:GuestCase):RoomMoveCommissioningDisposition|null{
 const d=row.commissioningDisposition,id=automaticRoomMoveIdentity(row);
 if(!d||!id||roomMoveHumanProtection(row)||d.schemaVersion!==1||d.kind!=='DEVELOPMENT_HISTORY'||d.propertyId!=='8335835769864192'
  ||d.sourceDate!==id.sourceDate||d.unitId!==id.unitId||d.reservationID!==id.reservationID||d.originalStatus!=='OPEN'
  ||d.caseVersion!==(row.lifecycleVersion??0)||d.physicalReadiness!=='UNCONFIRMED'||!(d.sourceDate<d.cutoffDay)
  ||!/^\d{4}-\d{2}-\d{2}$/.test(d.cutoffDay)||!Number.isFinite(Date.parse(d.cutoffDay+'T12:00:00Z'))
  ||!d.requestId||!d.actorUserId||!d.actor||typeof d.reason!=='string'||d.reason.trim().length<8||!Number.isFinite(Date.parse(d.recordedAt))
  ||!Number.isFinite(Date.parse(d.sourceConfirmedAt))||!Number.isSafeInteger(d.sourceRevision)||d.sourceRevision<1
  ||d.sourceScope!=='canonical:8335835769864192:pms-today'||!Array.isArray(d.requirementIds)||!d.requirementIds.every(v=>typeof v==='string')
  ||!/^[0-9a-f]{32}$/.test(d.originalCaseFingerprint))return null;
 return d;
}
/** Administrative history never constitutes physical acceptance. Only complete
 * current turnover acceptance can remove UNKNOWN readiness. No source reads. */
export function commissioningUnconfirmedUnitIds(cases:GuestCase[],items:CloudbedsWorkItem[]=[],work:Record<string,CloudbedsWorkState>={},operatingDate?:string){
 const unknown=new Set(cases.flatMap(row=>commissioningRoomMoveHistory(row)?.unitId?[row.commissioningDisposition!.unitId]:[]));
 if(!operatingDate)return unknown;
 for(const item of items){
  if(!item.roomID||!unknown.has(item.roomID)||item.kind!=='TURNOVER'||!item.id.startsWith(`turnover-${operatingDate}-`)
   ||item.roomOccupied!==false||item.roomBlocked!==false||item.workReleased===false||item.mappingConfidence==='UNMAPPED')continue;
  const saved=work[item.id],acceptance=turnoverAcceptanceRecord(saved?.acceptance);
  if(!saved||effectiveCloudbedsWorkState(item,saved).status!=='VERIFIED'||!acceptance||!saved.verifier
   ||acceptance.verifiedBy!==saved.verifier||!Number.isFinite(Date.parse(acceptance.verifiedAt)))continue;
  const dates=cases.filter(row=>commissioningRoomMoveHistory(row)?.unitId===item.roomID).map(row=>row.commissioningDisposition!.sourceDate);
  if(dates.every(date=>date<operatingDate)&&Date.parse(acceptance.verifiedAt)>=Date.parse(operatingDate+'T00:00:00Z'))unknown.delete(item.roomID);
 }
 return unknown;
}
