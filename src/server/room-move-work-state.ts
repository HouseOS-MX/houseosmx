import {effectiveCloudbedsWorkState} from "@/domain/cloudbeds-readiness";
import {cloudbedsWorkScope,normalizeCloudbedsWorkRecord,type CloudbedsWorkItem,type CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {openBedBlockUnitIds} from "@/domain/front-desk-controls";
import type {GuestCase} from "@/domain/types";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";

export async function persistRoomMoveWorkInvalidations(date:string,items:CloudbedsWorkItem[]){
 const moved=items.filter(item=>item.kind==="TURNOVER"||item.kind==="ARRIVAL_READY");
 const house=(await getSharedDocument("house"))?.state as {guestCases?:GuestCase[]}|undefined;
 const blocked=openBedBlockUnitIds(house?.guestCases||[]);
 if(!moved.length)return{} as Record<string,CloudbedsWorkState>;
 const scope=cloudbedsWorkScope(date);
 for(let attempt=0;attempt<5;attempt++){
  const doc=await getSharedDocument(scope),current=normalizeCloudbedsWorkRecord(doc?.state);let changed=false;const next={...current};
  for(const item of moved){
   const stored=current[item.id]??{status:"OPEN",evidence:[]};
   const effective=effectiveCloudbedsWorkState(item,stored,Boolean(item.roomID&&blocked.has(item.roomID)));
   if(JSON.stringify(effective)===JSON.stringify(stored))continue;
   next[item.id]=effective;changed=true;
  }
  if(!changed)return current;
  const saved=await saveSharedDocument(scope,next,doc?.revision||0,"SYSTEM · Cloudbeds room move invalidation");
  if(saved.ok)return next;
 }
 throw new Error("Room-move work state changed concurrently and could not be invalidated safely.");
}
