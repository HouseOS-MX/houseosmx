import {overnightBedRead} from '@/domain/housekeeping-day-view';
import type {CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
import {cloudbedsWorkScope,normalizeCloudbedsWorkRecord} from '@/domain/cloudbeds-work';
import {activeBlockingTurnoverDefects} from '@/domain/housekeeping-defects';
import type {ToolsState} from '@/domain/tools';
import type {GuestCase} from '@/domain/types';
import {openBedBlockUnitIds} from '@/domain/front-desk-controls';
import {roomMoveBlockContext,roomMoveHandledByTurnover} from '@/domain/room-move-handoff';
import {getSharedDocumentRaw,readSharedDocumentFields} from './house-store';
import type {MapSavedSources} from './house-inventory-map';

/** Saved-only operational projection. Cleaning receives unit IDs, never Guest
 * records, reservation IDs, reconciliation notes, or actor identities. */
export async function currentPhysicalBlocks(queue:CloudbedsWorkQueue,sources?:Partial<Pick<MapSavedSources,'house'|'tools'|'work'>>,sheetUnits:ReadonlyArray<{unitId:string;houseRoomId:string|null;workId:string}>=[]):Promise<NonNullable<CloudbedsWorkQueue['physicalBlocks']>>{
 try{
  const training=queue.turnoverTraining?.enabled&&queue.turnoverTraining.available;
  const [projection,workRecord,tools]=await Promise.all([
   sources?.house??readSharedDocumentFields('house',['guestCases','operatingDate','rooms','roomControls']),
   sources?.work??getSharedDocumentRaw(cloudbedsWorkScope(queue.date)),
   training||sheetUnits.length?(sources?.tools??readSharedDocumentFields('tools',['maintenanceTickets'])):null,
  ]);
  let house=projection?.state as {guestCases?:GuestCase[];operatingDate?:string;rooms?:Record<string,string>;roomControls?:Record<string,{status?:string}>}|undefined;
  // Older documents rely on the full reader's collection normalization.
  if(!training&&projection&&!Array.isArray(house?.guestCases)){
   house=(await getSharedDocumentRaw('house'))?.state as typeof house;
  }
  if(!house||!Array.isArray(house.guestCases))return{status:'UNAVAILABLE',unitIds:null};
  const work=normalizeCloudbedsWorkRecord(workRecord?.state);
  const context=roomMoveBlockContext(queue,work),blocked=openBedBlockUnitIds(house.guestCases,context);
  const handoffs=house.guestCases.filter(row=>roomMoveHandledByTurnover(row,context));
  if(training||handoffs.length||sheetUnits.length){
   // The automatic case is no longer a duplicate gate. Preserve every separate
   // House/Maintenance hold in the read view, just as the atomic action does.
   const guardTools=training||sheetUnits.length?tools:await(sources?.tools??readSharedDocumentFields('tools',['maintenanceTickets']));
   const maintenance=(guardTools?.state as Partial<ToolsState>|undefined)?.maintenanceTickets;
   if(training&&house.operatingDate!==queue.date&&!overnightBedRead(house.operatingDate,queue.date,queue.asOf)||!Array.isArray(maintenance))return{status:'UNAVAILABLE',unitIds:null};
   const guarded=[...sheetUnits,...(training?queue.turnover.filter(item=>item.roomID).map(item=>({unitId:item.roomID!,houseRoomId:item.houseRoomId,workId:item.id})):[]),
    ...handoffs.map(row=>({unitId:row.blockedUnitIds![0],houseRoomId:row.roomId,workId:`turnover-${queue.date}-${row.blockedUnitIds![0]}`}))];
   for(const item of guarded)if(activeBlockingTurnoverDefects(maintenance,item.workId).length||item.houseRoomId&&['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'].some(hold=>house!.rooms?.[item.houseRoomId!]===hold||house!.roomControls?.[item.houseRoomId!]?.status===hold))blocked.add(item.unitId);
  }
  return{status:'CURRENT',unitIds:[...blocked].sort()};
 }catch{return{status:'UNAVAILABLE',unitIds:null};}
}
