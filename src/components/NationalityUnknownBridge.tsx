"use client";

import {useEffect,useState} from "react";
import {createPortal} from "react-dom";
import {usePathname} from "next/navigation";

type CheckInAudit={
 reservationID:string;
 checkedInAt:string|null;
 actorType:string|null;
 actorID:string|null;
 actorName:string|null;
 attribution:"CAPTURED_USER"|"CAPTURED_SYSTEM"|"HISTORY_NOT_CAPTURED";
};
type MissingOriginGuest={
 reservationID:string;
 guestID:string|null;
 guestName:string;
 checkIn:string|null;
 checkOut:string|null;
 originStatus:"UNKNOWN";
 checkInAudit:CheckInAudit;
};
type DetailResponse={
 ok:true;
 date:string;
 asOf:string;
 coverage:{expectedGuests:number;rosterGuests:number;known:number;unknown:number;shortfall:number};
 missingGuests:MissingOriginGuest[];
 diagnostics:{source:string;profileLookups:number;reservationLookups:number;lookupFailures:number};
 tracking:{status:"ACTIVE"|"SETUP_FAILED"|"UNAVAILABLE";detail:string};
};

const shortDate=(value:string|null)=>value?value.slice(0,10):"—";
const checkedInAt=(value:string|null)=>{if(!value)return null;const date=new Date(value);if(Number.isNaN(date.getTime()))return value;return new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}).format(date);};

function findUnknownMetric(){
 const labels=Array.from(document.querySelectorAll<HTMLElement>("span"));
 const label=labels.find(node=>node.textContent?.trim().toUpperCase()==="⚠ UNRESOLVED NATIONALITY");
 return label?.parentElement instanceof HTMLElement?label.parentElement:null;
}

function UnknownOriginDialog({detail,loading,error,onClose}:{detail:DetailResponse|null;loading:boolean;error:string|null;onClose:()=>void}){
 const missing=detail?.missingGuests??[];
 return createPortal(<div role="presentation" onMouseDown={event=>{if(event.currentTarget===event.target)onClose()}} style={{position:"fixed",inset:0,zIndex:10000,background:"rgba(20,20,17,.42)",display:"grid",placeItems:"center",padding:16}}>
  <section role="dialog" aria-modal="true" aria-labelledby="origin-gap-title" style={{width:"min(980px,100%)",maxHeight:"82vh",overflow:"auto",background:"var(--paper,#f6f3ed)",color:"var(--ink,#191915)",border:"1px solid var(--line,#c8c3b9)",borderRadius:18,padding:18,boxShadow:"0 18px 60px rgba(0,0,0,.18)"}}>
   <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:16,borderBottom:"1px solid var(--line,#c8c3b9)",paddingBottom:13}}>
    <div><div style={{font:"8px var(--mono)",letterSpacing:".11em",textTransform:"uppercase",opacity:.6}}>GUEST DATA · CLOUDBEDS · IN HOUSE</div><h2 id="origin-gap-title" style={{fontSize:25,letterSpacing:"-.035em",margin:"5px 0 3px"}}>Unresolved guest nationality</h2><p style={{fontSize:10,margin:0,opacity:.65}}>Current in-house guests only · explicit nationality/citizenship fields</p></div>
    <button type="button" onClick={onClose} aria-label="Close unknown guest origin" style={{border:"1px solid var(--line,#c8c3b9)",background:"transparent",borderRadius:999,width:38,height:38,cursor:"pointer",fontSize:18,color:"inherit"}}>×</button>
   </div>
   {loading?<div style={{padding:"28px 4px",font:"10px var(--mono)",textTransform:"uppercase"}}>Reading current Cloudbeds guest profiles…</div>:error?<div style={{padding:"22px 0",color:"var(--red,#b83a32)",fontSize:11}}>{error}</div>:detail?<>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:8,margin:"14px 0"}}>
     <div style={{border:"1px solid var(--line,#c8c3b9)",borderRadius:10,padding:11}}><span style={{font:"7px var(--mono)",textTransform:"uppercase",opacity:.55}}>Known nationality</span><b style={{display:"block",fontSize:22,marginTop:3}}>{detail.coverage.known}</b><small style={{font:"7px var(--mono)",opacity:.55}}>{detail.coverage.rosterGuests} guest profiles inspected</small></div>
     <div style={{border:"1px solid var(--line,#c8c3b9)",borderRadius:10,padding:11}}><span style={{font:"7px var(--mono)",textTransform:"uppercase",opacity:.55}}>Identified unknown</span><b style={{display:"block",fontSize:22,marginTop:3}}>{detail.coverage.unknown}</b><small style={{font:"7px var(--mono)",opacity:.55}}>listed below · target 0</small></div>
     <div style={{border:"1px solid var(--line,#c8c3b9)",borderRadius:10,padding:11}}><span style={{font:"7px var(--mono)",textTransform:"uppercase",opacity:.55}}>Roster reconciliation</span><b style={{display:"block",fontSize:11,marginTop:7}}>{detail.coverage.shortfall?`${detail.coverage.shortfall} SHORT`:"MATCHED"}</b><small style={{font:"7px var(--mono)",opacity:.55}}>{detail.coverage.rosterGuests}/{detail.coverage.expectedGuests} in-house rows</small></div>
     <div style={{border:"1px solid var(--line,#c8c3b9)",borderRadius:10,padding:11}}><span style={{font:"7px var(--mono)",textTransform:"uppercase",opacity:.55}}>Check-in attribution</span><b style={{display:"block",fontSize:11,marginTop:7}}>{detail.tracking.status==="ACTIVE"?"ACTIVE":detail.tracking.status.replaceAll("_"," ")}</b><small style={{font:"7px var(--mono)",opacity:.55}}>{detail.tracking.status==="ACTIVE"?"future check-ins attributed":"actor tracking unavailable"}</small></div>
    </div>
    {detail.coverage.shortfall>0&&<div style={{borderLeft:"3px solid var(--orange,#f15d36)",padding:"8px 10px",marginBottom:12,fontSize:9,background:"rgba(241,93,54,.06)"}}><b>Cloudbeds reports {detail.coverage.expectedGuests} guests in house but returned {detail.coverage.rosterGuests} guest-level rows.</b> House OS does not invent the missing identities.</div>}
    {!missing.length?<div style={{padding:"28px 0",fontSize:12}}><b>No identifiable in-house guest profiles have unknown origin.</b></div>:<div style={{border:"1px solid var(--line,#c8c3b9)",borderRadius:12,overflow:"hidden"}}>
     <div style={{display:"grid",gridTemplateColumns:"minmax(185px,1.3fr) minmax(120px,.8fr) minmax(160px,1fr) minmax(180px,1.1fr)",gap:10,padding:"9px 11px",background:"rgba(0,0,0,.035)",font:"7px var(--mono)",textTransform:"uppercase",letterSpacing:".05em",opacity:.65,minWidth:720}}><span>Guest / origin</span><span>Reservation</span><span>Stay</span><span>Checked in by</span></div>
     <div style={{minWidth:720}}>{missing.map((guest,index)=>{const audit=guest.checkInAudit,captured=audit.attribution!=="HISTORY_NOT_CAPTURED";return <div key={`${guest.reservationID}:${guest.guestID||guest.guestName}`} style={{display:"grid",gridTemplateColumns:"minmax(185px,1.3fr) minmax(120px,.8fr) minmax(160px,1fr) minmax(180px,1.1fr)",gap:10,padding:"11px",borderTop:index?"1px solid var(--line,#c8c3b9)":"0",alignItems:"center"}}>
      <div><b style={{fontSize:10}}>{guest.guestName}</b><span style={{display:"block",font:"7px var(--mono)",color:"var(--red,#b83a32)",marginTop:3}}>NATIONALITY UNRESOLVED</span></div>
      <div style={{font:"8px var(--mono)"}}>{guest.reservationID}</div>
      <div><b style={{fontSize:9}}>{shortDate(guest.checkIn)} → {shortDate(guest.checkOut)}</b><span style={{display:"block",font:"7px var(--mono)",opacity:.52,marginTop:3}}>CURRENTLY IN HOUSE</span></div>
      <div><b style={{fontSize:9}}>{captured?(audit.actorName||"Cloudbeds actor"):"History not captured"}</b><span style={{display:"block",font:"7px var(--mono)",opacity:.52,marginTop:3}}>{captured?(checkedInAt(audit.checkedInAt)||audit.attribution.replaceAll("_"," ")):"Checked in before House OS audit trail"}</span></div>
     </div>})}</div>
    </div>}
    <p style={{fontSize:8.5,lineHeight:1.5,opacity:.6,margin:"12px 0 0"}}>Nationality is read only from explicit Cloudbeds nationality/citizenship aliases. Residence/address country remains separate. Check-in user attribution uses the same Cloudbeds status-change audit as the DOB control; House OS does not guess historical actors.</p>
   </>:null}
  </section>
 </div>,document.body);
}

