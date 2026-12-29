"use client";

import {useRef,useState} from "react";
import {alertKind,type IncidentTime,type Intake} from "@/domain/ops-safety";
import {getClientSecuritySnapshot} from "@/lib/client-security-context";
import {staffDraftField,type useStaffDraft} from "@/lib/use-staff-draft";
import styles from "./GuestIssueCapture311.module.css";

const emptyIntake:Intake={
 risk:"unknown",happened:{precision:"unknown"},received:{precision:"unknown"},
 receivedBy:"",reportedBy:"",channel:"",firstAction:"",
};

// Mexico City has stayed on UTC−06:00 since October 2022. Never interpret a
// desk time in the tablet's timezone or substitute the filing time for a gap.
function deskTime(at?:string){
 return at&&Number.isFinite(Date.parse(at))?new Date(Date.parse(at)-360*60000).toISOString().slice(0,16):"";
}

function TimeEntry({label,time,change,askFirst=false}:{
 label:string;time:IncidentTime;change:(next:IncidentTime)=>void;askFirst?:boolean;
}){
 const options=[["unknown","Unknown"],["exact","Exact"],["estimated","Estimated"]] as const;
 return <div className={styles.timeEntry}>
  <label>
   <span>{label}</span>
   {(!askFirst||time.precision!=="unknown")&&<input type="datetime-local" value={deskTime(time.at)} max={deskTime(new Date().toISOString())}
    onChange={event=>{
     const local=event.target.value;
     change(local&&Number.isFinite(Date.parse(local+"-06:00"))?{precision:time.precision==="estimated"?"estimated":"exact",at:new Date(local+"-06:00").toISOString()}:{precision:"unknown"});
    }}/>}
  </label>
  <div role="group" aria-label={askFirst?"First report accuracy":"Incident time accuracy"} className={styles.choices}>
   {options.map(([precision,word])=><button key={precision} type="button" aria-pressed={time.precision===precision}
    onClick={()=>change(precision==="unknown"?{precision}:{...time,precision})}>{word}</button>)}
  </div>
 </div>;
}

export function refreshOpsSafety(){
 window.dispatchEvent?.(new CustomEvent("ops-safety-refresh"));
}

