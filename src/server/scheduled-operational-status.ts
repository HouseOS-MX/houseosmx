import {liveRefreshStatus} from './live-refresh-cadence';
import {LIVE_REFRESH_MS,LIVE_RETAIN_MS,sourceAge} from './live-source-policy';

export type OperationalReceipt={schemaVersion:1;kind:'FRONT_DESK'|'GUEST_CONTROLS';date:string;confirmedAt:string;value:Record<string,unknown>};
const propertyId=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';

/** Read the existing two-attempt producer receipt. No new cache, clock, source
 * refresh or reconciliation is created by a screen/session opening. */
export async function readScheduledOperationalReceipt(kind:OperationalReceipt['kind'],date:string){
 const {attempts}=await liveRefreshStatus(propertyId,'CLOUDBEDS');
 for(const [index,attempt] of attempts.entries()){
  const phase=Array.isArray(attempt.phases)?attempt.phases.find(p=>p.receipt?.kind===kind):undefined,receipt=phase?.receipt;
  if(!phase?.ok||!receipt||receipt.schemaVersion!==1||receipt.date!==date||!receipt.value||typeof receipt.value!=='object'||Array.isArray(receipt.value)||sourceAge(receipt.confirmedAt)>LIVE_RETAIN_MS)continue;
  // An unrelated optional Guest Intelligence failure does not invalidate a
  // successfully confirmed Front Desk phase from the same scheduled cycle.
  return{...receipt,state:index===0&&sourceAge(receipt.confirmedAt)<=LIVE_REFRESH_MS?'CURRENT' as const:'LAST_CONFIRMED' as const};
 }
 return null;
}
