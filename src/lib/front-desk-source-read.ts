import {requestOverviewSource} from './use-overview-source';
import {operatingDateFor} from '@/domain/operating-day';
import {birthdayCalendarDate} from '@/domain/birthday-activation';

type FrontDeskSource='/api/integrations/cloudbeds/operations'|'/api/integrations/cloudbeds/operations?view=inventory-map'|'/api/integrations/cloudbeds/today'|'/api/integrations/cloudbeds/today?houseCondition=1';
export const FRONT_DESK_QUEUE_SOURCE='/api/integrations/cloudbeds/operations?view=inventory-map' as const;
let explicitRead=0;
/** In-flight reads only, partitioned by the existing authenticated generation.
 * One departing consumer cannot cancel another; no completed/source cache. */
export function readFrontDeskSource<T>(url:FrontDeskSource,signal?:AbortSignal,fresh=false){
 const now=new Date(),dateScope=`${operatingDateFor(now)}:${birthdayCalendarDate(now.toISOString())}`;
 return requestOverviewSource<{ok:boolean;status:number;body:T}>(`front-desk-source:${dateScope}:${url}${fresh?`:explicit:${++explicitRead}`:''}`,async sharedSignal=>{
  const response=await fetch(url,{cache:'no-store',signal:AbortSignal.any([sharedSignal,AbortSignal.timeout(45000)])});
  const body=await response.json() as T;
  return{ok:response.ok,status:response.status,body};
 },undefined,{signal});
}