export function NationalityUnknownBridge(){
 const pathname=usePathname();
 const [target,setTarget]=useState<HTMLElement|null>(null);
 const [open,setOpen]=useState(false);
 const [detail,setDetail]=useState<DetailResponse|null>(null);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState<string|null>(null);

 useEffect(()=>{
  if(pathname!=="/operations/overview"){setTarget(null);setOpen(false);return;}
  let frame=0;
  const locate=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>setTarget(findUnknownMetric()));};
  locate();const observer=new MutationObserver(locate);observer.observe(document.body,{childList:true,subtree:true});
  return()=>{cancelAnimationFrame(frame);observer.disconnect();};
 },[pathname]);

 useEffect(()=>{
  if(!target)return;
  const click=()=>setOpen(true);
  const keydown=(event:KeyboardEvent)=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();setOpen(true)}};
  target.setAttribute("role","button");target.setAttribute("tabindex","0");target.setAttribute("title","Open current in-house guests with unresolved nationality");target.style.cursor="pointer";
  target.addEventListener("click",click);target.addEventListener("keydown",keydown);
  return()=>{target.removeEventListener("click",click);target.removeEventListener("keydown",keydown);target.removeAttribute("role");target.removeAttribute("tabindex");target.removeAttribute("title");target.style.cursor="";};
 },[target]);

 useEffect(()=>{
  if(!open)return;
  let active=true;setLoading(true);setError(null);
  fetch("/api/integrations/cloudbeds/nationality-missing",{cache:"no-store"}).then(async response=>{const body=await response.json() as DetailResponse|{ok:false;error?:string};if(!response.ok||!body.ok)throw new Error("error" in body&&body.error?body.error:"Nationality detail unavailable.");return body as DetailResponse;}).then(body=>{if(active)setDetail(body)}).catch(err=>{if(active)setError(err instanceof Error?err.message:"Nationality detail unavailable.")}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false};
 },[open]);

 useEffect(()=>{if(!open)return;const onKey=(event:KeyboardEvent)=>{if(event.key==="Escape")setOpen(false)};window.addEventListener("keydown",onKey);return()=>window.removeEventListener("keydown",onKey)},[open]);

 return open?<UnknownOriginDialog detail={detail} loading={loading} error={error} onClose={()=>setOpen(false)}/>:null;
}
