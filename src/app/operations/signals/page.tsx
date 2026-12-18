import Link from 'next/link';
import {getThreeSAlerts,type HouseSignal} from '@/server/three-s-read';
import {operatingDateFor,HOUSE_TIME_ZONE} from '@/domain/operating-day';
import ManualSignals from './ManualSignals';
import {reviewSignals,subjectDay} from './review';
import {SignalBookmark} from './SignalBookmark';
import styles from './signals.module.css';

export const runtime='nodejs';
export const dynamic='force-dynamic';

type Source=Awaited<ReturnType<typeof getThreeSAlerts>>;
const pct=(value:number|string|null)=>value===null?'—':Math.round(Number(value)*100)+'%';
const label=(value:string)=>value.replaceAll('_',' ').toLowerCase();
const dayLabel=(day:string)=>new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'}).format(new Date(day));
const stamp=(time:string)=>Number.isFinite(Date.parse(time))?new Intl.DateTimeFormat('en-US',{timeZone:HOUSE_TIME_ZONE,dateStyle:'medium',timeStyle:'short'}).format(new Date(time)):'Unknown';

function Evidence({signal}:{signal:HouseSignal}){
 const m=signal.metrics_json;
 const coverage=typeof m.captureCoverage==='number'?pct(m.captureCoverage):'Unknown';
 const allGuestCoverage=typeof m.allGuestCoverage==='number'?pct(m.allGuestCoverage):'Unknown';
 const readinessCoverage=typeof m.readinessCoverage==='number'?pct(m.readinessCoverage):'Unknown';
 return <>{signal.signal_key==="dob-capture-coverage"&&<p className="policy">Eligible {String(m.eligibleGuests??"—")} · determinable {String(m.determinableDobPopulation??"—")} · present {String(m.dobPresent??"—")} · missing {String(m.dobMissing??"—")} · unknown {String(m.dobUnknown??"—")} · coverage {coverage||"Unknown"} · {String(m.completeness??"INCOMPLETE")}</p>}
  {signal.signal_key==="nationality-capture-coverage"&&<p className="policy">Eligible {String(m.eligibleGuests??"—")} · resolved {String(m.resolvedIdentities??"—")} · unresolved {String(m.unresolvedIdentities??"—")} · known {String(m.countryKnown??m.nationalityKnown??"—")} · missing {String(m.countryMissing??m.nationalityMissing??"—")} · unknown {String(m.countryUnknown??m.nationalityUnknown??"—")} · conflict {String(m.countryConflict??m.nationalityConflict??"—")} · determinable coverage {coverage||"Unknown"} · all guests {allGuestCoverage} · {String(m.completeness??"INCOMPLETE")}</p>}
  {signal.signal_key==="turnover-readiness"&&<p className="policy">Eligible {String(m.eligibleTurnovers??"—")} · cleaning required {String(m.cleaningRequired??"—")} · in progress {String(m.cleaningInProgress??"—")} · awaiting verification {String(m.awaitingVerification??"—")} · verified ready {String(m.verifiedReady??"—")} · blocked {String(m.blocked??"—")} · unknown {String(m.unknown??"—")} · readiness coverage {readinessCoverage} · {String(m.completeness??"INCOMPLETE")}</p>}
  {signal.signal_key.startsWith("occupancy-threshold:")&&<p className="policy">Subject {String(m.subjectDate??"—")} · T-{String(m.daysUntil??"—")} · booked {String(m.bookedPhysicalUnits??"Unknown")} / live {String(m.livePhysicalUnits??"Unknown")} physical units · occupancy {m.occupancyPct===null||m.occupancyPct===undefined?"Unknown":`${String(m.occupancyPct)}%`} · target 75% · {String(m.sourceState??"INCOMPLETE")}</p>}
  {signal.signal_key.startsWith("event-readiness:")&&<p className="policy">{String(m.lifecycle??"—")} · starts in {String(m.hoursUntilStart??"—")}h · required {String(m.requiredActions??"—")} · live {String(m.liveActions??"—")} · missing {Array.isArray(m.missingActionIds)?m.missingActionIds.length:"—"} · unassigned {Array.isArray(m.unassignedActionIds)?m.unassignedActionIds.length:"—"} · blocked {Array.isArray(m.blockedActionIds)?m.blockedActionIds.length:"—"} · dependency blockers {Array.isArray(m.unresolvedBlockingDependencies)?m.unresolvedBlockingDependencies.length:"—"} · {String(m.readiness??"INCOMPLETE")}</p>}</>;
}

