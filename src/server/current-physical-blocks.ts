import type {CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
import {cloudbedsWorkScope,normalizeCloudbedsWorkRecord} from '@/domain/cloudbeds-work';
import {activeBlockingTurnoverDefects} from '@/domain/housekeeping-defects';
import type {ToolsState} from '@/domain/tools';
import type {GuestCase} from '@/domain/types';
import {openBedBlockUnitIds} from '@/domain/front-desk-controls';
import {roomMoveBlockContext} from '@/domain/room-move-handoff';
import {getSharedDocumentRaw,readSharedDocumentFields} from './house-store';

/** Saved-only operational projection. Cleaning receives unit IDs, never Guest
 * records, reservation IDs, reconciliation notes, or actor identities. */
export async function currentPhysicalBlocks(queue:CloudbedsWorkQueue):Promise<NonNullable<CloudbedsWorkQueue['physicalBlocks']>>{
 try{
  const training=queue.turnoverTraining?.enabled&&queue.turnoverTraining.available;
  const [projection,workRecord,tools]=await Promise.all([
   readSharedDocumentFields('house',training?['guestCases','operatingDate','rooms','roomControls']:['guestCases']),
   getSharedDocumentRaw(cloudbedsWorkScope(queue.date)),
   training?readSharedDocumentFields('tools',['maintenanceTickets']):null,
  ]);
  let house=projection?.state as {guestCases?:GuestCase[];operatingDate?:string;rooms?:Record<string,string>;roomControls?:Record<string,{status?:string}>}|undefined;
  // Older documents rely on the full reader's collection normalization.
  if(!training&&projection&&!Array.isArray(house?.guestCases)){
   house=(await getSharedDocumentRaw('house'))?.state as typeof house;
  }
  if(!house||!Array.isArray(house.guestCases))return{status:'UNAVAILABLE',unitIds:null};
  const work=normalizeCloudbedsWorkRecord(workRecord?.state);
  const blocked=openBedBlockUnitIds(house.guestCases,roomMoveBlockContext(queue,work));
  if(training){
   const maintenance=(tools?.state as Partial<ToolsState>|undefined)?.maintenanceTickets;
   if(house.operatingDate!==queue.date||!Array.isArray(maintenance))return{status:'UNAVAILABLE',unitIds:null};
   for(const item of queue.turnover)if(item.roomID&&(activeBlockingTurnoverDefects(maintenance,item.id).length||item.houseRoomId&&['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].some(hold=>house!.rooms?.[item.houseRoomId!]===hold||house!.roomControls?.[item.houseRoomId!]?.status===hold)))blocked.add(item.roomID);
  }
  return{status:'CURRENT',unitIds:[...blocked].sort()};
 }catch{return{status:'UNAVAILABLE',unitIds:null};}
}
