import type {CloudbedsWorkState} from './cloudbeds-work';
import {operatingDateFor} from './operating-day';
import {turnoverAcceptanceRecord} from './turnover-acceptance';

/** Saved complete inspections are daily facts, independent of the current turnover list.
 * This count is not current release authority or coverage of every possible arrival. */
export function completedBedInspections(work:Record<string,CloudbedsWorkState>,date:string,now:number):number|null{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(now))return null;
 const prefix=`turnover-${date}-`;
 return Object.entries(work).filter(([id,saved])=>{
  if(!id.startsWith(prefix)||id.length===prefix.length||saved.status!=='VERIFIED')return false;
  const receipt=turnoverAcceptanceRecord(saved.acceptance);
  if(!receipt)return false;
  const verifiedAt=Date.parse(receipt.verifiedAt);
  return Number.isFinite(verifiedAt)&&verifiedAt<=now&&operatingDateFor(new Date(verifiedAt))===date;
 }).length;
}
