import {cloudbedsWorkScope,normalizeCloudbedsWorkRecord} from "@/domain/cloudbeds-work";
import {carryHousekeepingWorkRecord,includeCarriedHousekeepingWork} from "@/domain/housekeeping-rollover";
import {getCloudbedsOperationsQueue} from "@/server/cloudbeds-operations";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";

export async function carryHousekeepingCurrentWork(previousDate:string,targetDate:string,actor:string){
 if(!previousDate||!targetDate||previousDate===targetDate)return 0;
 const previous=normalizeCloudbedsWorkRecord((await getSharedDocument(cloudbedsWorkScope(previousDate)))?.state);
 const carryable=Object.values(previous).filter(state=>state.workItem&&["IN_PROGRESS","SUBMITTED","REJECTED"].includes(state.status));
 if(!carryable.length)return 0;
 for(let attempt=0;attempt<3;attempt++){
  const currentDoc=await getSharedDocument(cloudbedsWorkScope(targetDate));
  const current=normalizeCloudbedsWorkRecord(currentDoc?.state);
  const next=carryHousekeepingWorkRecord(previous,current,previousDate);
  if(JSON.stringify(next)===JSON.stringify(current))return carryable.length;
  const saved=await saveSharedDocument(cloudbedsWorkScope(targetDate),next,currentDoc?.revision||0,actor);
  if(saved.ok)return carryable.length;
 }
 throw new Error("Housekeeping current work changed during the 07:00 carry. Try again.");
}

export async function getCurrentHousekeepingOperationsQueue(){
 const queue=await getCloudbedsOperationsQueue();
 const current=normalizeCloudbedsWorkRecord((await getSharedDocument(cloudbedsWorkScope(queue.date)))?.state);
 return includeCarriedHousekeepingWork(queue,current);
}
