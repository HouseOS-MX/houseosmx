"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {usePathname} from "next/navigation";
import {COUNTRY_CONTEXT_CONFIRMED,COUNTRY_CONTEXT_GAPS_OPEN,type CountryContextGaps,type CountryContextSnapshot} from "@/domain/country-context-gaps";

export function CountryContextGapsDialog({context,detail,loading,error,onClose}:{context:CountryContextSnapshot;detail:CountryContextGaps|null;loading:boolean;error:string|null;onClose:()=>void}){
 const dialog=useRef<HTMLElement>(null);
 useEffect(()=>{
  const root=dialog.current;root?.querySelector<HTMLButtonElement>("button")?.focus();
  const key=(event:KeyboardEvent)=>{
   if(event.key==="Escape"){event.preventDefault();onClose()}
   if(event.key==="Tab"&&root){const buttons=Array.from(root.querySelectorAll<HTMLElement>('button,[href],[tabindex="0"]'));const first=buttons[0],last=buttons.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus()}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus()}}
  };
  window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);
 },[onClose]);
 const unavailable=Boolean(error||detail?.detailStatus==="UNAVAILABLE"),current=detail?.context??context;
 const metrics=[["Guests in house",current.totalGuests],["Country context resolved",current.representedGuests],["Unresolved",current.unknownGuests],["Identifiable unresolved",detail?.identifiableUnresolved??"N/A"],["Check-in attribution",detail?.tracking.status??"UNAVAILABLE"],["Population",detail?.population?.status??"UNAVAILABLE"],["Country context",detail?.countryContextCompleteness??"UNAVAILABLE"],["Source state",error?"UNAVAILABLE":detail?.report.metadata.sourceStatus??"PARTIAL"]];
 return <div role="presentation" onMouseDown={event=>{if(event.currentTarget===event.target)onClose()}} style={{position:"fixed",inset:0,zIndex:10000,background:"rgba(20,20,17,.42)",display:"grid",placeItems:"center",padding:16}}>
  <section ref={dialog} role="dialog" aria-modal="true" aria-labelledby="country-gap-title" style={{width:"min(980px,100%)",maxHeight:"82vh",overflow:"auto",background:"var(--paper,#f6f3ed)",color:"var(--ink,#191915)",border:"1px solid var(--line,#c8c3b9)",borderRadius:18,padding:18,boxShadow:"0 18px 60px rgba(0,0,0,.18)"}}>
   <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:16,borderBottom:"1px solid var(--line,#c8c3b9)",paddingBottom:13}}>
    <div><div style={{font:"8px var(--mono)",letterSpacing:".11em",opacity:.6}}>GUEST DATA · CLOUDBEDS · IN HOUSE</div><h2 id="country-gap-title" style={{fontSize:25,margin:"5px 0 3px"}}>COUNTRY CONTEXT GAPS</h2><p style={{fontSize:10,margin:0,opacity:.65}}>Current in-house guests only · nationality first · residence country fallback</p></div>
    <button type="button" onClick={onClose} aria-label="Close country context gaps" style={{border:"1px solid var(--line,#c8c3b9)",background:"transparent",borderRadius:999,width:38,height:38,cursor:"pointer",fontSize:18,color:"inherit"}}>×</button>
   </div>
   <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:8,margin:"14px 0"}}>{metrics.map(([label,value])=><div key={label} data-country-gap-metric={label} style={{border:"1px solid var(--line,#c8c3b9)",borderRadius:10,padding:11}}><span style={{font:"7px var(--mono)",textTransform:"uppercase",opacity:.6}}>{label}</span><b style={{display:"block",fontSize:typeof value==="number"?22:11,marginTop:5}}>{value}</b></div>)}</div>
   {loading&&<p role="status">Reading canonical current-in-house country context…</p>}
   {unavailable&&<p role="alert"><b>COUNTRY CONTEXT DETAIL UNAVAILABLE</b><br/>Identifiable guest detail could not be refreshed. The last confirmed aggregate unresolved count is retained. Identifiable detail must reconcile with that population before it can be shown.</p>}
   {detail&&detail.context.unknownGuests!==context.unknownGuests&&<p role="status">Country context refreshed. The originating card and this modal now use the same confirmed source.</p>}
   {detail?.population&&<p style={{fontSize:10}}>Population: {detail.population.status} · {detail.population.identifiableGuests??"N/A"}/{detail.population.expectedGuests} guest identities. Country context: {detail.countryContextCompleteness} · {current.unknownGuests} unresolved.</p>}
   {detail?.population?.limitation&&<p role="alert">{detail.population.limitation}</p>}
   {(detail?.shortfall??0)>0&&<p style={{borderLeft:"3px solid var(--orange,#f15d36)",padding:"8px 10px",fontSize:11}}>{detail!.shortfall} additional in-house country-context gaps cannot yet be tied to an identifiable guest profile. The coverage total remains the source of truth.</p>}
   {detail?.detailStatus==="AVAILABLE"&&!detail.guests.length&&<p>No identifiable unresolved guest profiles in this canonical source. Unresolved positions without identities remain in the total above.</p>}
   {!!detail?.guests.length&&<div style={{overflowX:"auto"}}><table className="table" style={{minWidth:720}}><thead><tr><th>Guest / country context</th><th>Reservation</th><th>Stay</th><th>Checked in by</th></tr></thead><tbody>{detail.guests.map((guest,index)=><tr key={`${guest.reservationID}:${index}`}><td><b>{guest.guestName}</b><div>COUNTRY CONTEXT MISSING</div><small>Nationality: {guest.nationality.toLowerCase()}<br/>Residence country: {guest.residenceCountry.toLowerCase()}</small></td><td>{guest.reservationID}</td><td>{guest.checkIn??"—"} → {guest.checkOut??"—"}<div>CURRENTLY IN HOUSE</div></td><td>{guest.checkInActor}</td></tr>)}</tbody></table></div>}
   <p style={{fontSize:9,lineHeight:1.5,opacity:.65}}>Explicit nationality is used when known. Residence country is the fallback. Each current in-house guest is counted once. Check-in attribution uses the existing Cloudbeds audit. Close gaps during normal hospitality and check-in interactions.</p>
   {detail&&<p style={{fontSize:9,opacity:.6}}>Source: {detail.report.metadata.sourceTimestamp} · confirmed {detail.report.metadata.sourceConfirmedAt}</p>}
  </section>
 </div>;
}

