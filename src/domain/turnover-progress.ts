import {workRisk,type CloudbedsWorkQueue,type CloudbedsWorkState} from "@/domain/cloudbeds-work";

export type TurnoverProgressStats={
  total:number;
  waiting:number;
  cleaning:number;
  inspection:number;
  ready:number;
  atRisk:number;
  sameDay:number;
  percent:number;
};

export function turnoverProgressStats(queue:CloudbedsWorkQueue|null,work:Record<string,CloudbedsWorkState>):TurnoverProgressStats{
  const items=(queue?.turnover??[]).filter(item=>item.kind==="TURNOVER");
  let waiting=0,cleaning=0,inspection=0,ready=0,atRisk=0,sameDay=0;
  for(const item of items){
    const status=work[item.id]?.status??"OPEN";
    if(status==="VERIFIED")ready+=1;
    else if(status==="SUBMITTED")inspection+=1;
    else if(status==="IN_PROGRESS"||status==="REJECTED")cleaning+=1;
    else waiting+=1;
    if(status!=="VERIFIED"&&["OVERDUE","CRITICAL","AT_RISK"].includes(workRisk(item,status)))atRisk+=1;
    if(status!=="VERIFIED"&&item.priority==="SAME_DAY_ARRIVAL")sameDay+=1;
  }
  const total=items.length;
  return{total,waiting,cleaning,inspection,ready,atRisk,sameDay,percent:total?Math.round((ready/total)*100):0};
}
