import {apapacho} from '@/config/properties/apapacho';
import {operatingDateFor} from '@/domain/operating-day';
import {completeRoomChecks,type DormReview,type DormReviews} from '@/domain/dorm-inspection';
import {getSharedDocument,type RoomMoveWrite} from './house-store';

const validRoom=(id:string)=>apapacho.rooms.some(room=>room.id===id&&room.kind==='DORM');
type Entry=DormReview&{actorId:string};
export async function readDormDay(){
 const day=operatingDateFor(),scope='dorm-inspections-8335835769864192-'+day;
 const document=await getSharedDocument(scope);
 const entries:Entry[]=document?document.state as Entry[]:[];
 if(!Array.isArray(entries))throw Error('Dorm inspection history unavailable.');
 const rooms:DormReviews={};
 for(const entry of entries){
  if(!entry||!validRoom(entry.room)||entry.day!==day||!entry.by||!entry.actorId||!entry.workId||
    !Number.isFinite(Date.parse(entry.at))||operatingDateFor(new Date(entry.at))!==day||
    entry.version!==(rooms[entry.room]?.version??0)+1||(!entry.failure&&!completeRoomChecks(entry.checks)))
   throw Error('Dorm inspection history needs review.');
  const {actorId:_,...review}=entry;
  rooms[entry.room]=review;
 }
 return {day,rooms,entries,scope,expectedRevision:document?.revision??0};
}

// First pass and bed sign-off share a transaction. A later sign-off asserts
// the same revision, so a concurrent failure can never slip past a cached pass.
export function planDormReview(book:Awaited<ReturnType<typeof readDormDay>>,room:string,workId:string,
 input:unknown,user:{id:string;displayName:string},mode:'BED'|'FAIL'|'RECHECK',reason?:string){
 const last=book.rooms[room],version=last?.version??0;
 const data=input as {room?:string;day?:string;version?:number;checks?:unknown};
 if(!validRoom(room)||!data||data.room!==room||data.day!==book.day||book.day!==operatingDateFor()||data.version!==version)
  throw Error('Dorm inspection changed. Refresh and review the current room result.');
 const {scope,expectedRevision}=book;
 if(mode==='BED'&&last){
  if(last.failure)throw Error('Reinspect the dorm after resolving the failed room check.');
  return {review:last,write:{scope,expectedRevision,assertOnly:true} as RoomMoveWrite};
 }
 if(mode==='RECHECK'&&!last)throw Error('Complete the first dorm inspection with a bed.');
 const failure=mode==='FAIL'?reason?.trim():undefined;
 if(mode==='FAIL'&&!failure)throw Error('Describe the failed dorm check.');
 if(!failure&&!completeRoomChecks(data.checks))throw Error('Complete all 12 shared dorm checks.');
 const review:DormReview={room,day:book.day,version:version+1,workId,by:user.displayName,at:new Date().toISOString(),
  checks:failure?[]:data.checks as string[],...(failure?{failure}:{})};
 return {review,write:{scope,expectedRevision,state:[...book.entries,{...review,actorId:user.id}]} as RoomMoveWrite};
}
