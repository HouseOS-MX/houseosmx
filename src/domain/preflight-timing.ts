import {briefingKey,type BriefRecord} from './event-board';
import {programmingCheckKeys} from '@/domain/frontdesk-programming';

// Stored atomically with the five booleans. Never trust a timestamp posted by a
// client. A later edit to a different event cannot move the completion clock.
const timesKey='__housePreflightTimesV1';
export function visibleProgramming(value:unknown){
  if(!value||typeof value!=='object'||Array.isArray(value))return value;
  const {[timesKey]:_internal,[briefingKey]:_briefs,...checks}=value as Record<string,unknown>;
  return checks;
}

type Timing={at:string;start:string};
export function completionTime(record:Record<string,unknown>,id:string,legacy?:string,start?:number){
  const times=record[timesKey] as Record<string,Timing>|undefined;
  if(!times||!Object.hasOwn(times,id))return legacy;
  const receipt=times[id];
  if(start!==undefined&&Date.parse(receipt?.start)!==start&&!legacy)return undefined;
  return receipt?.at;
}

export function timedProgramming(scope:string,oldValue:unknown,lastUpdate:string|undefined,submitted:unknown,events:unknown,now:Date){
  const before=(oldValue??{}) as Record<string,unknown>,next=visibleProgramming(submitted) as Record<string,unknown>;
  const times=new Map(Object.entries((before[timesKey]??{}) as Record<string,Timing>));
  for(const event of Array.isArray(events)?events:[]){
    if(!event?.id||scope!=='frontdesk-programming-'+event.date||event.status!=='PUBLISHED'||!['ACTIVITY','EVENT'].includes(event.type))continue;
    const start=event.date+'T'+event.start+':00-06:00';
    const keys=programmingCheckKeys.map(key=>event.id+':'+key);
    const wasReady=keys.every(key=>before[key]===true);
    if(wasReady&&!times.has(event.id)&&lastUpdate)times.set(event.id,{at:lastUpdate,start});
    // Freeze a timely completion at start, even if a later edit reopens it.
    const receipt=times.get(event.id);
    if(receipt&&receipt.start===start&&Date.parse(receipt.at)<Date.parse(start)&&now.getTime()>=Date.parse(start))continue;
    if(!keys.every(key=>next[key]===true))times.delete(event.id);
    else if(!wasReady)times.set(event.id,{at:now.toISOString(),start});
  }
  if(before[briefingKey])next[briefingKey]=before[briefingKey];
  return times.size?{...next,[timesKey]:Object.fromEntries(times)}:next;
}

// A Front Desk edit can reopen its own checks but cannot override a lead's
// explicit No-Go or keep displaying a stale confirmation.
export function reconcileDeskChecks(previous:unknown,saved:Record<string,unknown>){
 const before=(previous||{}) as Record<string,unknown>;
 const records=before[briefingKey] as Record<string,BriefRecord>|undefined;
 if(!records)return true;
 const updated=structuredClone(records);
 for(const [id,record] of Object.entries(updated)){
  if(record.decision?.value==='NO GO'&&saved[id+':readiness']===true)return false;
  if(record.decision?.value==='GO'&&programmingCheckKeys.some(k=>!saved[id+':'+k]))delete record.decision;
  if(record.teams&&!saved[id+':brief'])delete record.teams['Front Desk'];
 }
 saved[briefingKey]=updated;
 return true;
}
