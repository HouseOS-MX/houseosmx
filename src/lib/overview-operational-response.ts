import type {StaffOverview} from '@/domain/staff-overview';
import {SourceAuthorizationError} from './client-security-context';

/** One existing request; only complete, individually authorized frames enter the view. */
export async function readOperationalOverview(response:Response,publish:(value:StaffOverview)=>void):Promise<StaffOverview>{
 if(!response.headers.get('content-type')?.includes('application/x-ndjson'))return response.json();
 if(!response.body)throw Error('Saved Overview response is unavailable.');
 const reader=response.body.getReader(),decoder=new TextDecoder();let pending='',complete:StaffOverview|undefined;
 const frame=(line:string)=>{if(!line.trim())return;const row=JSON.parse(line);if(row.type==='error'){if(row.status===401||row.status===403)throw new SourceAuthorizationError(row.status,row.error);throw Error(row.error||'Saved Overview read failed.');}if(!row.value?.ok||row.value.propertyId!=='8335835769864192')throw Error('Saved Overview property is invalid.');if(row.type==='sections')publish(row.value);else if(row.type==='complete')complete=row.value;else throw Error('Saved Overview response is invalid.');};
 try{while(true){const {done,value}=await reader.read();pending+=decoder.decode(value,{stream:!done});let end:number;while((end=pending.indexOf('\n'))>=0){frame(pending.slice(0,end));pending=pending.slice(end+1)}if(done)break;}frame(pending);if(!complete)throw Error('Saved Overview read ended before confirmation. Retry.');return complete;}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
}

/** Refreshing one section never erases another confirmed section or changes its timestamp. */
export function mergeOperationalProgress(previous:StaffOverview|null,incoming:StaffOverview):StaffOverview{
 if(!previous||previous.propertyId!==incoming.propertyId||previous.operatingDate!==incoming.operatingDate||previous.calendarDate!==incoming.calendarDate)return incoming;
 const value={...incoming},pending=[] as NonNullable<StaffOverview['pendingSections']>;
 for(const key of incoming.pendingSections||[]){if(previous.pendingSections?.includes(key))pending.push(key);else Object.assign(value,{[key]:previous[key]})}
 return {...value,pendingSections:pending};
}
