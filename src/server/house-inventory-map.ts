import {destination} from './handover-destination';
import {bedAwaitsInspection} from '@/domain/turnover-training';
import {cloudbedsRequirementSourceRef} from '@/domain/cloudbeds-work';
import {buildHouseInventoryMap} from '@/domain/house-inventory-map';
import {readMapInspectionProofs} from './binding-store';
import type {readSharedDocumentFields,getSharedDocumentRaw} from './house-store';
import type {Requirement} from '@/domain/requirement';
/** Request-local reads shared with the existing physical-block and governance
 * projection. Never a completed-value cache or a second polling stream. */
export type MapSavedSources={house:ReturnType<typeof readSharedDocumentFields>;tools:ReturnType<typeof readSharedDocumentFields>;work:ReturnType<typeof getSharedDocumentRaw>;requirements:Promise<Requirement[]>};
export async function projectHouseInventoryMap(input:Omit<Parameters<typeof buildHouseInventoryMap>[0],'proofs'>){
 const ids=Object.entries(input.work).filter(([id,state])=>id.startsWith('turnover-'+input.today?.date+'-')&&state.status==='VERIFIED').map(([id])=>id);
 // Missing audit storage never becomes a readiness promise. Occupancy/holds
 // and real cleaning state remain visible; only the affected proof is unknown.
 let proofs:Awaited<ReturnType<typeof readMapInspectionProofs>>=[];
 try{if(input.today&&ids.length)proofs=await readMapInspectionProofs(input.today.property.id,input.today.date,ids)}catch{/* The individual readiness proof remains unknown. */}
 const map=buildHouseInventoryMap({...input,proofs});
 if(!map.current||!input.workCurrent||!input.holdsKnown)return map;
 for(const room of map.rooms){
  if(room.houseHold||room.mappingUnknown)continue;
  for(const unit of room.units){
   if(unit.state!=='INSPECTION'||unit.houseHold||unit.entryHold||unit.cloudbedsBlock||input.unconfirmed.has(unit.unitId))continue;
   const rows=input.turnover.filter(t=>t.roomID===unit.unitId&&t.houseRoomId===room.roomId&&t.kind==='TURNOVER');
   const item=rows[0];
   if(rows.length!==1||!input.requirementIds.get(item.id)||input.governanceIssues?.has(item.id))continue;
   if(!bedAwaitsInspection(item,input.work[item.id]??{status:'OPEN',evidence:[]},input.training,new Date(input.now),false))continue;
   unit.inspectionAnchor=destination('inspection',map.date,cloudbedsRequirementSourceRef(item));
  }
 }
 return map;
}
