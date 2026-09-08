import {compareCloudbedsTurnoverRoute,type CloudbedsWorkQueue,type CloudbedsWorkState} from "@/domain/cloudbeds-work";

const unfinished=new Set<CloudbedsWorkState["status"]>(["IN_PROGRESS","SUBMITTED","REJECTED"]);
const updated=(state:CloudbedsWorkState)=>state.updatedAt?Date.parse(state.updatedAt):0;

/** Carry only work an operator already acted on. OPEN demand is re-derived from
 * current Cloudbeds truth; VERIFIED work is never copied into a new day. */
export function carryHousekeepingWorkRecord(previous:Record<string,CloudbedsWorkState>,current:Record<string,CloudbedsWorkState>,previousDate:string){
 const next={...current};
 for(const [id,state] of Object.entries(previous)){
  if(!unfinished.has(state.status)||!state.workItem)continue;
  const existing=next[id];
  if(existing&&updated(existing)>=updated(state))continue;
  next[id]={...state,carriedFromDate:state.carriedFromDate||previousDate,workItem:{...state.workItem}};
 }
 return next;
}

export function includeCarriedHousekeepingWork<T extends CloudbedsWorkQueue>(queue:T,record:Record<string,CloudbedsWorkState>):T{
 const existing=new Set(queue.turnover.map(item=>item.id));
 const carried=Object.values(record).filter(state=>Boolean(state.carriedFromDate&&unfinished.has(state.status)&&state.workItem&&!existing.has(state.workItem.id))).map(state=>state.workItem!);
 if(!carried.length)return queue;
 const turnover=[...queue.turnover,...carried].sort(compareCloudbedsTurnoverRoute);
 const mapped=turnover.filter(item=>item.kind==="TURNOVER");
 return{...queue,turnover,counts:{...queue.counts,turnoverItems:mapped.length,mappedTurnovers:mapped.filter(item=>item.mappingConfidence!=="UNMAPPED").length,sameDayTurnarounds:mapped.filter(item=>item.priority==="SAME_DAY_ARRIVAL").length}} as T;
}
