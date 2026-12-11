import {requestOverviewSource} from './use-overview-source';
import {operatingDateFor} from '@/domain/operating-day';
import {birthdayCalendarDate} from '@/domain/birthday-activation';

type FrontDeskSource='/api/integrations/cloudbeds/operations'|'/api/integrations/cloudbeds/operations?view=inventory-map'|'/api/integrations/cloudbeds/today'|'/api/integrations/cloudbeds/today?houseCondition=1';
export const FRONT_DESK_QUEUE_SOURCE='/api/integrations/cloudbeds/operations?view=inventory-map' as const;
let explicitRead=0;
type DeskRead<T>={ok:boolean;status:number;body:T};
async function readInspectionFrames<T>(response:Response,publish:(value:DeskRead<T>)=>void):Promise<DeskRead<T>>{
 const reader=response.body?.getReader();
 if(!reader)throw Error('Inspection response unavailable.');
 const decoder=new TextDecoder();
 let pending='',queue:T|undefined,result:DeskRead<T>|undefined;
 try{
  while(true){
   const {done,value}=await reader.read();
   pending+=decoder.decode(value,{stream:!done});
   let end=pending.indexOf('\n');
   while(end>=0){
    const frame=JSON.parse(pending.slice(0,end));
    pending=pending.slice(end+1);
    if(frame.type==='queue'&&!queue&&frame.queue?.ok){
     queue=frame.queue as T;
     publish({ok:true,status:200,body:{...queue,inventoryMapPending:true}});
    }else if(frame.type==='map'&&queue&&!result){
     result={ok:true,status:200,body:{...queue,inventoryMap:frame.inventoryMap}};
    }else if(frame.type==='error'){
     return {ok:false,status:frame.status,body:{ok:false} as T};
    }else throw Error('Invalid inspection response.');
    end=pending.indexOf('\n');
   }
   if(done)break;
  }
  if(!result||pending.trim())throw Error('Inspection response incomplete.');
  return result;
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}

/** In-flight reads only, partitioned by the existing authenticated generation.
 * One departing consumer cannot cancel another; no completed/source cache. */
export function readFrontDeskSource<T>(url:FrontDeskSource,signal?:AbortSignal,fresh=false,onProgress?:(value:DeskRead<T>)=>void){
 const now=new Date(),dateScope=`${operatingDateFor(now)}:${birthdayCalendarDate(now.toISOString())}`;
 return requestOverviewSource<{ok:boolean;status:number;body:T}>(`front-desk-source:${dateScope}:${url}${fresh?`:explicit:${++explicitRead}`:''}`,async (sharedSignal,publish)=>{
  const queueView=url===FRONT_DESK_QUEUE_SOURCE;
  const response=await fetch(url,{...(queueView?{headers:{accept:'application/x-ndjson'}}:{}),cache:'no-store',signal:AbortSignal.any([sharedSignal,AbortSignal.timeout(45000)])});
  if(queueView&&response.ok&&response.headers?.get?.('content-type')?.includes('application/x-ndjson'))return readInspectionFrames<T>(response,publish);
  const body=await response.json() as T;
  return{ok:response.ok,status:response.status,body};
 },undefined,{signal,onProgress});
}
