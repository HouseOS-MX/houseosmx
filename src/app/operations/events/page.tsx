"use client";

import {useHouseRuntime} from "@/components/HouseRuntime";
import {NOT_AVAILABLE_YET} from "@/config/integrations/source-registry";

const groups=[
 ["EVENT",[["lead","Event Lead + MOD confirmed","Management"],["timing","Start / last call / close understood","Event Lead"]]],
 ["VENUE",[["venue","Venue inspected + layout complete","Bar"],["circulation","Guest circulation + access clear","Management"],["bathrooms","Bathrooms inspected before guest load","Cleaning"]]],
 ["SOUND / POWER",[["sound","Signal path tested end-to-end","Event Lead"],["power","Power + cables safe","Maintenance"],["backupAudio","Backup audio path available","Event Lead"]]],
 ["BAR",[["terminal","Payment path + fallback verified","Bar"],["stock","Service stock + ice buffer ready","Bar"],["water","Water freely available","Bar"]]],
 ["HOUSE PROTECTION",[["frontdesk","Reception knows event message / direction","Reception"],["night","Night / security escalation route confirmed","Night Staff"],["quiet","Quiet-hours transition owner confirmed","Night Staff"],["incident","Guest complaint / safety escalation path clear","Management"],["cleaning","Extra bathroom / common-area rounds scheduled","Cleaning"]]],
] as const;

export default function EventsPage(){
 const {state,addAudit}=useHouseRuntime();
 const preflight=state.eventPreflight;
 const recorded=Object.values(preflight);
 const ready=recorded.filter(x=>x==="READY").length;
 const risk=recorded.filter(x=>x==="AT_RISK").length;
 const blockers=recorded.filter(x=>x==="BLOCKER").length;
 const totalRequired=groups.reduce((sum,[,items])=>sum+items.length,0);
 const recordedCount=Object.keys(preflight).length;
 const readiness=recordedCount===0?NOT_AVAILABLE_YET:blockers?"NO-GO":risk?"GO WITH MITIGATION":recordedCount===totalRequired?"READY":"PARTIAL";

 return <div className="page event-page"><div className="pagehead"><div><div className="eyebrow">Event command · RECORDED OPERATING TRUTH ONLY</div><h1>Event command</h1></div><div className="right">preflight → owner → mitigation → verified baseline<br/>no simulated event phase, sales, noise or outcome confidence</div></div><div className="grid">
 <section className="card event-hero"><div className="lead"><span>Current event readiness</span><b>{readiness}</b><small>{recordedCount?`${recordedCount}/${totalRequired} standard checks have a recorded state`:"No active preflight has been recorded"}</small></div><div><span>Ready</span><b>{recordedCount?ready:NOT_AVAILABLE_YET}</b><small>recorded checks</small></div><div><span>At risk</span><b>{recordedCount?risk:NOT_AVAILABLE_YET}</b><small>recorded checks</small></div><div><span>Blockers</span><b>{recordedCount?blockers:NOT_AVAILABLE_YET}</b><small>recorded checks</small></div></section>

 <section className="card preflight-card"><div className="cardhead"><h3>Event preflight standard</h3><span>STANDARD + RECORDED STATE</span></div>{groups.map(([group,items])=><div className="preflight-group" key={group}><h4>{group}</h4>{items.map(([id,label,owner])=>{const status=preflight[id];return <div className="pf-row" key={id}><div><b>{label}</b><p>Required operating condition</p></div><span className="pf-owner">{owner}</span><span className={`pf-state ${status==="READY"?"ready":status==="BLOCKER"?"blocker":status==="AT_RISK"?"atrisk":""}`}>{status?status.replaceAll("_"," "):"NOT RECORDED"}</span></div>})}</div>)}</section>

 <section className="card event-side"><div className="cardhead"><h3>GO / NO-GO</h3><span>only from recorded preflight</span></div>{recordedCount?<div className={`go-gate ${blockers?"stop":risk?"risk":"go"}`}><b>{readiness}</b><p>{blockers?`${blockers} blocker${blockers===1?"":"s"} remain. Do not present the event as ready.`:risk?`${risk} recorded item${risk===1?"":"s"} require mitigation and ownership.`:recordedCount<totalRequired?`${totalRequired-recordedCount} required checks are still not recorded.`:"All required checks currently record READY."}</p></div>:<p className="policy">{NOT_AVAILABLE_YET}. House OS will not infer that an event is ready merely because no blocker has been entered.</p>}<div className="divider"/><p className="policy"><strong>Backbone note:</strong> explicit event-state entry and role permissions are part of the v1 completion checklist. Until then, this screen separates the operating standard from actual recorded state.</p></section>

 <section className="card event-live"><div className="cardhead"><h3>Live event indicators</h3><span>NOT AVAILABLE YET</span></div><p className="policy">Participation pace, guest mix, bar sales, noise, incidents and friction require authoritative live feeds or recorded House OS events. No prototype percentages or dB readings are shown.</p></section>

 <section className="card event-predict"><div className="cardhead"><h3>Outcome confidence</h3><span>NOT AVAILABLE YET</span></div><p className="policy">House OS will not generate a confidence score until the underlying inputs and formula are based on validated production data.</p></section>

 <section className="card event-memory"><div className="cardhead"><h3>Contingency standards</h3><span>PLAYBOOK · not incident state</span></div><div className="contingency-grid">{[["SOUND FAIL","Switch to verified backup path"],["TOO LOUD","Lower master / protect the house"],["INTOXICATED GUEST","Stop service · water · escalate"],["RAIN / VENUE","Activate configured backup"]].map(([a,b])=><button className="contingency" key={a} onClick={()=>addAudit("EVENT",`${a} contingency activated`,"Event Lead")}><b>{a}</b><span>{b}</span></button>)}</div><div className="divider"/><p className="policy"><strong>Close standard:</strong> the event is not finished until incidents and money movements that actually occurred are recorded, equipment is secured, the venue is restored, and the house returns to baseline.</p></section>
 </div></div>;
}
