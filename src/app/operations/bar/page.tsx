"use client";

import {useRouter} from "next/navigation";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {NOT_AVAILABLE_YET} from "@/config/integrations/source-registry";

export default function BarPage(){
 const router=useRouter();
 const {state,addAudit}=useHouseRuntime();
 const pf=state.eventPreflight;
 const entries=Object.entries(pf);
 const ready=entries.filter(([,value])=>value==="READY").length;
 const atRisk=entries.filter(([,value])=>value==="AT_RISK").length;
 const blockers=entries.filter(([,value])=>value==="BLOCKER").length;
 const readiness=entries.length?blockers?"BLOCKED":atRisk?"AT RISK":"READY":NOT_AVAILABLE_YET;
 const quick=(type:string)=>addAudit("BAR",`${type} quick action opened from Bar Dashboard`,"Bar");

 return <div className="page bar-page"><div className="pagehead"><div><div className="eyebrow">Bar operating console · REAL DATA ONLY</div><h1>Bar dashboard</h1></div><div className="right">service state → exceptions → next action<br/>sales and stock stay unavailable until an authoritative feed is connected</div></div><div className="grid">
 <section className="card bar-hero"><div className="lead"><span>Bar readiness</span><b>{readiness}</b><small>{entries.length?`${ready}/${entries.length} recorded preflight items ready`:"No live preflight record"}</small></div><div><span>Revenue</span><b>{NOT_AVAILABLE_YET}</b><small>POS / Parrot source required</small></div><div><span>Target</span><b>{NOT_AVAILABLE_YET}</b><small>approved target source required</small></div><div><span>Drinks / hr</span><b>{NOT_AVAILABLE_YET}</b><small>transaction feed required</small></div><div><span>Avg spend</span><b>{NOT_AVAILABLE_YET}</b><small>transaction feed required</small></div><div><span>COGS</span><b>{NOT_AVAILABLE_YET}</b><small>inventory + purchase source required</small></div></section>

 <section className="card bar-now"><div className="cardhead"><h3>NOW</h3><span>recorded exceptions + next actions</span></div>{entries.length?<div>{entries.filter(([,value])=>value!=="READY").slice(0,6).map(([key,status])=><div className="now-row" key={key}><span className="markstate">!</span><div><b>{key.replaceAll("_"," ")}</b><p>Recorded event-preflight state requires attention before it can be considered controlled.</p></div><span className="due">{status}</span></div>)}{!entries.some(([,value])=>value!=="READY")&&<div className="now-row"><span className="markstate">✓</span><div><b>No recorded bar preflight exception.</b><p>All currently recorded preflight items are READY.</p></div><span className="due">CONTROLLED</span></div>}</div>:<p className="policy">{NOT_AVAILABLE_YET}. No live bar/event preflight state has been recorded.</p>}<div className="quick-grid"><button onClick={()=>quick("Guest issue")}>+ Guest issue</button><button onClick={()=>quick("Maintenance")}>+ Maintenance</button><button onClick={()=>quick("Stock issue")}>+ Stock issue</button><button onClick={()=>quick("Intoxication / safety")}>+ Intoxication / safety</button></div></section>

 <section className="card bar-event"><div className="cardhead"><h3>Event readiness</h3><span>{entries.length?"HOUSE OS RECORDED STATE":"NOT AVAILABLE YET"}</span></div>{entries.length?<div className={`go-gate ${blockers?"stop":atRisk?"risk":"go"}`}><b>{blockers?"NO-GO":atRisk?"GO WITH MITIGATION":"READY"}</b><p>{blockers?`${blockers} recorded blocker${blockers===1?"":"s"} require resolution or explicit override.`:atRisk?`${atRisk} recorded readiness item${atRisk===1?"":"s"} require mitigation.`:"All recorded preflight items are ready."}</p></div>:<p className="policy">No current event-preflight record exists. House OS will not infer whether the bar is in PREP, LIVE or CLOSE state.</p>}<div className="actions"><button className="btn primary" onClick={()=>router.push("/operations/events")}>Open Event Command</button></div></section>

 <section className="card bar-sales"><div className="cardhead"><h3>Sales / hour</h3><span>NOT AVAILABLE YET</span></div><p className="policy">Hourly sales will populate only from an authoritative POS/Parrot transaction feed. No synthetic sales curve is shown.</p></section>

 <section className="card bar-stock"><div className="cardhead"><h3>Stock attention</h3><span>NOT AVAILABLE YET</span></div><p className="policy">Beer, garnish, consumables, waste and low-stock alerts require verified inventory movements or a connected stock source. House OS will not assume stock is OK.</p></section>

 <section className="card bar-service"><div className="cardhead"><h3>Service health</h3><span>RECORDED SIGNALS ONLY</span></div><p className="policy">Guest wait, payment friction and safety status will appear here only when they are derived from recorded guest cases, incidents or connected operational signals.</p></section>

 <section className="card bar-manager"><div className="cardhead"><h3>Bar Manager lens</h3><span>NO ESTIMATED FINANCIALS</span></div><div className="manager-grid"><div><span>Revenue</span><b>{NOT_AVAILABLE_YET}</b><small>POS / Parrot</small></div><div><span>COGS</span><b>{NOT_AVAILABLE_YET}</b><small>inventory + purchasing</small></div><div><span>Gross contribution</span><b>{NOT_AVAILABLE_YET}</b><small>requires revenue + COGS</small></div><div><span>Waste + comps</span><b>{NOT_AVAILABLE_YET}</b><small>verified movement source</small></div></div><div className="divider"/><p className="policy"><strong>Truth rule:</strong> bar performance will never be back-filled with demo sales, target, stock or COGS numbers.</p></section>

 <section className="card bar-close"><div className="cardhead"><h3>Close / return to baseline</h3><span>STANDARD · NOT LIVE STATUS</span></div><div className="close-track">{[["LAST CALL","required"],["POS","reconcile"],["INVENTORY","secure"],["CLEAN","bar + terrace"],["DAMAGE","check"],["BASELINE","restore house"]].map(([a,b])=><div className="close-step" key={a}><b>{a}</b><span>{b}</span></div>)}</div><p className="policy">These are operating-standard steps, not claims that today&apos;s close has been completed.</p></section>
 </div></div>;
}
