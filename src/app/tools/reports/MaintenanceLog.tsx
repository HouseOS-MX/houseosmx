import {useState,type ReactNode} from 'react';
import {useToolsRuntime} from '@/components/ToolsRuntime';
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission} from '@/config/access/permissions';
import {canReadMaintenanceLog,maintenanceCsv,selectRepairs,isClosed,routeLabel,statusLabel,type LogFilter} from '@/domain/maintenance-log';
import styles from './maintenance-log.module.css';

const initial:LogFilter={from:'',to:'',status:'ALL',route:'ALL'};
export function MaintenanceLog({selector}:{selector:ReactNode}){
 const {profile}=useAccessSession();
 const {state,sync}=useToolsRuntime();
 const [filters,set]=useState(()=>{
   if(typeof window==='undefined')return initial;
   const q=new URLSearchParams(window.location.search);
   const from=q.get('maintenanceFrom')||'',to=q.get('maintenanceTo')||'';
   const valid=(s:string)=>/^20\d{2}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
   return valid(from)&&valid(to)?{...initial,from,to}:initial;
 });
 if(!profile||!canReadMaintenanceLog(profile))return <section className="card tool-full">{selector}<p>Maintenance log access required.</p></section>;
 const invalid=!!filters.to&&filters.from>filters.to;
 const byClosure=filters.status==='CLOSED';
 const dateLabel=byClosure?'Closed':'Reported';
 const ready=sync.status==='SYNCED'&&!invalid;
 const rows=ready?selectRepairs(state.maintenanceTickets,filters):[];
 const open=rows.filter(({ticket})=>!isClosed(ticket));
 const escalated=open.filter(({ticket})=>ticket.repairRoute==='ESCALATE');
 const download=()=>{
  if(!ready||!rows.length||!hasPermission(profile,'REPORT_EXPORT'))return;
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob(['\uFEFF',maintenanceCsv(rows)],{type:'text/csv;charset=utf-8'}));
  link.download='apapacho-maintenance-'+(filters.from||'start')+'-to-'+(filters.to||'latest')+'.csv';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
 };
 return <section className={'card tool-full '+styles.log}>
  <div className={styles.controls}>
   {selector}
   <label>{dateLabel} from<input type="date" value={filters.from} onChange={e=>set({...filters,from:e.target.value})}/></label>
   <label>Through<input type="date" value={filters.to} onChange={e=>set({...filters,to:e.target.value})}/></label>
   <label>Status<select aria-label="Status" value={filters.status} onChange={e=>set({...filters,status:e.target.value as LogFilter['status']})}>
    <option value="ALL">All tickets</option><option value="OPEN">Open</option><option value="CLOSED">Closed</option>
   </select></label>
   <label>Handling<select aria-label="Handling" value={filters.route} onChange={e=>set({...filters,route:e.target.value as LogFilter['route']})}>
    <option value="ALL">All decisions</option><option value="IN_HOUSE">In-house</option><option value="ESCALATE">Escalated</option><option value="NONE">No decision recorded</option>
   </select></label>
   <button className="btn" onClick={()=>set(initial)}>Reset</button>
   {hasPermission(profile,'REPORT_EXPORT')&&<button className="btn primary" disabled={!rows.length} onClick={download}>Download CSV</button>}
  </div>
  <div className="cardhead"><h2>Maintenance log</h2><span>Apapacho · {byClosure?'Closure':'Reported'} date in Mexico City</span></div>
  {!ready?<p role="status">{invalid?'Choose an end date on or after the start date.':'Waiting for the latest maintenance records. '+sync.status}</p>:<>
   <p role="status">Tickets {rows.length} · Open {open.length} · Escalated and open {escalated.length} · Closed {rows.length-open.length}</p>
   {!rows.length?<p>No matching tickets.</p>:<div className={styles.list}>
    <div aria-hidden className={styles.head}><span>{dateLabel}</span><span>Repair / location</span><span>Handling</span><span>Assigned to / due</span><span>Current status</span></div>
    {rows.map(({ticket:t,day,reportedDay,closedDay})=><article key={t.id}>
     <div className={styles.row}>
      <div>{day||(byClosure?'Closure date unknown':'Date unknown')}<small>{t.severity}</small></div>
      <div><strong>{t.title}</strong><small>{t.area}</small></div>
      <div><b className={!isClosed(t)&&t.repairRoute==='ESCALATE'?styles.escalate:undefined}>{routeLabel(t)}</b></div>
      <div>{t.assignedPersonName||'Unassigned'}<small>{t.assignmentDue||t.due||'Due date missing'}</small></div>
      <div>{statusLabel(t)}{!byClosure&&isClosed(t)&&<small>{closedDay||'Closure date unknown'}</small>}</div>
     </div>
     <details><summary>Ticket details</summary>
      <p>{t.id} · {t.problemClass} · {t.owner}</p>
      {byClosure&&<p>Reported · {reportedDay||'Date unknown'}</p>}
      {t.detail!==t.title&&<p>{t.detail}</p>}
      {t.requiredOutcome&&<p><b>Expected result</b> · {t.requiredOutcome}</p>}
      {t.evidence.map((entry,i)=><p key={i}><b>Work recorded</b> · {entry}</p>)}
      {t.verification&&<p><b>Verification</b> · {t.verification}</p>}
      {!isClosed(t)&&<a href={'/tools/maintenance#repair-'+encodeURIComponent(t.id)}>View in Maintenance →</a>}
     </details>
    </article>)}
   </div>}
  </>}
 </section>;
}
