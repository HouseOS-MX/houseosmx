'use client';
import {useToolsRuntime} from '@/components/ToolsRuntime';
import {useProgrammingChecks} from '@/lib/use-programming-checks';
import {programPreflights} from '@/domain/house-preflights';
import {programmingCheckKeys} from '@/domain/frontdesk-programming';
import type {RuntimeState} from '@/domain/types';

type Program = Parameters<typeof programPreflights>[0][number];
function PublishedChecks({date,rows}:{date:string;rows:Program[]}){
 const checks=useProgrammingChecks(date);
 if(checks.status!=='SYNCED')return <span>{checks.status==='LOADING'?'Checking events…':'Event checks unavailable'}</span>;
 const results=programPreflights(rows,checks.state);
 return <details>
  <summary>{results.filter(row=>row.ready).length}/{results.length} ready · View checks</summary>
  {rows.map(row=>{
   const missing=programmingCheckKeys.filter(key=>checks.state[row.id+':'+key]!==true);
   const hold=row.readiness&&row.readiness!=='UNKNOWN'&&row.readiness!=='READY'?row.readiness.replaceAll('_',' '):null;
   return <p key={row.id}>{row.title} · {[hold,missing.length?'Unchecked · '+missing.join(', '):null].filter(Boolean).join(' · ')||'Ready'}</p>;
  })}
 </details>;
}
export function BarEventChecks({date,preflight}:{date:string;preflight:RuntimeState['eventPreflight']}){
 const {state,sync}=useToolsRuntime();
 if(sync.status!=='SYNCED')return <span>Calendar unconfirmed</span>;
 const rows=state.calendarEvents.filter(row=>row.date===date&&row.status==='PUBLISHED'&&!row.briefArchive&&!row.recurrenceArchived&&(row.type==='ACTIVITY'||row.type==='EVENT'))
  .map(row=>({id:row.id,title:row.title,type:row.type,readiness:preflight[row.id]}));
 return rows.length?<PublishedChecks key={date} date={date} rows={rows}/>:<span>No published activities or events for {date}</span>;
}
