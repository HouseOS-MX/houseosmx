'use client';
import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import {PageHeader} from '@/components/Primitives';
import {ToolsNav} from '@/components/ToolsNav';
import {useAccessSession} from '@/components/AccessGate';
import {BarPerformanceReportBody} from '@/components/BarPerformanceReport';
import {BAR_REPORT_PROPERTY,canReadBarPerformance,barReportDates,type BarPerformanceReport} from '@/domain/bar-performance-report';
import {shiftServiceDate} from '@/domain/reporting-period';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import './bar-performance.css';

const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export default function BarPerformancePage(){
 const {user,profile}=useAccessSession(),identity=user?clientSecurityIdentity(user,profile):'',allowed=canReadBarPerformance(profile);
 const [start,setStart]=useState(()=>shiftServiceDate(today(),-1)),[end,setEnd]=useState(()=>shiftServiceDate(today(),-1)),[report,setReport]=useState<BarPerformanceReport|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[ready,setReady]=useState(false);
 const generation=useRef(0),identityRef=useRef(identity);identityRef.current=identity;
 const [reportIdentity,setReportIdentity]=useState('');
 const [compare,setCompare]=useState(false),[compareStart,setCompareStart]=useState('2026-11-21'),[compareEnd,setCompareEnd]=useState('2026-11-21');
 useEffect(()=>{const q=new URL(window.location.href).searchParams;if(q.has('startDate'))setStart(q.get('startDate')!);if(q.has('endDate'))setEnd(q.get('endDate')!);if(q.has('compareStartDate')||q.has('compareEndDate')){setCompare(true);setCompareStart(q.get('compareStartDate')||'');setCompareEnd(q.get('compareEndDate')||'')}setReady(true)},[]);
 useEffect(()=>{generation.current++;setReport(null);setError('');setLoading(false)},[identity,allowed]);
 const load=async()=>{
  if(!allowed||!identity)return;
  const token=++generation.current,scope=identity;setReport(null);setError('');setLoading(true);
  try{
   barReportDates(start,end,today());
   const query=new URLSearchParams({propertyId:BAR_REPORT_PROPERTY,startDate:start,endDate:end});
   if(compare){barReportDates(compareStart,compareEnd,today());query.set('compareStartDate',compareStart);query.set('compareEndDate',compareEnd);}
   const response=await fetch('/api/reports/bar-performance?'+query,{cache:'no-store'}),body=await response.json();
   if(token!==generation.current||scope!==identityRef.current)return;
   if(!response.ok||!body?.ok||body.report?.propertyId!==BAR_REPORT_PROPERTY||body.report.startDate!==start||body.report.endDate!==end||(compare&&(body.report.comparison?.propertyId!==BAR_REPORT_PROPERTY||body.report.comparison?.startDate!==compareStart||body.report.comparison?.endDate!==compareEnd)))throw Error(body?.error||'Saved report selection could not be confirmed.');
   setReportIdentity(scope);setReport(body.report);const url=new URL(window.location.href),selection=new URLSearchParams({startDate:start,endDate:end});if(compare){selection.set('compareStartDate',compareStart);selection.set('compareEndDate',compareEnd)}url.search=selection.toString();window.history.replaceState(window.history.state,'',url);
  }catch(e){if(token===generation.current&&scope===identityRef.current)setError(e instanceof Error?e.message:'Saved report unavailable.');}
  finally{if(token===generation.current&&scope===identityRef.current)setLoading(false);}
 };
 const select=(from:string,to=from)=>{generation.current++;setStart(from);setEnd(to);setReport(null);setError('');setLoading(false)};
 const changeComparison=(enabled:boolean,from=compareStart,to=compareEnd)=>{generation.current++;setCompare(enabled);setCompareStart(from);setCompareEnd(to);setError('');setLoading(false);if(!enabled){setReport(current=>current?{...current,comparison:undefined}:null);const url=new URL(window.location.href);url.searchParams.delete('compareStartDate');url.searchParams.delete('compareEndDate');window.history.replaceState(window.history.state,'',url)}};
 const currentComparison=compare&&report?.comparison?.startDate===compareStart&&report?.comparison?.endDate===compareEnd?report.comparison:undefined;
 return <div className="page tools-page bar-performance-page"><PageHeader eyebrow="Reports / Saved operating evidence" title="Bar Performance" right="Apapacho · MXN · CDMX"/><ToolsNav/>
  <p><Link href="/tools/reports" prefetch={false}>← Reports</Link></p>
  {!allowed?<section className="card"><h2>Management reporting access required</h2><p>This combined report requires existing financial, guest, event and operational reporting rights for Apapacho. No staff permissions are expanded.</p></section>:<>
   <form className="card" onSubmit={e=>{e.preventDefault();void load()}} aria-label="Bar Performance selection"><div className="tool-toolbar bar-performance-controls"><label>Property<select aria-label="Bar Performance property" value={BAR_REPORT_PROPERTY} disabled><option value={BAR_REPORT_PROPERTY}>Apapacho</option></select></label><label>Service date from<input aria-label="Service date from" type="date" value={start} max={today()} onChange={e=>select(e.target.value,end)}/></label><label>Through<input aria-label="Service date through" type="date" value={end} max={today()} onChange={e=>select(start,e.target.value)}/></label><button className="btn primary" type="submit" disabled={loading||!ready}>{loading?'Reading saved evidence…':'Load saved report'}</button></div><label className="bar-performance-compare-toggle"><input type="checkbox" aria-label="Compare with another period" checked={compare} onChange={e=>changeComparison(e.target.checked)}/>Compare with another period</label>{compare&&<div className="tool-toolbar bar-performance-controls"><label>Compare with · from<input aria-label="Compare with from" type="date" value={compareStart} max={today()} onChange={e=>changeComparison(true,e.target.value,compareEnd)}/></label><label>Through<input aria-label="Compare with through" type="date" value={compareEnd} max={today()} onChange={e=>changeComparison(true,compareStart,e.target.value)}/></label></div>}<p className="policy">One night or up to 31 nights per period. No record changes, provider refresh or background polling. Select, then load; selections are retained in this URL.</p><div className="bar-performance-presets"><button type="button" className="btn" onClick={()=>select('2026-11-28')}>Study: November 28</button><button type="button" className="btn" onClick={()=>select('2026-11-21')}>Compare: November 21</button></div></form>
   {error&&<p className="bar-performance-warning" role="alert">{error}</p>}{loading&&<p role="status">Reading saved archives and retained context. No outcome is inferred while this loads.</p>}
   {compare&&report&&!currentComparison&&!loading&&<p role="status">Load saved report to apply the selected comparison. The original period remains below.</p>}
   {report&&reportIdentity===identity?<BarPerformanceReportBody report={{...report,comparison:currentComparison}} allowEventLinks={canAccessProductionPath(profile,'/operations/events')}/>:!loading&&!error?<section className="card"><h2>Choose the service night to understand</h2><p>See hourly sales and checks, comparable weekdays, published staff plans, regional weather and available guest/game/activity context. Missing evidence stays explicit.</p></section>:null}
  </>}
 </div>;
}
