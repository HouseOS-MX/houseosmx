'use client';
import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import {PageHeader} from '@/components/Primitives';
import {ToolsNav} from '@/components/ToolsNav';
import {useAccessSession} from '@/components/AccessGate';
import {BarPerformanceReportBody} from '@/components/BarPerformanceReport';
import {BarReportDateField} from '@/components/BarReportDateField';
import {BAR_REPORT_PROPERTY,canReadBarPerformance,barReportDates,previousWeekdays,type BarPerformancePeriod,type BarPerformanceReport} from '@/domain/bar-performance-report';
import {weeklyBarComparison} from '@/domain/bar-night-analysis';
import {shiftServiceDate} from '@/domain/reporting-period';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import './bar-performance.css';

const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const selectionUrl=(start:string,end:string,compare:boolean,compareStart:string,compareEnd:string,range:boolean)=>{const url=new URL(window.location.href);url.search=new URLSearchParams({startDate:start,endDate:end,...(compare?{compareStartDate:compareStart,compareEndDate:compareEnd}:{}),...(range?{selectionMode:'range'}:{})}).toString();window.history.replaceState(window.history.state,'',url)};
const validatePeriod=(from:string,through:string,name:string,range:boolean)=>{if(!from||!through)throw Error(`${name}: ${range?'choose both From and Through dates.':'choose a service night.'}`);if(through<from)throw Error(`${name}: Through must be the same day as From or later.`);try{barReportDates(from,through,today())}catch(e){throw Error(`${name}: ${e instanceof Error?e.message:'Choose valid dates.'}`)}};
type WeatherReading=NonNullable<BarPerformancePeriod['days'][number]['hours'][number]['weather']>;
type AirportData={start:string;end:string;readAt:string;hours:Record<string,WeatherReading>};

function useAirportWeather(period?:BarPerformancePeriod){
 const start=period?.startDate,end=period?.endDate;
 const needed=period?.days.some(d=>d.hours.some(h=>h.weather?.tempC==null));
 const [data,setData]=useState<AirportData|null>(null);
 const [failed,setFailed]=useState(false);
 const [attempt,setAttempt]=useState(0);
 useEffect(()=>{
  if(!needed||!start||!end)return;
  const controller=new AbortController();
  const query=new URLSearchParams({propertyId:BAR_REPORT_PROPERTY,startDate:start,endDate:end,weatherOnly:'1'});
  async function load(){
   try{
    const response=await fetch('/api/reports/bar-performance?'+query,{cache:'no-store',signal:controller.signal});
    const result=await response.json();
    if(!response.ok||!result?.ok||result.start!==start||result.end!==end||!result.hours||!result.readAt)throw Error();
    if(!controller.signal.aborted)setData(result);
   }catch{
    if(!controller.signal.aborted)setFailed(true);
   }
  }
  void load();
  return ()=>controller.abort();
 },[needed,start,end,attempt]);
 return {data,failed,busy:needed&&!data&&!failed,retry:()=>{if(failed){setFailed(false);setAttempt(n=>n+1)}}};
}

function withWeather(period:BarPerformancePeriod,data:AirportData|null){
 if(!data||period.startDate!==data.start||period.endDate!==data.end)return period;
 return {...period,days:period.days.map(day=>({...day,weatherReadAt:data.readAt,hours:day.hours.map(h=>{
  if(h.weather?.tempC!=null)return h;
  const reading=data.hours[h.calendarDate+'T'+String(h.hour).padStart(2,'0')];
  if(!reading||!Number.isFinite(reading.tempC))return h;
  return {...h,weather:h.weather?{...h.weather,tempC:reading.tempC}:reading};
 })}))};
}

