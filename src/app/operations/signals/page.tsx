import Link from "next/link";
import {getThreeSOverview} from "@/server/three-s-read";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const pct=(value:number|string|null)=>value===null?"—":`${Math.round(Number(value)*100)}%`;
const label=(value:string)=>value.replaceAll("_"," ").toLowerCase();

export default async function SignalsPage(){
  try{
    const data=await getThreeSOverview();
    const standards=new Map(data.standards.map(s=>[s.id,s]));
    const requirementCount=new Map<string,number>();
    for(const requirement of data.signalRequirements)if(requirement.signal_id)requirementCount.set(requirement.signal_id,(requirementCount.get(requirement.signal_id)||0)+1);
    const attention=data.signals.filter(s=>s.severity==="CRITICAL"||s.severity==="ATTENTION").length;
    const watching=data.signals.filter(s=>s.status==="WATCHING").length;
    const strengths=data.signals.filter(s=>s.polarity==="STRENGTH").length;
    return <div className="page">
      <div className="pagehead"><div><div className="eyebrow">Three S / interpretation</div><h1>Signals</h1></div><div className="right">evidence → meaning → standard<br/>a signal deserves attention, not automatic reaction</div></div>
      <div className="actions" style={{marginBottom:18}}><Link className="btn" href="/operations/senses">Senses</Link><Link className="btn primary" href="/operations/signals">Signals</Link><Link className="btn" href="/operations/standards">Standards</Link></div>
      <section className="card"><div className="cardhead"><h3>House attention</h3><span>live interpreted evidence</span></div><div className="audit37-summary"><div><b>{data.signals.length}</b><span>open signals</span></div><div><b>{attention}</b><span>need attention</span></div><div><b>{watching}</b><span>watching</span></div><div><b>{strengths}</b><span>strengths</span></div></div></section>
      <div className="pagehead" style={{marginTop:20}}><div><div className="eyebrow">Current interpretation</div><h1 style={{fontSize:26}}>What the evidence is telling us</h1></div><div className="right">patterns are hypotheses until repeated evidence confirms them</div></div>
      {data.signals.length?<div className="std-grid">{data.signals.map(signal=>{const standard=signal.standard_id?standards.get(signal.standard_id):null,m=signal.metrics_json,coverage=typeof m.captureCoverage==="number"?`${Math.round(m.captureCoverage*100)}%`:null,allGuestCoverage=typeof m.allGuestCoverage==="number"?`${Math.round(m.allGuestCoverage*100)}%`:"Unknown",readinessCoverage=typeof m.readinessCoverage==="number"?`${Math.round(m.readinessCoverage*100)}%`:"Unknown";return <section className="standard" key={signal.id}><span className="num">{signal.domain} / {signal.severity}</span><h3>{signal.title}</h3><p>{signal.summary}</p>{signal.signal_key==="dob-capture-coverage"&&<p className="policy">Eligible {String(m.eligibleGuests??"—")} · determinable {String(m.determinableDobPopulation??"—")} · present {String(m.dobPresent??"—")} · missing {String(m.dobMissing??"—")} · unknown {String(m.dobUnknown??"—")} · coverage {coverage||"Unknown"} · {String(m.completeness??"INCOMPLETE")}</p>}{signal.signal_key==="nationality-capture-coverage"&&<p className="policy">Eligible {String(m.eligibleGuests??"—")} · resolved {String(m.resolvedIdentities??"—")} · unresolved {String(m.unresolvedIdentities??"—")} · known {String(m.nationalityKnown??"—")} · missing {String(m.nationalityMissing??"—")} · unknown {String(m.nationalityUnknown??"—")} · conflict {String(m.nationalityConflict??"—")} · determinable coverage {coverage||"Unknown"} · all guests {allGuestCoverage} · {String(m.completeness??"INCOMPLETE")}</p>}{signal.signal_key==="turnover-readiness"&&<p className="policy">Eligible {String(m.eligibleTurnovers??"—")} · cleaning required {String(m.cleaningRequired??"—")} · in progress {String(m.cleaningInProgress??"—")} · awaiting verification {String(m.awaitingVerification??"—")} · verified ready {String(m.verifiedReady??"—")} · blocked {String(m.blocked??"—")} · unknown {String(m.unknown??"—")} · readiness coverage {readinessCoverage} · {String(m.completeness??"INCOMPLETE")}</p>}<p className="policy">{label(signal.signal_type)}{signal.confidence===null?" · deterministic source calculation":` · confidence ${pct(signal.confidence)}`} · {signal.occurrence_count} current signal</p>{standard&&<p><b>STANDARD</b><br/>{standard.title} — {standard.statement}</p>}<footer><span>{signal.status}</span><span>{requirementCount.get(signal.id)||0} linked requirements</span></footer></section>})}</div>:<section className="card"><p className="policy">No active signals. House OS has not detected evidence that currently deserves attention.</p></section>}
    </div>;
  }catch(error){return <div className="page"><div className="pagehead"><div><div className="eyebrow">Three S / interpretation</div><h1>Signals</h1></div></div><section className="card"><h3>Signals unavailable</h3><p className="policy">{error instanceof Error?error.message:"The intelligence store could not be read."}</p></section></div>}
}