// Kept under the existing root-layout bridge name: Overview and Reports share this one portal.
export function NationalityUnknownBridge(){
 const pathname=usePathname(),previousFocus=useRef<HTMLElement|null>(null);
 const [context,setContext]=useState<CountryContextSnapshot|null>(null),[detail,setDetail]=useState<CountryContextGaps|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState<string|null>(null);
 useEffect(()=>{setContext(null)},[pathname]);
 useEffect(()=>{
  const open=(event:Event)=>{previousFocus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;setDetail(null);setError(null);setContext((event as CustomEvent<CountryContextSnapshot>).detail)};
  window.addEventListener(COUNTRY_CONTEXT_GAPS_OPEN,open);return()=>window.removeEventListener(COUNTRY_CONTEXT_GAPS_OPEN,open);
 },[]);
 useEffect(()=>{
  if(!context)return;const controller=new AbortController();let active=true;setLoading(true);
  fetch("/api/integrations/cloudbeds/nationality-missing",{cache:"no-store",signal:controller.signal}).then(async response=>{const body=await response.json() as CountryContextGaps;if(!response.ok||!body.ok)throw new Error("COUNTRY CONTEXT DETAIL UNAVAILABLE");return body}).then(body=>{if(active){setDetail(body);window.dispatchEvent(new CustomEvent(COUNTRY_CONTEXT_CONFIRMED,{detail:{report:body.report,context:body.context}}))}}).catch(()=>{if(active)setError("COUNTRY CONTEXT DETAIL UNAVAILABLE")}).finally(()=>{if(active)setLoading(false)});
  return()=>{active=false;controller.abort()};
 },[context]);
 const close=useCallback(()=>{setContext(null);previousFocus.current?.focus()},[]);
 return context?createPortal(<CountryContextGapsDialog context={context} detail={detail} loading={loading} error={error} onClose={close}/>,document.body):null;
}
