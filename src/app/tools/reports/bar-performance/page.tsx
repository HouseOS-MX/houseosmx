'use client';
import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import {PageHeader} from '@/components/Primitives';
import {ToolsNav} from '@/components/ToolsNav';
import {useAccessSession} from '@/components/AccessGate';
import {BarPerformanceReportBody} from '@/components/BarPerformanceReport';
import {BarReportDateField} from '@/components/BarReportDateField';
import {BAR_REPORT_PROPERTY,canReadBarPerformance,barReportDates,type BarPerformanceReport} from '@/domain/bar-performance-report';
import {shiftServiceDate} from '@/domain/reporting-period';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import './bar-performance.css';

const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const selectionUrl=(start:string,end:string,compare:boolean,compareStart:string,compareEnd:string)=>{const url=new URL(window.location.href);url.search=new URLSearchParams({startDate:start,endDate:end,...(compare?{compareStartDate:compareStart,compareEndDate:compareEnd}:{})}).toString();window.history.replaceState(window.history.state,'',url)};
const validatePeriod=(from:string,through:string,name:string)=>{if(!from||!through)throw Error(`${name}: choose both From and Through dates.`);if(through<from)throw Error(`${name}: Through must be the same day as From or later.`);try{barReportDates(from,through,today())}catch(e){throw Error(`${name}: ${e instanceof Error?e.message:'Choose valid dates.'}`)}};
export default function BarPerformancePage(){
 const {user,profile}=useAccessSession(),identity=user?clientSecurityIdentity(user,profile):'',allowed=canReadBarPerformance(profile);
 const [start,setStart]=useState(()=>shiftServiceDate(today(),-1)),[end,setEnd]=useState(()=>shiftServiceDate(today(),-1)),[report,setReport]=useState<BarPerformanceReport|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[ready,setReady]=useState(false);
 const generation=useRef(0),identityRef=useRef(identity);identityRef.current=identity;
 const [reportIdentity,setReportIdentity]=useState('');
 const [selectionFeedback,setSelectionFeedback]=useState('');
 const errorRef=useRef<HTMLParagraphElement>(null);
 const [compare,setCompare]=useState(false),[compareStart,setCompareStart]=useState('2026-11-21'),[compareEnd,setCompareEnd]=useState('2026-11-21');
 useEffect(()=>{const q=new URL(window.location.href).searchParams;if(q.has('startDate'))setStart(q.get('startDate')!);if(q.has('endDate'))setEnd(q.get('endDate')!);if(q.has('compareStartDate')||q.has('compareEndDate')){setCompare(true);setCompareStart(q.get('compareStartDate')||'');setCompareEnd(q.get('compareEndDate')||'')}setReady(true)},[]);
 useEffect(()=>{generation.current++;setReport(null);setError('');setLoading(false);setSelectionFeedback('')},[identity,allowed]);
 useEffect(()=>{if(error)errorRef.current?.focus()},[error]);
 const load=async()=>{
  if(!allowed||!identity)return;
  const token=++generation.current,scope=identity;setReport(null);setError('');setLoading(true);
  try{
   validatePeriod(start,end,'Period A');
   const query=new URLSearchParams({propertyId:BAR_REPORT_PROPERTY,startDate:start,endDate:end});
   if(compare){validatePeriod(compareStart,compareEnd,'Period B');query.set('compareStartDate',compareStart);query.set('compareEndDate',compareEnd);}
   const response=await fetch('/api/reports/bar-performance?'+query,{cache:'no-store'}),body=await response.json();
   if(token!==generation.current||scope!==identityRef.current)return;
   if(!response.ok||!body?.ok||body.report?.propertyId!==BAR_REPORT_PROPERTY||body.report.startDate!==start||body.report.endDate!==end||(compare&&(body.report.comparison?.propertyId!==BAR_REPORT_PROPERTY||body.report.comparison?.startDate!==compareStart||body.report.comparison?.endDate!==compareEnd)))throw Error(body?.error||'Saved report selection could not be confirmed.');
   setReportIdentity(scope);setReport(body.report);selectionUrl(start,end,compare,compareStart,compareEnd);setSelectionFeedback(`Loaded Period A: ${start} → ${end}${compare?`; Period B: ${compareStart} → ${compareEnd}`:''}.`);
  }catch(e){if(token===generation.current&&scope===identityRef.current)setError(e instanceof Error?e.message:'Saved report unavailable.');}
  finally{if(token===generation.current&&scope===identityRef.current)setLoading(false);}
 };
 const select=(from:string,to=from)=>{generation.current++;setStart(from);setEnd(to);setReport(null);setError('');setLoading(false);setSelectionFeedback(`Period A selected: ${from||'choose From'} → ${to||'choose Through'}. Choose Load saved report to apply.`);selectionUrl(from,to,compare,compareStart,compareEnd)};
 const changeComparison=(enabled:boolean,from=compareStart,to=compareEnd)=>{generation.current++;setCompare(enabled);setCompareStart(from);setCompareEnd(to);setError('');setLoading(false);setSelectionFeedback(enabled?`Period B selected: ${from||'choose From'} → ${to||'choose Through'}. Choose Load saved report to apply.`:'Comparison off. Showing only the original period, when loaded.');selectionUrl(start,end,enabled,from,to);if(!enabled)setReport(current=>current?{...current,comparison:undefined}:null)};
 const currentComparison=compare&&report?.comparison?.startDate===compareStart&&report?.comparison?.endDate===compareEnd?report.comparison:undefined;
 return <div className="page tools-page bar-performance-page"><PageHeader eyebrow="Reports / Saved operating evidence" title="Bar Performance" right="Apapacho · MXN · CDMX"/><ToolsNav/>
  <p><Link href="/tools/reports" prefetch={false}>← Reports</Link></p>
  {!allowed?<section className="card"><h2>Management reporting access required</h2><p>This combined report requires existing financial, guest, event and operational reporting rights for Apapacho. No staff permissions are expanded.</p></section>:<>
   <form className="card bar-performance-selection" noValidate onSubmit={e=>{e.preventDefault();void load()}} aria-label="Bar Performance selection">
    <div className="bar-performance-date-grid"><p className="policy">Apapacho · MXN · Service dates in Mexico City. Use the same From and Through date for a single night.</p>
     <fieldset className="bar-performance-period"><legend>Period A · Service nights</legend><div className="bar-period-inputs"><BarReportDateField id="bar-a-from" label="From" ariaLabel="Service date from" value={start} max={today()} onChange={value=>select(value,end)}/><BarReportDateField id="bar-a-through" label="Through" ariaLabel="Service date through" value={end} max={today()} alignEnd onChange={value=>select(start,value)}/></div><button type="button" className="btn" onClick={()=>select('2026-11-28')}>Use November 28 for Period A</button></fieldset>
     <label className="bar-performance-compare-toggle"><input type="checkbox" aria-label="Compare with another period" checked={compare} onChange={e=>changeComparison(e.target.checked)}/>Compare with another period</label>
     {compare&&<fieldset className="bar-performance-period"><legend>Period B · Compare with</legend><div className="bar-period-inputs"><BarReportDateField id="bar-b-from" label="From" ariaLabel="Compare with from" value={compareStart} max={today()} onChange={value=>changeComparison(true,value,compareEnd)}/><BarReportDateField id="bar-b-through" label="Through" ariaLabel="Compare with through" value={compareEnd} max={today()} alignEnd onChange={value=>changeComparison(true,compareStart,value)}/></div><button type="button" className="btn" onClick={()=>changeComparison(true,'2026-11-21','2026-11-21')}>Use November 21 for Period B</button></fieldset>}
     <div className="bar-performance-load"><button className="btn primary" type="submit" disabled={loading||!ready}>{loading?'Reading saved evidence…':'Load saved report'}</button><p className="policy">One night or up to 31 nights per period. Selection is kept in this URL. Reads happen only when you load; no record changes, provider refresh or background polling.</p></div>
     {error&&<p ref={errorRef} tabIndex={-1} className="bar-performance-warning" role="alert">{error}</p>}{loading?<p role="status">Reading saved evidence for {compare?'both selected periods':'Period A'}… No outcome is inferred while this loads.</p>:selectionFeedback&&!error?<p className="policy" role="status">{selectionFeedback}</p>:null}
    </div>
   </form>
   {compare&&report&&!currentComparison&&!loading&&<p role="status">Load saved report to apply the selected comparison. The original period remains below.</p>}
   {report&&reportIdentity===identity?<BarPerformanceReportBody report={{...report,comparison:currentComparison}} allowEventLinks={canAccessProductionPath(profile,'/operations/events')}/>:!loading&&!error?<section className="card"><h2>Choose the service night to understand</h2><p>See hourly sales and checks, comparable weekdays, published staff plans, regional weather and available guest/game/activity context. Missing evidence stays explicit.</p></section>:null}
  </>}
 </div>;
}