function reviewNote(row:HouseSignal){
 if(row.signal_key.startsWith('occupancy-threshold:')){
  const m=row.metrics_json;
  if(m.sourceState!=='CURRENT'||m.signalState==='INCOMPLETE')return 'Confirm the latest bookings and capacity before acting.';
  if(m.signalState==='BELOW_THRESHOLD')return m.lifecycle==='NOT_YET_ENFORCEABLE'
   ?'Watch bookings. The three-day action window has yet to start.'
   :'Check remaining inventory and pricing with Revenue.';
 }
 if(row.signal_key.startsWith('event-readiness:'))return 'Review the event lead, open actions and blockers in Event Command.';
 if(row.signal_key.endsWith('-capture-coverage'))return 'Check the missing guest details in Cloudbeds.';
 return null;
}

function overview(warnings:HouseSignal[],today:string){
 if(!warnings.length)return 'No automatic warnings need attention in this snapshot.';
 const occupancy=warnings.filter(s=>s.signal_key.startsWith('occupancy-threshold:')&&s.metrics_json.signalState==='BELOW_THRESHOLD'&&s.metrics_json.sourceState==='CURRENT'&&typeof s.metrics_json.occupancyPct==='number'&&(subjectDay(s)??'')>=today);
 const lead=warnings[0];
 if(occupancy.length===warnings.length){
  const first=occupancy[0],day=subjectDay(first);
  return (occupancy.length===1?'One date is':occupancy.length+' dates are')+' below the occupancy target. '+
   (day?dayLabel(day):'The highest priority date')+' is at '+String(first.metrics_json.occupancyPct)+'% against a '+String(first.metrics_json.thresholdPct??75)+'% target.';
 }
 return (warnings.length===1?'One warning needs attention. ':warnings.length+' warnings need attention. ')+'Review first — '+lead.title;
}

