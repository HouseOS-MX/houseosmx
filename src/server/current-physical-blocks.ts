import type {CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
import {cloudbedsWorkScope,normalizeCloudbedsWorkRecord} from '@/domain/cloudbeds-work';
import type {GuestCase} from '@/domain/types';
import {openBedBlockUnitIds} from '@/domain/front-desk-controls';
import {getSharedDocumentRaw,readSharedDocumentFields} from './house-store';

/** Saved-only operational projection. Cleaning receives unit IDs, never Guest
 * records, reservation IDs, reconciliation notes, or actor identities. */
export async function currentPhysicalBlocks(queue:CloudbedsWorkQueue):Promise<NonNullable<CloudbedsWorkQueue['physicalBlocks']>>{
 try{
  const [projection,workRecord]=await Promise.all([
   readSharedDocumentFields('house',['guestCases']),
   getSharedDocumentRaw(cloudbedsWorkScope(queue.date))
  ]);
  let house=projection?.state as {guestCases?:GuestCase[]}|undefined;
  // Older documents rely on the full reader's collection normalization.
  if(projection&&!Array.isArray(house?.guestCases)){
   house=(await getSharedDocumentRaw('house'))?.state as typeof house;
  }
  if(!house||!Array.isArray(house.guestCases))return{status:'UNAVAILABLE',unitIds:null};
  const work=normalizeCloudbedsWorkRecord(workRecord?.state);
  return{status:'CURRENT',unitIds:[...openBedBlockUnitIds(house.guestCases,{date:queue.date,asOf:queue.asOf,items:queue.turnover,work})].sort()};
 }catch{return{status:'UNAVAILABLE',unitIds:null};}
}
