import type {CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
import {cloudbedsWorkScope,normalizeCloudbedsWorkRecord} from '@/domain/cloudbeds-work';
import type {GuestCase} from '@/domain/types';
import {openBedBlockUnitIds} from '@/domain/front-desk-controls';
import {getSharedDocumentsRaw} from './house-store';

/** Saved-only operational projection. Cleaning receives unit IDs, never Guest
 * records, reservation IDs, reconciliation notes, or actor identities. */
export async function currentPhysicalBlocks(queue:CloudbedsWorkQueue):Promise<NonNullable<CloudbedsWorkQueue['physicalBlocks']>>{
 try{
  const docs=await getSharedDocumentsRaw(['house',cloudbedsWorkScope(queue.date)]),house=docs.get('house')?.state as {guestCases?:GuestCase[]}|undefined;
  if(!house||!Array.isArray(house.guestCases))return{status:'UNAVAILABLE',unitIds:null};
  const work=normalizeCloudbedsWorkRecord(docs.get(cloudbedsWorkScope(queue.date))?.state);
  return{status:'CURRENT',unitIds:[...openBedBlockUnitIds(house.guestCases,{date:queue.date,asOf:queue.asOf,items:queue.turnover,work})].sort()};
 }catch{return{status:'UNAVAILABLE',unitIds:null};}
}
