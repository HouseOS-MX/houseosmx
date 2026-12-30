import type {CloudbedsWorkItem} from './cloudbeds-work';
import {inspectionRoom} from './turnover-room-standard';
import type {DormInput,DormReviews} from './dorm-inspection';

// Only group the physical beds returned by the existing inspection queue.
// Unknown or ambiguous labels stay on the individual inspection path.
export function dormRounds(queue:CloudbedsWorkItem[]) {
  const groups=new Map<string,CloudbedsWorkItem[]>();
  for(const item of queue){
    if(!item.roomID || !Number.isInteger(item.bedNumber) || Number(item.bedNumber)<=0)continue;
    const room=inspectionRoom(item);
    if(room?.kind!=='DORM')continue;
    if(!groups.has(room.id))groups.set(room.id,[]);
    groups.get(room.id)!.push(item);
  }
  const byId=new Map<string,CloudbedsWorkItem[]>();
  for(const beds of groups.values()){
    if(new Set(beds.map(b=>b.bedNumber)).size!==beds.length ||
       new Set(beds.map(b=>b.roomID)).size!==beds.length)continue;
    for(const bed of beds)byId.set(bed.id,beds);
  }
  return byId;
}

export type RoundBed={item:CloudbedsWorkItem; binding:string; hold:string; rework?:string; checking?:boolean; canReport?:boolean};
export type RoundResult={confirmed:number[]; pending:number[]; reason:string};

// Each request still has its own live authorization, source checks, atomic
// room assertion and receipt. Never retry a write with an unknown outcome.
export async function saveDormRound(beds:RoundBed[], input:DormInput, operations:{
  current:(bed:RoundBed)=>boolean;
  verify:(bed:RoundBed,dorm:DormInput)=>Promise<boolean>;
  readRoom:()=>Promise<DormReviews|undefined>;
}) : Promise<RoundResult> {
  const confirmed:number[]=[];
  let reason='',dorm=input;
  const room=beds.length?inspectionRoom(beds[0].item):undefined;
  if(!beds.length||room?.kind!=='DORM'||room.id!==input.room||
      dormRounds(beds.map(b=>b.item)).size!==beds.length||
      beds.some(b=>b.hold||inspectionRoom(b.item)?.id!==room.id)) {
    reason='Review the bed list before saving.';
  }else{
    for(const bed of beds){
      if(!operations.current(bed)){reason='The bed list or your access changed. Review the remaining beds.';break;}
      try{
        if(!await operations.verify(bed,dorm)){reason='Review the inspection result before continuing.';break;}
        confirmed.push(bed.item.bedNumber!);
        if(dorm.version===0){
          const review=(await operations.readRoom())?.[input.room];
          if(!review||review.failure||review.day!==input.day||review.version!==1||review.workId!==bed.item.id){
            reason='Shared dorm result changed or unavailable. Refresh to confirm it.';break;
          }
          dorm={...input,version:review.version,checks:[]};
        }
      }catch{reason='Save unconfirmed. Check the saved inspections before continuing.';break;}
    }
  }
  return {confirmed,pending:beds.slice(confirmed.length).map(b=>b.item.bedNumber!),reason};
}
