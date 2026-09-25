import Link from "next/link";
import {getThreeSOverview} from "@/server/three-s-read";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const value=(n:number|string|null,unit:string|null)=>n!==null?`${n}${unit?` ${unit}`:""}`:"—";

export default async function SensesPage(){
  try{
    const data=await getThreeSOverview();
    const online=data.senses.devices.filter(d=>d.status==="ACTIVE"||d.status==="ONLINE").length;
    return <div className="page">
      <div className="pagehead"><div><div className="eyebrow">Three S / perception</div><h1>Senses</h1></div><div className="right">raw perception before interpretation<br/>what the house can directly observe</div></div>
      <div className="actions" style={{marginBottom:18}}><Link className="btn primary" href="/operations/senses">Senses</Link><Link className="btn" href="/operations/signals">Signals</Link><Link className="btn" href="/operations/standards">Standards</Link></div>
      <section className="card"><div className="cardhead"><h3>Perception layer</h3><span>devices + observations + music sense</span></div><div className="audit37-summary"><div><b>{data.senses.devices.length}</b><span>registered devices</span></div><div><b>{online}</b><span>online</span></div><div><b>{data.senses.recentObservations.length}</b><span>recent observations</span></div><div><b>{data.senses.recentMusic.length}</b><span>music detections</span></div></div><p className="policy">Senses should remain factual. Meaning belongs in Signals; expectation belongs in Standards.</p></section>
      <div className="audit37-shell" style={{marginTop:20}}><section className="card audit37-main"><div className="cardhead"><h3>Recent observations</h3><span>latest 100</span></div>{data.senses.recentObservations.length?data.senses.recentObservations.map(o=>{const guestRef=typeof o.payload_json?.guestRef==="string"?o.payload_json.guestRef:"",unknownCount=Number(o.payload_json?.unknownCount||0);return <div className="condition-row" key={o.id}><div className="condition-head"><b>{o.observation_type.replaceAll("_"," ")}</b><span>{new Date(o.occurred_at).toLocaleString("en-MX",{timeZone:"America/Mexico_City"})}</span></div><p>{o.observation_type==="GUEST_DOB_CAPTURE"?`${o.text_value}${guestRef?` · guest ${guestRef}`:unknownCount?` · ${unknownCount} unresolved guest positions`:""}`:`${value(o.numeric_value,o.unit)}${o.text_value?` · ${o.text_value}`:""}`}</p></div>}):<p className="policy">No Sense observations have been stored yet. The plumbing exists; this is an honest empty state, not a missing dashboard metric.</p>}</section>
      <section className="card condition-card"><div className="cardhead"><h3>Music Sense</h3><span>latest detections</span></div>{data.senses.recentMusic.length?data.senses.recentMusic.map(m=><div className="condition-row" key={m.id}><div className="condition-head"><b>{m.title||"Unknown track"}</b><span>{m.artist||"Unknown artist"}</span></div><p>{new Date(m.detected_at).toLocaleString("en-MX",{timeZone:"America/Mexico_City"})}{m.level_dbfs!==null?` · ${m.level_dbfs} dBFS`:""}</p></div>):<p className="policy">No music detections are stored yet.</p>}</section></div>
      {data.senses.devices.length>0&&<><div className="pagehead" style={{marginTop:20}}><div><div className="eyebrow">Devices</div><h1 style={{fontSize:26}}>What can currently perceive the house</h1></div></div><div className="std-grid">{data.senses.devices.map(device=><section className="standard" key={device.id}><span className="num">{device.sense_type} / {device.status}</span><h3>{device.name}</h3><p>{device.zone||"No zone assigned"}</p><footer><span>{device.last_observation_at?`Last observation ${new Date(device.last_observation_at).toLocaleString("en-MX",{timeZone:"America/Mexico_City"})}`:"No observations yet"}</span><span>{device.last_error?"ERROR":"OK"}</span></footer></section>)}</div></>}
    </div>;
  }catch(error){return <div className="page"><div className="pagehead"><div><div className="eyebrow">Three S / perception</div><h1>Senses</h1></div></div><section className="card"><h3>Senses unavailable</h3><p className="policy">{error instanceof Error?error.message:"The perception store could not be read."}</p></section></div>}
}
