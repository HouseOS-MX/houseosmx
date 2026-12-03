'use client';
import {flushSync} from 'react-dom';
import {useToolsRuntime} from './ToolsRuntime';
import {useEffect,useState,type FormEvent,type ReactNode} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {guestCaseLink,guestCaseProperty} from '@/domain/front-desk-guest-resolution';
import {caseReportActivity,caseReportCloser,caseReportCsv,caseReportSelection,caseReportTime,type CaseReportSelection,type GuestCasesReport as Report} from '@/domain/guest-case-report';

const states={ALL:'All cases',OPEN:'Currently open',CLOSED:'Currently closed'} as const;
const display=(value:string)=>value.replaceAll('_',' ').toLowerCase();
const pageSize=25;

export function GuestCasesReport({selector,today}:{selector:ReactNode;today:string}){
 const {user,profile,verification}=useAccessSession();
 if(verification!=='AUTHENTICATED'||!profile||!hasPropertyAccess(profile,guestCaseProperty)||!hasPermission(profile,'TOOLS_REPORTS')||!hasPermission(profile,'REPORT_GUEST_VIEW')||!hasPermission(profile,'GUEST_CASE_VIEW')){
  return <section className="card tool-full">{selector}<h3>Guest cases and complaints</h3><p role="status">Verified guest-case and reporting access is required.</p></section>;
 }
 return <GuestCaseSelection key={JSON.stringify([user.id,profile.properties,profile.permissions])} selector={selector} today={today} exportAllowed={hasPermission(profile,'REPORT_EXPORT')} role={user.role}/>;
}
function GuestCaseSelection({selector,today,exportAllowed,role}:{selector:ReactNode;today:string;exportAllowed:boolean;role:string}){
 const {recordExport}=useToolsRuntime();
 const [printing,setPrinting]=useState(false);
 useEffect(()=>{
  const before=()=>flushSync(()=>setPrinting(true)),after=()=>setPrinting(false);
  window.addEventListener('beforeprint',before);window.addEventListener('afterprint',after);
  return ()=>{window.removeEventListener('beforeprint',before);window.removeEventListener('afterprint',after);};
 },[]);
 const [draft,setDraft]=useState<CaseReportSelection>({startDate:today,endDate:today,status:'ALL'});
 const [selected,setSelected]=useState<CaseReportSelection|null>(null),[report,setReport]=useState<Report|null>(null);
 const [error,setError]=useState(''),[feedback,setFeedback]=useState(''),[canExport,setCanExport]=useState(false),[page,setPage]=useState(0);
 useEffect(()=>{
  const q=new URLSearchParams(window.location.search);
  if(!q.has('caseFrom')&&!q.has('caseTo')&&!q.has('caseStatus'))return;
  try{
   const restored=caseReportSelection(q.get('caseFrom')??'',q.get('caseTo')??'',q.get('caseStatus')??'ALL',today);
   setDraft(restored);setSelected(restored);
  }catch(reason){setError((reason as Error).message);}
 },[today]);
 useEffect(()=>{
  if(!selected)return;
  const controller=new AbortController();
  const load=async()=>{
   try{
    const response=await fetch('/api/reports/guest-cases?'+new URLSearchParams(selected),{cache:'no-store',signal:controller.signal});
    const body=await response.json();
    if(!response.ok||!body?.ok)throw new Error(body?.error||'Guest case report unavailable.');
    const saved=body.report as Report;
    if(saved?.selection?.startDate!==selected.startDate||saved.selection.endDate!==selected.endDate||saved.selection.status!==selected.status||!Array.isArray(saved.rows))throw new Error('The saved report does not match your selection.');
    if(!controller.signal.aborted){setReport(saved);setCanExport(body.canExport===true);}
   }catch(reason){if(!controller.signal.aborted)setError(reason instanceof Error?reason.message:'Guest case report unavailable.');}
  };
  void load();return ()=>controller.abort();
 },[selected]);
 const clear=()=>{setReport(null);setError('');setCanExport(false);setFeedback('');setPage(0);};
 const edit=(change:Partial<CaseReportSelection>)=>{
  clear();setSelected(null);setDraft({...draft,...change});
  const url=new URL(window.location.href);
  for(const key of ['caseFrom','caseTo','caseStatus'])url.searchParams.delete(key);
  window.history.replaceState(window.history.state,'',url);
 };
 function generate(event:FormEvent){
  event.preventDefault();clear();setSelected(null);
  try{
   const validated=caseReportSelection(draft.startDate,draft.endDate,draft.status,today);
   const url=new URL(window.location.href);
   url.searchParams.set('caseFrom',validated.startDate);url.searchParams.set('caseTo',validated.endDate);url.searchParams.set('caseStatus',validated.status);
   window.history.replaceState(window.history.state,'',url);setSelected(validated);
  }catch(reason){setError((reason as Error).message);}
 }
 function record(format:string){
  if(report)recordExport({reportType:'GUEST_CARE',period:`${report.selection.startDate} → ${report.selection.endDate}`,format,generatedBy:role,dataStatus:`Saved case activity · ${states[report.selection.status]}`});
 }
 function download(format:'CSV'|'JSON'){
  if(!report||!canExport||!exportAllowed)return;
  const csv=format==='CSV';
  const url=URL.createObjectURL(new Blob([csv?caseReportCsv(report):JSON.stringify({property:'Apapacho',timeZone:'America/Mexico_City',...report},null,2)],{type:csv?'text/csv;charset=utf-8':'application/json'}));
  const link=document.createElement('a');link.href=url;link.download=`house-os-guest-cases-${report.selection.startDate}-to-${report.selection.endDate}-${report.selection.status.toLowerCase()}.${format.toLowerCase()}`;
  link.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);record(format);setFeedback(format+' download requested.');
 }
 const working=Boolean(selected&&!report&&!error);
 return <>
  <section className="card tool-full no-print"><form onSubmit={generate} className="tool-toolbar">
   <div className="tool-toolbar-left" style={{flexWrap:'wrap'}}>{selector}
    <label className="policy">From <input aria-label="Guest case start date" type="date" value={draft.startDate} max={today} required onChange={e=>edit({startDate:e.target.value})}/></label>
    <label className="policy">To <input aria-label="Guest case end date" type="date" value={draft.endDate} min={draft.startDate} max={today} required onChange={e=>edit({endDate:e.target.value})}/></label>
    <label className="policy">Current status <select value={draft.status} onChange={e=>edit({status:e.target.value as CaseReportSelection['status']})}>{Object.entries(states).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
   </div><button className="btn primary" type="submit" disabled={working}>Generate report</button>
  </form></section>
  <section className="card tool-full" style={{minWidth:0}} aria-label="Guest case report results">
   <div className="cardhead"><h3>Guest cases and complaints</h3>{report&&<span>{report.selection.startDate} → {report.selection.endDate} · {states[report.selection.status]}</span>}</div>
   <p className="policy">Includes cases opened, closed or reopened during the selected Mexico City calendar dates. Status reflects the latest saved case.</p>
   {working&&<p role="status">Loading saved cases…</p>}{error&&<p role="alert">{error}</p>}
   {report&&<>
    <div className="tool-toolbar"><strong role="status">{report.rows.length} {report.rows.length===1?'case':'cases'}</strong>
     {canExport&&exportAllowed&&<div className="actions no-print">
      <button className="btn primary" type="button" onClick={()=>download('CSV')}>Download CSV</button><button className="btn" type="button" onClick={()=>download('JSON')}>Download JSON</button>
      <button className="btn" type="button" onClick={()=>{record('PRINT/PDF');window.print();}}>Print / Save PDF</button>
      <button className="btn" type="button" onClick={async()=>{try{await navigator.clipboard.writeText(`Guest cases and complaints · ${report.selection.startDate} → ${report.selection.endDate}\n${report.rows.length} cases · ${states[report.selection.status]}`);record('CLIPBOARD');setFeedback('Summary copied.');}catch{setFeedback('Copy failed. Please retry.');}}}>Copy summary</button>
     </div>}
    </div>
    {feedback&&<p role="status">{feedback}</p>}
    {report.undatedClosures>0&&<p className="policy">{report.undatedClosures} saved closed {report.undatedClosures===1?'case has':'cases have'} no recorded closure date across the selected status. Other dated activity can still place these cases in a range.</p>}
    {report.unplaced>0&&<p className="policy">{report.unplaced} saved {report.unplaced===1?'case has':'cases have'} no usable dates and could not be placed in any range.</p>}
    {report.rows.length===0?<p>No saved cases matched these dates and status.</p>:<>
     <div style={{overflowX:'auto'}}><table className="table"><thead><tr><th>Case / guest</th><th>Complaint or case</th><th>Current status</th><th>Opened</th><th>Closed</th><th>Closed by</th><th>Activity in range</th></tr></thead>
      <tbody>{(printing?report.rows:report.rows.slice(page*pageSize,(page+1)*pageSize)).map(row=><tr key={row.id}><td><a href={guestCaseLink(row.id)}>{row.id}</a><br/>{row.guest}</td><td>{row.category}{row.description&&<details><summary>Case description</summary><p>{row.description}</p></details>}</td><td>{display(row.status)}{row.outcome&&row.outcome!=='UNKNOWN'&&<small> · {display(row.outcome)}</small>}</td><td>{row.openedAt?caseReportTime(row.openedAt):'Not recorded'}</td><td>{row.closed?.at?caseReportTime(row.closed.at):row.status==='RESOLVED'?'Not recorded':'—'}</td><td><span title={row.closed?.userId??undefined}>{caseReportCloser(row)}</span>{(row.closed?.note||row.disposition)&&<details><summary>Closure details</summary>{row.disposition&&<p>{display(row.disposition)}</p>}{row.closed?.note&&<p>{row.closed.note}</p>}{row.closed?.userId&&<small>Closing user ID · {row.closed.userId}</small>}</details>}</td><td style={{whiteSpace:'pre-line'}}>{caseReportActivity(row)}</td></tr>)}</tbody>
     </table></div>
     {report.rows.length>pageSize&&<div className="actions no-print"><button className="btn" disabled={page===0} onClick={()=>setPage(page-1)}>Previous</button><span>Page {page+1} of {Math.ceil(report.rows.length/pageSize)}</span><button className="btn" disabled={(page+1)*pageSize>=report.rows.length} onClick={()=>setPage(page+1)}>Next</button></div>}
    </>}
   </>}
  </section>
 </>;
}