function automatic(data:Source,today:string){
 const groups=reviewSignals(data.signals,today);
 const {warnings,positive,watch,information,history}=groups;
 const standards=new Map(data.standards.map(s=>[s.id,s]));
 const show=(signal:HouseSignal)=>{
  const day=subjectDay(signal),m=signal.metrics_json;
  const standard=signal.standard_id?standards.get(signal.standard_id):null;
  const linked=data.signalRequirements.filter(r=>r.signal_id===signal.id);
  const occupancy=signal.signal_key.startsWith('occupancy-threshold:')?day:null;
  const emphasis=signal.severity==='CRITICAL'||signal.severity==='ATTENTION';
  const note=day&&day<today?'Confirm whether follow-up is still needed for this past date.':reviewNote(signal);
  return <details key={signal.id} id={'signal-'+signal.id} className={styles.row}>
   <summary>
    <span className={styles.tag} data-tone={emphasis?signal.severity:signal.polarity==='STRENGTH'?'positive':'neutral'}>{label(signal.severity)}</span>
    <span className={styles.topic}>
     <strong>{occupancy?'Occupancy · '+dayLabel(occupancy):signal.title}</strong>
     <span>{occupancy&&typeof m.occupancyPct==='number'?
      m.occupancyPct+'% booked · '+String(m.bookedPhysicalUnits??'—')+' of '+String(m.livePhysicalUnits??'—')+' units · target '+String(m.thresholdPct??75)+'% · '+label(String(m.sourceState??'Unknown')):signal.summary}</span>
     {emphasis&&note&&<span className={styles.action}>{note}</span>}
    </span>
    <span className={styles.meta}>{day&&day<today?'Past date · ':''}{occupancy?(m.lifecycle==='NOT_YET_ENFORCEABLE'?'Monitor':label(signal.domain)):(day?dayLabel(day):'Detected '+stamp(signal.detected_at))}
    {linked.length>0&&<b>{linked.length} linked {linked.length===1?'task':'tasks'}</b>}</span>
   </summary>
   <div className={styles.evidence}>
    <b>{signal.title}</b><p>{signal.summary}</p>
    <Evidence signal={signal}/>
    <p>{label(signal.domain)} · {label(signal.signal_type)} · {label(signal.status)} · {signal.occurrence_count} recorded · {signal.confidence===null?'Source calculation':'Confidence '+pct(signal.confidence)} · Detected {stamp(signal.detected_at)} CDMX</p>
    {standard&&<p><b>{standard.title}</b> · {standard.statement}</p>}
    {note&&!emphasis&&day&&day>=today&&signal.polarity!=='STRENGTH'&&<p>{note}</p>}
    {linked.map(r=><Link key={r.id} prefetch={false} href={'/operations/requirements/'+encodeURIComponent(r.id)}>{r.status} · {r.required_outcome} →</Link>)}
    {!linked.length&&<p>No match among the latest 50 linked tasks.</p>}
   </div>
  </details>;
 };
 const fold=(title:string,rows:HouseSignal[],description:string)=><details className={styles.panel}>
  <summary>{title} <span>{rows.length}</span></summary>
  <p>{description}</p>{rows.map(show)}
 </details>;
 return {
  lead:<>
   <section aria-label="Executive summary" className={styles.lead}>
    <div><div className={styles.kicker}>Executive summary · {dayLabel(today)} · CDMX</div>
     <h2>{overview(warnings,today)}</h2>
     <p>{warnings.length?((subjectDay(warnings[0])??today)<today?'Confirm that the past warning still needs follow-up.':reviewNote(warnings[0])||'Open the first warning to check its evidence and linked work.'):'Check observations and guest feedback for issues still under review.'}</p>
    </div>
    <div className={styles.figures}>{[['Warnings',warnings.length],['Watching',watch.length],['Positive',positive.length]].map(([name,n])=><div key={name}><b>{n}</b>{name}</div>)}</div>
   </section>
   <section className={styles.panel} aria-label="Early warnings">
    <h2>Early warnings <span>{warnings.length}</span></h2>
    {warnings.length?warnings.map(show):<p>No critical or attention flags in the automatic signals.</p>}
   </section>
  </>,
  more:<>
   {fold('Under observation',watch,'Watch flags and risks without an urgent warning. Check the date of the evidence.')}
   {fold('Positive signals',positive,'Recorded strengths. Open a row to see what met the standard.')}
   {fold('Other observations',information,'Additional information from the latest automatic records.')}
   {fold('History · past dates',history,'Past events, stays and service dates still marked open by the source. Anything flagged critical or needing attention stays above.')}
  </>
 };
}

export default async function SignalsPage({searchParams}:{searchParams?:Promise<{signal?:string|string[]}>}){
 const query=await searchParams,initialSignalId=typeof query?.signal==='string'?query.signal:undefined;
 let review;
 try{review=automatic(await getThreeSAlerts('signals'),operatingDateFor());}
 catch{review=null;}
 return <div className={styles.page}>
  <header className={styles.head}><h1>Signals</h1>
   <nav aria-label="Related pages"><Link href="/operations/senses">Senses</Link><Link href="/operations/standards">Standards</Link><Link prefetch={false} href="/operations/automation">Deeper House →</Link></nav>
  </header>
  <SignalBookmark/>
  {review?.lead??<section className={styles.panel} role="alert"><h2>Automatic signals unavailable</h2><p>Reload to try again. Guest feedback loads separately.</p></section>}
  <ManualSignals initialSignalId={initialSignalId}/>
  {review?.more}
 </div>;
}
