import type {StaffOverview} from '@/domain/staff-overview';
import {SourceAuthorizationError} from './client-security-context';

export type OperationalOverviewSection=Pick<StaffOverview,'ok'|'propertyId'|'operatingDate'|'operatingDateConfirmed'|'calendarDate'|'asOf'>&(
 {key:'condition';section:StaffOverview['condition']}|
 {key:'countries';section:StaffOverview['countries']}|
 {key:'priorities';section:StaffOverview['priorities']}
);

/** One existing request; only complete, individually authorized frames enter the view. */
export async function readOperationalOverview(response:Response,publish:(value:StaffOverview)=>void):Promise<StaffOverview>{
 if(!response.headers.get('content-type')?.includes('application/x-ndjson'))return response.json();
 if(!response.body)throw Error('Saved Overview response is unavailable.');
 const reader=response.body.getReader(),decoder=new TextDecoder();let pending='',complete:StaffOverview|undefined,progress:StaffOverview|undefined;
 const delivered=new Set<string>();
 const frame=(line:string)=>{
  if(!line.trim())return;
  const row=JSON.parse(line);
  if(row.type==='error'){
   if(row.status===401||row.status===403)throw new SourceAuthorizationError(row.status,row.error);
   throw Error(row.error||'Saved Overview read failed.');
  }
  if(!row.value?.ok||row.value.propertyId!=='8335835769864192')throw Error('Saved Overview property is invalid.');
  if(row.type==='sections'){
   if('key' in row.value){
    const value=row.value as OperationalOverviewSection,section=value.section;
    if(!progress||!['countries','priorities','condition'].includes(value.key)||delivered.has(value.key)||!progress.pendingSections?.includes(value.key)||
     value.operatingDate!==progress.operatingDate||value.calendarDate!==progress.calendarDate||
     value.operatingDateConfirmed!==progress.operatingDateConfirmed||value.asOf!==progress.asOf||
     !section||!['CURRENT','LAST_CONFIRMED','INCOMPLETE','UNAVAILABLE','RESTRICTED'].includes(section.state)||
     !Object.prototype.hasOwnProperty.call(section,'data')||!Object.prototype.hasOwnProperty.call(section,'asOf'))
     throw Error('Saved Overview section does not match the current read.');
    delivered.add(value.key);
    progress={...progress,[value.key]:section,pendingSections:progress.pendingSections?.filter(key=>key!==value.key)};
   }else progress=mergeOperationalProgress(progress??null,row.value);
   publish(progress!);
  }else if(row.type==='complete')complete=row.value;
  else throw Error('Saved Overview response is invalid.');
 };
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
