import {operatingDateFor} from '@/domain/operating-day';
import {getSharedDocument,readSharedDocumentFields,type SharedDocument} from './house-store';
import {withApapachoLivePolicy} from '@/config/properties/apapacho-live-policy';
import {withRuntimeStateCollections} from '@/domain/runtime-state-compat';

/** Read-only snapshots. Never pass a projected state to a save/rollover operation. */
export async function readCurrentHouseFields(fields:readonly string[],options?:{overviewProjection?:boolean}):Promise<SharedDocument|null>{
 const keys=[...new Set(['operatingDate',...fields])];
 const projected=await readSharedDocumentFields('house',keys,options);
 if(!projected)return null;
 const date=(projected.state as {operatingDate?:unknown})?.operatingDate;
 if(date===operatingDateFor()){
  const state=withRuntimeStateCollections(projected.state) as Record<string,unknown>;
  return {...projected,state:Object.fromEntries(keys.filter(key=>key in state).map(key=>[key,state[key]]))};
 }
 // Retain the canonical operating-day barrier, including its conflict/future-date
 // behavior. Only this exceptional path needs the full mutation-capable state.
 const current=await getSharedDocument('house');
 if(!current)return null;
 const state=current.state as Record<string,unknown>;
 return {...current,state:Object.fromEntries(keys.filter(key=>key in state).map(key=>[key,state[key]]))};
}

export const currentDemandHouseFields=['operatingDate','guestCases','tasks','rooms'] as const;
export const currentDemandToolsFields=['standards','maintenanceTickets','people','scheduleAssignments'] as const;

/** Share one pair of canonical projections within a single composed read. */
export function readCurrentDemandDocuments(){
 return {house:readCurrentHouseFields(currentDemandHouseFields),tools:readToolsFields(currentDemandToolsFields)};
}
export type CurrentDemandDocuments=ReturnType<typeof readCurrentDemandDocuments>;

/** Preserve the same source-controlled live policy as a full canonical Tools
 * read, but expose only the requested collections to this reader. */
export async function readToolsFields(fields:readonly string[]){
 const document=await readSharedDocumentFields('tools',fields);
 if(!document)return null;
 if(!fields.some(field=>field==='standards'||field==='checklists'))return document;
 const state=withApapachoLivePolicy(document.state) as Record<string,unknown>;
 return {...document,state:Object.fromEntries(fields.map(field=>[field,state[field]]))};
}