function RegionalWeather({report,showComparison,allowLinks}:{report:BarPerformanceReport;showComparison:boolean;allowLinks:boolean}){
 const result=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  // Move to the new result once, never on a background weather update.
  if(result.current&&result.current.getBoundingClientRect().top>window.innerHeight*0.55){
   result.current?.focus({preventScroll:true});
   result.current?.scrollIntoView?.({block:'start'});
  }
 },[]);
 const prior=previousWeekdays(report.startDate,report.endDate);
 const saved=report.weekdayBaseline;
 const baseline=!showComparison&&saved?.propertyId===report.propertyId&&saved.startDate===prior.start&&saved.endDate===prior.end?saved:undefined;
 const second=showComparison?report.comparison:baseline;
 const same=second?.startDate===report.startDate&&second.endDate===report.endDate;
 const firstRead=useAirportWeather(report);
 const otherRead=useAirportWeather(same?undefined:second);
 const a=withWeather(report,firstRead.data);
 const b=second?withWeather(second,same?firstRead.data:otherRead.data):undefined;
 const busy=firstRead.busy||(b&&otherRead.busy);
 const failed=firstRead.failed||(b&&otherRead.failed);
 return <div ref={result} className="bar-results" tabIndex={-1}>
  {busy&&<p className="policy" role="status">Loading regional weather…</p>}
  {failed&&<div className="bar-performance-load">
   <p role="status">Some regional weather could not be loaded. Saved figures are still available.</p>
   <button type="button" className="btn" onClick={()=>{firstRead.retry();if(b)otherRead.retry()}}>Retry weather</button>
  </div>}
  <BarPerformanceReportBody report={{...a,comparison:showComparison?b:undefined,weekdayBaseline:baseline?b:undefined}} allowEventLinks={allowLinks}/>
 </div>;
}
export default function BarPerformancePage(){
 const {user,profile}=useAccessSession(),identity=user?clientSecurityIdentity(user,profile):'',allowed=canReadBarPerformance(profile);
 const [start,setStart]=useState(()=>shiftServiceDate(today(),-1)),[end,setEnd]=useState(()=>shiftServiceDate(today(),-1)),[report,setReport]=useState<BarPerformanceReport|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[ready,setReady]=useState(false);
 const generation=useRef(0),identityRef=useRef(identity);identityRef.current=identity;
 const [reportIdentity,setReportIdentity]=useState('');
 const [loadId,setLoadId]=useState(0);
 const [selectionFeedback,setSelectionFeedback]=useState('');
 const [range,setRange]=useState(false);
 const errorRef=useRef<HTMLParagraphElement>(null);
 const [compare,setCompare]=useState(false),[compareStart,setCompareStart]=useState('2026-11-21'),[compareEnd,setCompareEnd]=useState('2026-11-21');
 useEffect(()=>{const q=new URL(window.location.href).searchParams,a=q.get('startDate')??shiftServiceDate(today(),-1),aEnd=q.get('endDate')??a,paired=q.has('compareStartDate')||q.has('compareEndDate'),b=q.get('compareStartDate')??'',bEnd=q.get('compareEndDate')??b;setStart(a);setEnd(aEnd);if(paired){setCompare(true);setCompareStart(b);setCompareEnd(bEnd)}setRange(q.get('selectionMode')==='range'||a!==aEnd||(paired&&b!==bEnd));setReady(true)},[]);
 useEffect(()=>{generation.current++;setReport(null);setError('');setLoading(false);setSelectionFeedback('')},[identity,allowed]);
 useEffect(()=>{if(error)errorRef.current?.focus()},[error]);
 const load=async()=>{
  if(!allowed||!identity)return;
  const token=++generation.current,scope=identity;setReport(null);setError('');setLoading(true);
  try{
   validatePeriod(start,end,range?'Period A':'Night A',range);
   const query=new URLSearchParams({propertyId:BAR_REPORT_PROPERTY,startDate:start,endDate:end});
   if(compare){validatePeriod(compareStart,compareEnd,range?'Period B':'Night B',range);query.set('compareStartDate',compareStart);query.set('compareEndDate',compareEnd);}
   const response=await fetch('/api/reports/bar-performance?'+query,{cache:'no-store'}),body=await response.json();
   if(token!==generation.current||scope!==identityRef.current)return;
   if(!response.ok||!body?.ok||body.report?.propertyId!==BAR_REPORT_PROPERTY||body.report.startDate!==start||body.report.endDate!==end||(compare&&(body.report.comparison?.propertyId!==BAR_REPORT_PROPERTY||body.report.comparison?.startDate!==compareStart||body.report.comparison?.endDate!==compareEnd)))throw Error(body?.error||'Saved report selection could not be confirmed.');
   setLoadId(token);setReportIdentity(scope);setReport(body.report);selectionUrl(start,end,compare,compareStart,compareEnd,range);setSelectionFeedback(range?`Loaded Period A: ${start} → ${end}${compare?`; Period B: ${compareStart} → ${compareEnd}`:''}.`:`Loaded Night A: ${start}${compare?`; Night B: ${compareStart}`:''}.`);
  }catch(e){if(token===generation.current&&scope===identityRef.current)setError(e instanceof Error?e.message:'Saved report unavailable.');}
  finally{if(token===generation.current&&scope===identityRef.current)setLoading(false);}
 };
 const select=(from:string,to=from)=>{generation.current++;setStart(from);setEnd(to);setReport(null);setError('');setLoading(false);setSelectionFeedback(`${range?`Period A selected: ${from||'choose From'} → ${to||'choose Through'}`:`Night A selected: ${from||'choose a night'}`}. Choose Load saved report to apply.`);selectionUrl(from,to,compare,compareStart,compareEnd,range)};
 const changeComparison=(enabled:boolean,from=compareStart,to=compareEnd)=>{generation.current++;setCompare(enabled);setCompareStart(from);setCompareEnd(to);setError('');setLoading(false);setSelectionFeedback(enabled?`${range?`Period B selected: ${from||'choose From'} → ${to||'choose Through'}`:`Night B selected: ${from||'choose a night'}`}. Choose Load saved report to apply.`:'Choose Load saved report to compare the original selection with previous matching weekdays.');selectionUrl(start,end,enabled,from,to,range);if(!enabled)setReport(current=>current?{...current,comparison:undefined}:null)};
 const changeMode=(next:boolean)=>{generation.current++;setRange(next);const aEnd=next?end:start,bEnd=next?compareEnd:compareStart;setEnd(aEnd);setCompareEnd(bEnd);setReport(null);setError('');setLoading(false);setSelectionFeedback(next?'Date range mode. Choose From and Through for each period, then Load saved report.':'Single-night mode. Each From date is now its selected night. Choose Load saved report to apply.');selectionUrl(start,aEnd,compare,compareStart,bEnd,next)};
 const selectWeeks=()=>{
  const {start,end,previousStart,previousEnd}=weeklyBarComparison(new Date());
  generation.current++;
  setRange(true);setCompare(true);setStart(previousStart);setEnd(previousEnd);setCompareStart(start);setCompareEnd(end);
  setError('');setReport(null);setLoading(false);
  setSelectionFeedback('Matching weekdays through the latest completed service night. Choose Load saved report to apply.');
  selectionUrl(previousStart,previousEnd,true,start,end,true);
 };
 const currentComparison=compare&&report?.comparison?.startDate===compareStart&&report?.comparison?.endDate===compareEnd?report.comparison:undefined;
 return <div className="page tools-page bar-performance-page"><PageHeader eyebrow="Reports / Saved operating evidence" title="Bar Performance" right="Apapacho · MXN · CDMX"/><ToolsNav/>
  <p><Link href="/tools/reports" prefetch={false}>← Reports</Link></p>
  {!allowed?<section className="card"><h2>Management reporting access required</h2><p>This combined report requires existing financial, guest, event and operational reporting rights for Apapacho. No staff permissions are expanded.</p></section>:<>
   <form id="bar-dates" className="card bar-performance-selection" noValidate onSubmit={e=>{e.preventDefault();void load()}} aria-label="Bar Performance selection">
    <div className="bar-performance-date-grid"><p className="policy">Apapacho · MXN · A service night runs from 07:00 to 06:59 the next day in Mexico City.</p>
     <label className="bar-performance-mode">Date selection<select aria-label="Date selection" value={range?'range':'night'} onChange={e=>changeMode(e.target.value==='range')}><option value="night">Single night</option><option value="range">Date range (optional)</option></select></label>
     {range&&<div className="bar-performance-presets"><button type="button" className="btn" onClick={selectWeeks}>Compare latest completed nights with last week</button></div>}
     <fieldset className="bar-performance-period"><legend>{range?'Period A · Service nights':'Night A'}</legend><div className={range?'bar-period-inputs':'bar-night-input'}><BarReportDateField id="bar-a-from" label={range?'From':'Service night'} ariaLabel={range?'Service date from':'Night A'} value={start} max={today()} onChange={value=>select(value,range?end:value)}/>{range&&<BarReportDateField id="bar-a-through" label="Through" ariaLabel="Service date through" value={end} max={today()} alignEnd onChange={value=>select(start,value)}/>}</div><button type="button" className="btn" onClick={()=>select('2026-11-28')}>Use November 28 for {range?'Period':'Night'} A</button></fieldset>
     <label className="bar-performance-compare-toggle"><input type="checkbox" aria-label={range?'Compare with another period':'Compare with another night'} checked={compare} onChange={e=>changeComparison(e.target.checked)}/>{range?'Compare with another period':'Compare with another night'}</label>
     {compare&&<fieldset className="bar-performance-period"><legend>{range?'Period B · Compare with':'Night B'}</legend><div className={range?'bar-period-inputs':'bar-night-input'}><BarReportDateField id="bar-b-from" label={range?'From':'Service night'} ariaLabel={range?'Compare with from':'Night B'} value={compareStart} max={today()} onChange={value=>changeComparison(true,value,range?compareEnd:value)}/>{range&&<BarReportDateField id="bar-b-through" label="Through" ariaLabel="Compare with through" value={compareEnd} max={today()} alignEnd onChange={value=>changeComparison(true,compareStart,value)}/>}</div><button type="button" className="btn" onClick={()=>changeComparison(true,'2026-11-21','2026-11-21')}>Use November 21 for {range?'Period':'Night'} B</button></fieldset>}
     <div className="bar-performance-load"><button className="btn primary" type="submit" disabled={loading||!ready}>{loading?'Reading saved evidence…':'Load saved report'}</button><p className="policy">{range?'Up to 31 service nights per period.':'Choose a single night or a date range.'} {!compare&&'The report automatically compares the previous matching weekdays. '}Dates stay in the link. Loading the report also checks for missing Mexico City airport weather.</p></div>
     {error&&<p ref={errorRef} tabIndex={-1} className="bar-performance-warning" role="alert">{error}</p>}{loading?<p role="status">Reading saved evidence for {compare?(range?'both selected periods':'both selected nights'):(range?'Period A':'Night A')}… No outcome is inferred while this loads.</p>:selectionFeedback&&!error?<p className="policy" role="status">{selectionFeedback}</p>:null}
    </div>
   </form>
   {compare&&report&&!currentComparison&&!loading&&<p role="status">Load saved report to apply the selected comparison. The original period remains below.</p>}
   {report&&reportIdentity===identity?<RegionalWeather key={loadId} report={report} showComparison={Boolean(currentComparison)} allowLinks={canAccessProductionPath(profile,'/operations/events')}/>:!loading&&!error?<section className="card"><h2>Choose the service night to understand</h2><p>See hourly sales and checks, comparable weekdays, published staff plans, regional weather and available guest/game/activity context. Missing evidence stays explicit.</p></section>:null}
  </>}
 </div>;
}
