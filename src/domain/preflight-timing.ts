import {briefingKey,type BriefRecord} from './event-board';
import {hasPendingExtraChecks} from './event-extra-checks';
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
  const briefs=before[briefingKey] as Record<string,BriefRecord>|undefined;
  const times=new Map(Object.entries((before[timesKey]??{}) as Record<string,Timing>));
  for(const event of Array.isArray(events)?events:[]){
    if(!event?.id||scope!=='frontdesk-programming-'+event.date||event.status!=='PUBLISHED'||!['ACTIVITY','EVENT'].includes(event.type))continue;
    const start=event.date+'T'+event.start+':00-06:00';
    const keys=programmingCheckKeys.map(key=>event.id+':'+key);
    const pending=hasPendingExtraChecks(briefs?.[event.id]);
    const wasReady=!pending&&keys.every(key=>before[key]===true);
    if(wasReady&&!times.has(event.id)&&lastUpdate)times.set(event.id,{at:lastUpdate,start});
    // Freeze a timely completion at start, even if a later edit reopens it.
    const receipt=times.get(event.id);
    if(receipt&&receipt.start===start&&Date.parse(receipt.at)<Date.parse(start)&&now.getTime()>=Date.parse(start))continue;
    if(pending||!keys.every(key=>next[key]===true))times.delete(event.id);
    else if(!wasReady)times.set(event.id,{at:now.toISOString(),start});
  }
  if(before[briefingKey])next[briefingKey]=before[briefingKey];
  return times.size?{...next,[timesKey]:Object.fromEntries(times)}:next;
}

// A Front Desk edit can reopen its own checks but cannot override a lead's
// explicit No-Go or keep displaying a stale confirmation.
export function deskHoldError(previous:unknown,saved:Record<string,unknown>){
 const before=(previous||{}) as Record<string,unknown>;
 const records=before[briefingKey] as Record<string,BriefRecord>|undefined;
 for(const [id,record] of Object.entries(records??{})){
  if(saved[id+':readiness']!==true)continue;
  if(record.decision?.value==='NO GO')return 'The event lead recorded No-Go. Resolve the hold in Event Command first.';
  if(record.extraChecks?.length&&(hasPendingExtraChecks(record)||record.decision?.value!=='GO'))
   return 'Ask the lead to complete the event-specific checks and confirm Go in Event Command first.';
 }
 return null;
}
export function reconcileDeskChecks(previous:unknown,saved:Record<string,unknown>){
 if(deskHoldError(previous,saved))return false;
 const before=(previous||{}) as Record<string,unknown>;
 const records=before[briefingKey] as Record<string,BriefRecord>|undefined;
 if(!records)return true;
 const updated=structuredClone(records);
 for(const [id,record] of Object.entries(updated)){
  if(record.decision?.value==='GO'&&programmingCheckKeys.some(k=>!saved[id+':'+k])){
   delete record.decision;
   if(record.extraChecks?.length)saved[id+':readiness']=false;
  }
  if(record.teams&&!saved[id+':brief']){
   const receipt=record.teams['Front Desk'];
   if(receipt?.note)record.instructions={...record.instructions,'Front Desk':receipt};
   delete record.teams['Front Desk'];
  }
 }
 saved[briefingKey]=updated;
 return true;
}
