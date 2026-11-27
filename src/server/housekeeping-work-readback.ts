import {cloudbedsWorkScope} from '@/domain/cloudbeds-work';
import {getSharedDocument,readSharedDocumentFields} from './house-store';

/** The existing authorized delta read needs complete selected records, not all
 * other beds' evidence. Revision and records come from the same saved row.
 * Never use this partial document in a write or full-gap recovery path. */
export async function readHousekeepingWorkRecords(date:string,ids:readonly string[]){
 const scope=cloudbedsWorkScope(date);
 // Keep the full existing path for legacy IDs outside the selector grammar.
 if(!ids.length||ids.some(id=>!/^[A-Za-z_][\w-]*$/.test(id)))return getSharedDocument(scope);
 const doc=await readSharedDocumentFields(scope,ids);
 if(!doc)return null;
 const state=doc.state as Record<string,unknown>|null;
 // JSON extraction cannot distinguish absent from explicitly null. Preserve the
 // existing normalizer/removal semantics with a full read for that rare case.
 if(!state||ids.some(id=>state[id]===null||state[id]===undefined))return getSharedDocument(scope);
 return doc;
}
