"use client";

import {useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";

export default function HandoverPage(){
 const {state,submitHandover}=useHouseRuntime();
 const [condition,setCondition]=useState("");
 const [note,setNote]=useState("");
 const carry=state.tasks.filter(t=>t.status!=="VERIFIED").slice(0,6);
 const canSubmit=Boolean(condition&&note.trim());
 const submit=()=>{if(!canSubmit)return;submitHandover(`${condition}. ${note.trim()}`,carry.length?`${carry.length} recorded open outcomes remain owned.`:"No recorded carry-forward outcomes.",carry[0]?`${carry[0].owner} keeps ${carry[0].title} until verified.`:"No next action was inferred because no open outcome is recorded.");setNote("");setCondition("")};
 return <div className="page"><div className="pagehead"><div><div className="eyebrow">Shift continuity · RECORDED FACTS ONLY</div><h1>Handover</h1></div><div className="right">facts → exceptions → ownership → next action<br/>no pre-filled shift story</div></div><div className="handover-layout"><div>
 <section className="card handover-block"><div className="cardhead"><h3>Condition leaving your shift</h3><span>operator must choose</span></div><div className="choicegrid">{[["Stable","No material risks observed"],["Stable with exceptions","House can operate; recorded items remain open"],["At risk","Manager attention required"]].map(([title,sub])=><button key={title} className={`choice ${condition===title?"active":""}`} onClick={()=>setCondition(title)}><b>{title}</b><span>{sub}</span></button>)}</div></section>
 <section className="card handover-block"><div className="cardhead"><h3>What changed this shift?</h3><span>enter observed facts</span></div><textarea value={note} onChange={e=>setNote(e.target.value)} placeholder="Record only what actually happened this shift. Do not describe the expected or normal state."/></section>
 <section className="card"><div className="cardhead"><h3>Submit handover</h3><span>creates audit event</span></div><p className="policy">House OS does not pre-populate incidents, event state, Wi-Fi problems, cleanliness failures or payment issues. The outgoing operator records what actually occurred.</p><button className="btn primary" disabled={!canSubmit} onClick={submit}>Submit + notify next shift</button></section></div><div>
 <section className="card"><div className="cardhead"><h3>Carry-forward ownership</h3><span>{carry.length} recorded open</span></div>{carry.length?carry.map(t=><div className="carry" key={t.id}><div className="carryhead"><b>{t.title}</b><span className="tag warn">{t.status.replaceAll("_"," ")}</span></div><p>{t.desiredOutcome}</p><div className="carrymeta"><span>OWNER · {t.owner}</span><span>DUE · {t.dueAt}</span><span>VERIFY · {t.verificationPolicy}</span></div></div>):<div className="empty-state">No recorded carry-forward ownership. House OS will not infer that this means every possible condition is healthy.</div>}</section></div></div></div>;
}
