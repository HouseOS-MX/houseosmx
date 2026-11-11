import type {RuntimeState} from './types';
import type {CleaningObstructionView} from './cleaning-obstruction';
export const CLEANING_RECEIPT_MAX_BYTES=32*1024;
export type CleaningObstructionReceipt={propertyId:string;houseRevision:number;auditId:string;obstruction:CleaningObstructionView};
const fields=['id','workId','requirementId','date','unitId','location','reason','note','status','version','reportedAt','reportedBy','clearedAt','clearedBy','clearanceNote'] as const;
export function readCleaningObstructionReceipt(value:unknown):CleaningObstructionReceipt{
 const r=value as CleaningObstructionReceipt,v=r?.obstruction;
 if(r?.propertyId!=='8335835769864192'||!Number.isSafeInteger(r.houseRevision)||r.houseRevision<1||typeof r.auditId!=='string'||!r.auditId||!v||!Number.isSafeInteger(v.version)||v.version<1||!['OPEN','CLEARED'].includes(v.status)||!['GUEST_BELONGINGS','OTHER'].includes(v.reason)||['id','workId','requirementId','date','unitId','location','note','reportedBy'].some(k=>typeof v[k as keyof CleaningObstructionView]!=='string')||!v.id||!v.unitId||!v.workId||!Number.isFinite(Date.parse(v.reportedAt))||v.status==='CLEARED'&&!Number.isFinite(Date.parse(v.clearedAt||'')))throw Error('Saved action receipt is invalid or belongs to another property. Review canonical saved state.');
 const safe={propertyId:r.propertyId,houseRevision:r.houseRevision,auditId:r.auditId,obstruction:Object.fromEntries(fields.filter(k=>v[k]!==undefined).map(k=>[k,v[k]])) as CleaningObstructionView};
 if(new TextEncoder().encode(JSON.stringify(safe)).length>CLEANING_RECEIPT_MAX_BYTES)throw Error('Saved action receipt exceeds the safe response limit. Review canonical saved state.');
 return safe;
}
export function canonicalObstructionCatchesUp(state:RuntimeState,receipt:CleaningObstructionReceipt){return state.cleaningObstructions?.some(v=>v.id===receipt.obstruction.id&&v.version>=receipt.obstruction.version)===true;}
export function overlayCleaningObstructionReceipts(state:RuntimeState,receipts:readonly CleaningObstructionReceipt[]):RuntimeState{
 if(!Array.isArray(state.cleaningObstructions)||!receipts.length)return state;
 const applicable=receipts.filter(r=>!canonicalObstructionCatchesUp(state,r));if(!applicable.length)return state;
 const views=[...state.cleaningObstructions];for(const r of applicable){const i=views.findIndex(v=>v.id===r.obstruction.id);if(i<0)views.push(r.obstruction);else views[i]=r.obstruction;}
 // Display only: the generic canonical base and write queue never receive this copy.
 const guestCases=state.guestCases.map(c=>{const v=applicable.find(r=>r.obstruction.id===c.id)?.obstruction,o=c.cleaningObstruction;return o&&v&&v.version>o.version&&v.unitId===o.unitId&&v.workId===o.workId&&v.date===o.operatingDate&&v.status==='CLEARED'?{...c,status:'RESOLVED' as const}:c;});
 return{...state,cleaningObstructions:views,guestCases};
}
export function assertNewCleaningReceipt(receipt:CleaningObstructionReceipt,state:RuntimeState,canonicalRevision:number,previous:readonly CleaningObstructionReceipt[]){
 const v=receipt.obstruction,c=state.cleaningObstructions?.find(c=>c.id===v.id),old=previous.find(r=>r.obstruction.id===v.id)?.obstruction;
 for(const known of [c,old])if(known){if(known.unitId!==v.unitId||known.workId!==v.workId||known.date!==v.date)throw Error('Saved receipt identity conflicts with the known issue.');if(known.version>v.version)throw Error('A newer saved issue is already known. Old receipt ignored.');if(known.version===v.version&&fields.some(k=>known[k]!==v[k]))throw Error('Saved receipt conflicts with the known issue version.');}
 if(receipt.houseRevision<canonicalRevision&&!c)throw Error('Receipt predates the current canonical House readback.');
}
