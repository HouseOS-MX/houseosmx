import {trainingContextForQueue,trainingTurnoverLabel} from './turnover-training';
import {workRisk,type CloudbedsWorkQueue,type CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {turnoverGovernanceIssue} from "./turnover-governance";
import {effectiveCloudbedsWorkState} from "@/domain/cloudbeds-readiness";

export type TurnoverProgressStats={
  total:number;
  waiting:number;
  cleaning:number;
  inspection:number;
  ready:number;
  atRisk:number;
  sameDay:number;
  percent:number|null;
  unknown?:number;
};

export function turnoverProgressStats(queue:CloudbedsWorkQueue|null,work:Record<string,CloudbedsWorkState>,blockedUnitIDs:ReadonlySet<string>=new Set(),at=new Date()):TurnoverProgressStats{
  const items=(queue?.turnover??[]).filter(item=>item.kind==="TURNOVER");
  let waiting=0,cleaning=0,inspection=0,ready=0,atRisk=0,sameDay=0,unknown=0;
  for(const item of items){
    if(turnoverGovernanceIssue(queue,item)){unknown+=1;continue;}
    const blocked=Boolean(item.roomID&&blockedUnitIDs.has(item.roomID));
    const state=effectiveCloudbedsWorkState(item,work[item.id]??{status:"OPEN",evidence:[]},blocked),status=state.status;
    if(status==="VERIFIED")ready+=1;
    else if(trainingTurnoverLabel(item,state,trainingContextForQueue(queue),at,blocked)==='TURNOVER')waiting+=1;
    else if(status==="SUBMITTED"||trainingTurnoverLabel(item,state,trainingContextForQueue(queue),at,blocked)==="AWAITING_INSPECTION")inspection+=1;
    else if(status==="IN_PROGRESS"||status==="REJECTED")cleaning+=1;
    else waiting+=1;
    if(status!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,status)))atRisk+=1;
    if(status!=="VERIFIED"&&item.priority==="SAME_DAY_ARRIVAL")sameDay+=1;
  }
  const total=items.length;
  return{total,waiting,cleaning,inspection,ready,atRisk,sameDay,percent:unknown?null:total?Math.round((ready/total)*100):0,...(unknown?{unknown}:{})};
}
