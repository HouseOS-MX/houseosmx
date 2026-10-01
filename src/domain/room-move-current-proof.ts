import type {Requirement} from './requirement';
import type {RequirementCurrentContext} from './requirement-current-demand';

/** Proof of a standing blocked-unit obligation, not proof that a move occurred
 * or that a bed was cleaned. Missing READY evidence never releases this block. */
export function roomMoveCurrentProof(row:Requirement,context:RequirementCurrentContext){
 const match=/^FD-AUTO-MOVE-([^-]+)-(\d+-\d+)-(\d{4}-\d{2}-\d{2})$/.exec(row.sourceRef);
 const guest=context.guestCases.find(item=>item.id===(row.guestCaseId||row.sourceRef));
 const reservationID=match?.[1]||null,unitId=match?.[2]||null,serviceDate=match?.[3]||null;
 const unit=unitId?context.source?.physicalUnits?.[unitId]:undefined;
 const missingEvidence:string[]=[];
 if(!match)missingEvidence.push('Valid dated reservation / exact Cloudbeds unit identity.');
 if(!guest||guest.id!==row.sourceRef||guest.reservationID!==reservationID)missingEvidence.push('Matching canonical guest case / reservation identity.');
 if(!unit?.houseRoomId||!['EXACT_ID','EXACT_LABEL'].includes(unit.mappingConfidence))missingEvidence.push('Authoritative exact Cloudbeds unit to House OS room mapping.');
 if(unit?.houseRoomId&&(row.roomId!==unit.houseRoomId||guest?.roomId!==unit.houseRoomId))missingEvidence.push('Consistent Requirement / case / mapped House OS room identity.');
 if(!guest||guest.status==='RESOLVED'||!unitId||!guest.blockedUnitIds?.includes(unitId))missingEvidence.push('Standing canonical unresolved block on the exact unit.');
 if(guest&&(row.policy.guestCaseVersion??0)>(guest.lifecycleVersion??0))missingEvidence.push('Guest case lifecycle version at least as recent as its Requirement.');
 const established=missingEvidence.length===0;
 return{established,classification:established?'CURRENT' as const:'STILL AMBIGUOUS' as const,reservationID,unitId,serviceDate,missingEvidence,
  reason:established?'Canonical unresolved block on the exact mapped unit remains current until Cleaning and independent Front Desk READY verification resolve it.':'Exact room-move consequence is not fully established; retain current work and reconcile the missing evidence.'};
}
