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
 return buildHouseInventoryMap({...input,proofs});
}
