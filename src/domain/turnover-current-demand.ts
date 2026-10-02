import {activeRequirement,type Requirement} from './requirement';
import type {RequirementCurrentContext} from './requirement-current-demand';

/** C2's exact current physical occurrence and its governed work state, not an
 * age heuristic or a union of unrelated terminal Requirements. */
export function turnoverCurrentDemand(stored:Requirement,context:RequirementCurrentContext,linkedRows?:ReadonlyMap<string,Requirement>){
 const ref=stored.sourceRef,evidence=context.source?.currentTurnovers?.[ref];
 if(stored.source!=='CLOUDBEDS'||!ref.startsWith('turnover-')||!evidence||['CANCELLED','SUPERSEDED'].includes(stored.status))return null;
 if(stored.policy.standardId!=='std-cloudbeds-turnover'||stored.policy.standardVersion!==1||stored.roomId!==evidence.houseRoomId||stored.subjectId!==evidence.houseRoomId)return null;
 const control=context.controls?.[stored.id];
 const linked=linkedRows||new Map((context.linkedRequirements||[]).map(row=>[row.id,row]));
 const protectedWork=control?.block||control?.dispute||control?.deferral||control?.dependencyIds?.length||stored.maintenanceId||stored.eventId||stored.policy.creationIssue
  ||(stored.relatedRequirementIds||[]).some(id=>!linked.has(id)||activeRequirement(linked.get(id)!));
 if(evidence.verifiedReady&&!protectedWork)return{completed:true,requirement:stored,reason:'The exact current turnover has complete independent physical READY acceptance; its retained Requirement stays available in history.'};
 const status:Requirement['status']=evidence.blocked?'BLOCKED':evidence.workStatus==='SUBMITTED'?'WAITING_VERIFICATION':evidence.workStatus==='VERIFIED'?'WAITING_VERIFICATION':evidence.workStatus;
 const reason=evidence.blocked?'The exact current physical unit remains blocked; READY cannot be inferred.':evidence.workStatus==='VERIFIED'?'Recorded work lacks complete independent READY acceptance; inspection remains required.':'The exact authoritative current turnover still requires cleaning or independent inspection; a retained terminal source status is not physical READY proof.';
 return{completed:false,requirement:{...stored,status,currentDemand:{projectionOnly:true as const,storedStatus:stored.status,sourceRef:ref,unitId:evidence.unitId,workStatus:evidence.workStatus,physicalExecutionBlocked:evidence.blocked,reason}},reason};
}

export function retainedRequirement(row:Requirement):Requirement{
 if(!row.currentDemand)return row;
 const {currentDemand,...stored}=row;return{...stored,status:currentDemand.storedStatus};
}
