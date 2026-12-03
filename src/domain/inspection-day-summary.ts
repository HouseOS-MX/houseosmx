import {canonicalHousekeepingActionDateAllowed} from './housekeeping-day-view';
import {trainingContextForQueue,trainingInspectionAllowed,trainingTurnoverLabel} from './turnover-training';
import type {CloudbedsWorkQueue,CloudbedsWorkState} from './cloudbeds-work';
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

// The existing Front Desk current-source proof, shared without changing its rules.
export const INSPECTION_SOURCE_MAX_AGE_MS=5*60_000;
const MAX_SOURCE_AGE=INSPECTION_SOURCE_MAX_AGE_MS;
export function currentInspectionQueue(queue: CloudbedsWorkQueue | null, date: string, now: number) {
  const age = now - Date.parse(queue?.asOf || '');
  const physical=queue?.physicalBlocks;
  const physicalKnown=!physical || physical.status==='CURRENT'&&Array.isArray(physical.unitIds)&&physical.unitIds.every(id=>typeof id==='string'&&Boolean(id));
  return Boolean(queue && queue.property?.id === '8335835769864192' && date === operatingDateFor(new Date(now)) &&
    physicalKnown &&
    canonicalHousekeepingActionDateAllowed(queue.date,new Date(now)) &&
    (!queue.turnoverTraining || queue.turnoverTraining.available === true &&
      typeof queue.turnoverTraining.enabled === 'boolean' && Number.isSafeInteger(queue.turnoverTraining.revision) &&
      queue.turnoverTraining.revision >= 0 && queue.turnoverTraining.propertyId === queue.property.id) &&
    queue.sourceFreshness === 'LIVE' && queue.housekeepingAvailable === true &&
    Number.isFinite(age) && age >= 0 && age <= MAX_SOURCE_AGE);
}


export function awaitingBedInspections(queue:CloudbedsWorkQueue|null,work:Record<string,CloudbedsWorkState>,blocked:ReadonlySet<string>,date:string,now:number):number|null{
 if(!currentInspectionQueue(queue,date,now))return null;
 const at=new Date(now),training=trainingContextForQueue(queue);
 return queue!.turnover.filter(item=>item.kind==='TURNOVER'&&item.workReleased!==false&&item.roomOccupied!==true&&(
  (work[item.id]?.status??'OPEN')==='SUBMITTED'&&trainingTurnoverLabel(item,work[item.id]??{status:'OPEN',evidence:[]},training,at,Boolean(item.roomID&&blocked.has(item.roomID)))!=='TURNOVER'||
  trainingInspectionAllowed(item,work[item.id]??{status:'OPEN',evidence:[]},training,at,Boolean(item.roomID&&blocked.has(item.roomID)))
 )).length;
}