export function useGuestIssueIntake(draft:ReturnType<typeof useStaffDraft>,submitted?:Intake){
 const [saved,update]=staffDraftField(draft,"safetyIntake",emptyIntake);
 const value=submitted??saved;
 const change=(fields:Partial<Intake>)=>update(current=>({...current,...fields}));
 const [sending,setSending]=useState(false),[error,setError]=useState("");
 const busy=useRef(false);
 const retry=draft.fields.safetyRequest;
 const invalid=[value.happened,value.received].some(t=>t.precision!=="unknown"&&(!t.at||!Number.isFinite(Date.parse(t.at))||Date.parse(t.at)>Date.now()))
  ?"Enter a past time for each estimate or exact time, or choose Unknown."
  :value.happened.precision==="exact"&&value.received.precision==="exact"&&value.happened.at!>value.received.at!
   ?"First contact precedes the incident. Check both times or mark approximate times as estimated.":"";
 async function raise(kind:string|null,roomId?:string){
  if(busy.current||value.alertId||(!kind&&!retry))return;
  const authority=getClientSecuritySnapshot();
  if(authority.phase!=="VERIFIED"){
   setError("House OS cannot confirm your access. Call the duty manager now.");
   return;
  }
  const sameAccount=()=>{
   const current=getClientSecuritySnapshot();
   return current.identity===authority.identity&&current.resetVersion===authority.resetVersion;
  };
  busy.current=true;setSending(true);setError("");
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),15000);
  try{
   // Preserve the request before sending. A lost response must retry the
   // same alert even if the room or category changes before the retry.
   const body=retry||JSON.stringify({action:"raise",requestId:crypto.randomUUID(),kind,roomId});
   if(!retry)draft.change("safetyRequest",body);
   const response=await fetch("/api/ops-safety",{method:"POST",headers:{"content-type":"application/json"},body,signal:controller.signal});
   const result=await response.json().catch(()=>null);
   if(!sameAccount())return;
   if(!response.ok||!result?.ok||!result.alert?.id){
    if(response.status===400||response.status===403)draft.forget(["safetyRequest"]);
    throw Error(result?.error||"Alert could not be confirmed.");
   }
   draft.update({safetyIntake:JSON.stringify({...value,alertId:result.alert.id}),safetyRequest:""});
   refreshOpsSafety();
  }catch(reason){
   if(sameAccount())setError((reason instanceof Error?reason.message:"Alert could not be confirmed.")+" Call the duty manager now and retry the alert.");
  }finally{
   clearTimeout(timeout);busy.current=false;setSending(false);
  }
 }

 function riskPanel(category:string,severity:string,policyLevel?:number|null,roomId?:string){
  const kind=alertKind({category,severity,policyLevel,risk:value.risk});
  const urgent=Boolean(kind||retry||value.alertId);
  return <section className={styles.risk} data-urgent={urgent}>
   <strong>Is anyone at risk right now, or does a room need immediate containment?</strong>
   <div role="group" aria-label="Immediate risk" className={styles.choices}>
    {(["yes","unsure","no"] as const).map(answer=><button key={answer} type="button"
     disabled={Boolean(sending||retry||value.alertId||submitted)} aria-pressed={answer===value.risk}
     onClick={()=>{setError("");change({risk:answer})}}>{answer==="yes"?"Yes":answer==="unsure"?"Unsure":"No"}</button>)}
   </div>
   {urgent&&<div className={styles.urgent}>
    {value.alertId?<strong role="status">Ops alert recorded. Check with management and finish this report to link the case.</strong>:<>
     <button type="button" disabled={sending||Boolean(submitted)} className={styles.raise} onClick={()=>void raise(kind,roomId)}>
      {sending?"Alerting Ops…":retry?"Retry Ops alert":"Alert all Ops now"}
     </button>
     <span>{retry?"Confirm this alert before filing the case.":"Alert staff before filling in details, or the alert will be raised when you file."}</span>
    </>}
    {error&&<strong role="alert">{error}</strong>}
    <span>{category==="Bed Bugs"?"Keep the room out of use. File the case to record the room hold.":"For immediate danger, get to safety and call 911. Never confront someone alone."}</span>
   </div>}
  </section>;
 }

 const timeline=<section className={styles.timeline}>
  <div className={styles.detail}>
   <strong>Incident timeline · Mexico City</strong>
   <p>Use the first time any staff member knew, even on a previous shift. Leave unknown facts blank. House OS records who files the case and when.</p>
  </div>
  <TimeEntry label="When did it happen?" time={value.happened} change={happened=>change({happened})}/>
  <TimeEntry label="When did staff first know?" time={value.received} change={received=>change({received})} askFirst/>
  <label><span>Who first reported it?</span><input value={value.reportedBy} maxLength={100} placeholder="Guest, witness or staff" onChange={e=>change({reportedBy:e.target.value})}/></label>
  <label><span>Who first received it?</span><input value={value.receivedBy} maxLength={100} placeholder="Staff name or role" onChange={e=>change({receivedBy:e.target.value})}/></label>
  <label><span>How did staff find out?</span>
   <select value={value.channel} onChange={e=>change({channel:e.target.value})}>
    <option value="">Unknown</option>
    {["In person","Phone","Message","Email","Staff observation","Other"].map(channel=><option key={channel}>{channel}</option>)}
   </select>
  </label>
  <label><span>First action or handoff</span><input value={value.firstAction} maxLength={400} placeholder="What, who and when" onChange={e=>change({firstAction:e.target.value})}/></label>
 </section>;
 return {value,invalid,blocked:Boolean(sending||retry),sending,riskPanel,timeline};
}
