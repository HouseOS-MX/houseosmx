"use client";

import {useEffect,useState} from "react";
import {createPortal} from "react-dom";
import {usePathname} from "next/navigation";
import {loadRetainedOverviewGuests,loadOverviewGuestIntelligence,OVERVIEW_DOB_REFRESH_MS} from "@/lib/overview-guest-intelligence-client";

type GuestDataCoverage={
 expectedGuests:number;
 dobKnown:number;
 dobUnknown:number|null;
 dobCoverageStatus:"AVAILABLE"|"UNAVAILABLE";
 populationComplete:boolean;
 birthdayAlertsComplete:boolean|null;
};
type BirthdayGuest={
 reservationID:string;
 guestID:string|null;
 guestName:string;
 checkIn:string|null;
 checkOut:string|null;
 birthdayDate:string|null;
 birthdayInDays:number|null;
};
type BirthdayCompanion={guestID:string|null;guestName:string;contactAvailable:boolean};
type BirthdayPlanning={
 reservationID:string;
 partySize:number|null;
 travelParty:"SOLO"|"PAIR"|"GROUP"|"UNKNOWN";
 companionCount:number|null;
 companions:BirthdayCompanion[];
 formalGroupBooking:boolean;
 source:"CLOUDBEDS_RESERVATION";
};
type GuestIntelligenceResponse={
 ok:true;
 guestDataCoverage?:GuestDataCoverage;
 birthdays?:BirthdayGuest[];
 upcomingBirthdays?:BirthdayGuest[];
 birthdayPlanning?:Record<string,BirthdayPlanning>;
};
type CheckInAudit={
 reservationID:string;
 checkedInAt:string|null;
 actorType:string|null;
 actorID:string|null;
 actorName:string|null;
 attribution:"CAPTURED_USER"|"CAPTURED_SYSTEM"|"HISTORY_NOT_CAPTURED";
};
type MissingDobGuest={
 reservationID:string;
 guestID:string|null;
 guestName:string;
 checkIn:string|null;
 checkOut:string|null;
 dobStatus:"MISSING";
 checkInAudit:CheckInAudit;
};
type DobDetailResponse={
 ok:true;
 date:string;
 asOf:string;
 coverage:GuestDataCoverage;
 missingGuests:MissingDobGuest[];
 identifiedMissingCount:number;
 unattributedMissingCount:number;
 tracking:{status:"ACTIVE"|"SETUP_FAILED"|"UNAVAILABLE";detail:string};
 governedRequirement:{id:string;standardId:string;standardVersion:number;status:string;auditResult:string;missing:number;unknown:number;freshness:string}|null;
};

const clampPct=(value:number)=>Math.max(0,Math.min(100,Math.round(value)));
const dateOnly=(value:string|null)=>value?.slice(0,10)||null;
const birthdayKey=(guest:BirthdayGuest)=>`${guest.reservationID}:${guest.guestID||guest.guestName}`;
const birthdayTiming=(guest:BirthdayGuest)=>dateOnly(guest.birthdayDate)===dateOnly(guest.checkIn)?"ARRIVAL DAY":dateOnly(guest.birthdayDate)===dateOnly(guest.checkOut)?"DEPARTURE DAY":"DURING STAY";
const shortDate=(value:string|null)=>value?value.slice(0,10):"—";
const checkedInAt=(value:string|null)=>{if(!value)return null;const date=new Date(value);if(Number.isNaN(date.getTime()))return value;return new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}).format(date);};

function CakeSvg(){return <svg aria-hidden="true" viewBox="0 0 84 68" width="72" height="58" fill="none" xmlns="http://www.w3.org/2000/svg">
 <path d="M42 5c4 4.1 4.4 7.4 0 10.4-4.4-3-4-6.3 0-10.4Z" fill="currentColor"/>
 <path d="M42 15.5v8" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
 <path d="M37 22.5h10v10H37z" fill="currentColor" fillOpacity=".08" stroke="currentColor" strokeWidth="1.8"/>
 <path d="M19 31h46c3.3 0 6 2.7 6 6v22H13V37c0-3.3 2.7-6 6-6Z" fill="currentColor" fillOpacity=".08" stroke="currentColor" strokeWidth="2"/>
 <path d="M14 39c4.6 0 4.6 5.7 9.2 5.7S27.8 39 32.4 39s4.6 5.7 9.2 5.7S46.2 39 50.8 39s4.6 5.7 9.2 5.7S64.6 39 69.2 39" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
 <path d="M13 58.8h58" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
</svg>}

function CakeCoverage({percent,available}:{percent:number;available:boolean}){
 const fill=available?clampPct(percent):0;
 return <div style={{position:"relative",width:72,height:58,color:"var(--ink, #191915)",flex:"0 0 auto"}} aria-hidden="true">
  <div style={{position:"absolute",inset:0,opacity:.16}}><CakeSvg/></div>
  <div style={{position:"absolute",left:0,top:0,bottom:0,width:`${fill}%`,overflow:"hidden"}}><div style={{width:72,height:58}}><CakeSvg/></div></div>
 </div>;
}

function findBirthdayCell(){
 const labels=Array.from(document.querySelectorAll<HTMLElement>("span"));
 const label=labels.find(node=>node.textContent?.trim().toLowerCase()==="birthday alert");
 return label?.parentElement instanceof HTMLElement?label.parentElement:null;
}

const hasActiveBirthday=(value:string)=>{
 const text=value.trim().toLowerCase();
 return text.includes("birthday")&&!text.startsWith("no birthday")&&!text.includes("unavailable")&&!text.includes("checking");
};

function planningCopy(data:GuestIntelligenceResponse|null){
 const birthdays=data?.upcomingBirthdays??data?.birthdays??[];
 const guest=birthdays.find(item=>item.birthdayInDays===0)??birthdays.find(item=>item.birthdayInDays===1)??birthdays[0];
 if(!guest)return null;
 const timing=birthdayTiming(guest);
 const planning=data?.birthdayPlanning?.[birthdayKey(guest)];
 const party=planning?.travelParty??"UNKNOWN";
 const companionCount=planning?.companionCount;
 const contacts=planning?.companions.filter(item=>item.contactAvailable).length??0;
 const partyText=party==="SOLO"?"SOLO · HOUSE-LED SURPRISE":party==="PAIR"?`PAIR · ${companionCount??1} COMPANION`:party==="GROUP"?`GROUP · ${companionCount??"?"} COMPANIONS`:"PARTY DETAILS UNAVAILABLE";
 const contactText=party==="SOLO"?"NO COMPANION ON RESERVATION":contacts?`${contacts} COMPANION CONTACT${contacts===1?"":"S"} AVAILABLE`:planning&&(planning.companionCount??0)>0?"COMPANION RECORDED · CONTACT NOT EXPOSED HERE":"VERIFY RESERVATION PARTY IN FRONT DESK";
 return{timing,partyText,contactText};
}

function DobDetailDialog({detail,loading,error,onClose}:{detail:DobDetailResponse|null;loading:boolean;error:string|null;onClose:()=>void}){
 const missing=detail?.missingGuests??[];
 const expected=detail?.coverage.expectedGuests??0,known=detail?.coverage.dobKnown??0;
 const percent=expected>0?clampPct(known/expected*100):0;
 return createPortal(<div role="presentation" onMouseDown={event=>{if(event.currentTarget===event.target)onClose()}} style={{position:"fixed",inset:0,zIndex:10000,background:"rgba(20,20,17,.42)",display:"grid",placeItems:"center",padding:16}}>
  <section role="dialog" aria-modal="true" aria-labelledby="dob-gap-title" style={{width:"min(920px,100%)",maxHeight:"82vh",overflow:"auto",background:"var(--paper,#f6f3ed)",color:"var(--ink,#191915)",border:"1px solid var(--line,#c8c3b9)",borderRadius:18,padding:18,boxShadow:"0 18px 60px rgba(0,0,0,.18)"}}>
   <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:16,borderBottom:"1px solid var(--line,#c8c3b9)",paddingBottom:13}}>
    <div><div style={{font:"8px var(--mono)",letterSpacing:".11em",textTransform:"uppercase",opacity:.6}}>GUEST DATA · CLOUDBEDS · IN HOUSE</div><h2 id="dob-gap-title" style={{fontSize:25,letterSpacing:"-.035em",margin:"5px 0 3px"}}>DOB data gaps</h2><p style={{fontSize:10,margin:0,opacity:.65}}>Current in-house guests only · click-through from the DOB cake</p></div>
    <button type="button" onClick={onClose} aria-label="Close DOB data gaps" style={{border:"1px solid var(--line,#c8c3b9)",background:"transparent",borderRadius:999,width:38,height:38,cursor:"pointer",fontSize:18,color:"inherit"}}>×</button>
   </div>
   {loading?<div style={{padding:"28px 4px",font:"10px var(--mono)",textTransform:"uppercase"}}>Reading current Cloudbeds guest profiles…</div>:error?<div style={{padding:"22px 0",color:"var(--red,#b83a32)",fontSize:11}}>{error}</div>:detail?<>
    {detail.governedRequirement&&<div style={{borderLeft:"3px solid var(--orange,#f15d36)",padding:"8px 10px",marginTop:12,fontSize:9,background:"rgba(241,93,54,.06)"}}><b>Governed by DOB capture at check-in v{detail.governedRequirement.standardVersion} · {detail.governedRequirement.auditResult}</b><br/>Front Desk · {detail.governedRequirement.status} · {detail.governedRequirement.missing} exact missing · {detail.governedRequirement.unknown} unknown · {detail.governedRequirement.freshness}</div>}
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:8,margin:"14px 0"}}>
     <div style={{border:"1px solid var(--line,#c8c3b9)",borderRadius:10,padding:11}}><span style={{font:"7px var(--mono)",textTransform:"uppercase",opacity:.55}}>Captured</span><b style={{display:"block",fontSize:22,marginTop:3}}>{known}/{expected}</b><small style={{font:"7px var(--mono)",opacity:.55}}>{percent}% DOB coverage</small></div>
     <div style={{border:"1px solid var(--line,#c8c3b9)",borderRadius:10,padding:11}}><span style={{font:"7px var(--mono)",textTransform:"uppercase",opacity:.55}}>Missing DOBs</span><b style={{display:"block",fontSize:22,marginTop:3}}>{detail.coverage.dobUnknown??"—"}</b><small style={{font:"7px var(--mono)",opacity:.55}}>{detail.identifiedMissingCount} guest profile{detail.identifiedMissingCount===1?"":"s"} identified</small></div>
     <div style={{border:"1px solid var(--line,#c8c3b9)",borderRadius:10,padding:11}}><span style={{font:"7px var(--mono)",textTransform:"uppercase",opacity:.55}}>Check-in attribution</span><b style={{display:"block",fontSize:11,marginTop:7}}>{detail.tracking.status==="ACTIVE"?"ACTIVE":detail.tracking.status.replaceAll("_"," ")}</b><small style={{font:"7px var(--mono)",opacity:.55}}>{detail.tracking.status==="ACTIVE"?"future status changes captured":"actor tracking unavailable"}</small></div>
    </div>
    {detail.unattributedMissingCount>0&&<div style={{borderLeft:"3px solid var(--orange,#f15d36)",padding:"8px 10px",marginBottom:12,fontSize:9,background:"rgba(241,93,54,.06)"}}><b>{detail.unattributedMissingCount} additional in-house DOB gap{detail.unattributedMissingCount===1?"":"s"} cannot yet be tied to an identifiable guest profile.</b> The coverage total remains the source of truth.</div>}
    {!missing.length?<div style={{padding:"28px 0",fontSize:12}}><b>No identifiable in-house guests are missing a DOB.</b></div>:<div style={{border:"1px solid var(--line,#c8c3b9)",borderRadius:12,overflow:"hidden"}}>
     <div style={{display:"grid",gridTemplateColumns:"minmax(170px,1.3fr) minmax(115px,.8fr) minmax(150px,1fr) minmax(170px,1.1fr)",gap:10,padding:"9px 11px",background:"rgba(0,0,0,.035)",font:"7px var(--mono)",textTransform:"uppercase",letterSpacing:".05em",opacity:.65,minWidth:680}}><span>Guest / DOB</span><span>Reservation</span><span>Stay</span><span>Checked in by</span></div>
     <div style={{minWidth:680}}>{missing.map((guest,index)=>{const audit=guest.checkInAudit,captured=audit.attribution!=="HISTORY_NOT_CAPTURED";return <div key={`${guest.reservationID}:${guest.guestID||guest.guestName}`} style={{display:"grid",gridTemplateColumns:"minmax(170px,1.3fr) minmax(115px,.8fr) minmax(150px,1fr) minmax(170px,1.1fr)",gap:10,padding:"11px",borderTop:index?"1px solid var(--line,#c8c3b9)":"0",alignItems:"center"}}>
      <div><b style={{fontSize:10}}>{guest.guestName}</b><span style={{display:"block",font:"7px var(--mono)",color:"var(--red,#b83a32)",marginTop:3}}>DOB MISSING</span></div>
      <div style={{font:"8px var(--mono)"}}>{guest.reservationID}</div>
      <div><b style={{fontSize:9}}>{shortDate(guest.checkIn)} → {shortDate(guest.checkOut)}</b><span style={{display:"block",font:"7px var(--mono)",opacity:.52,marginTop:3}}>CURRENTLY IN HOUSE</span></div>
      <div><b style={{fontSize:9}}>{captured?(audit.actorName||"Cloudbeds actor"):"History not captured"}</b><span style={{display:"block",font:"7px var(--mono)",opacity:.52,marginTop:3}}>{captured?(checkedInAt(audit.checkedInAt)||audit.attribution.replaceAll("_"," ")):"Checked in before House OS audit trail"}</span></div>
     </div>})}</div>
    </div>}
    <p style={{fontSize:8.5,lineHeight:1.5,opacity:.6,margin:"12px 0 0"}}>Check-in user attribution is recorded from Cloudbeds reservation status-change events. House OS does not guess the responsible user when historical actor data was not captured.</p>
   </>:null}
  </section>
 </div>,document.body);
}

export function BirthdayCoverageBridge(){
 const pathname=usePathname();
 const [target,setTarget]=useState<HTMLElement|null>(null);
 const [data,setData]=useState<GuestIntelligenceResponse|null>(null);
 const [failed,setFailed]=useState(false);
 const [detailOpen,setDetailOpen]=useState(false);
 const [detail,setDetail]=useState<DobDetailResponse|null>(null);
 const [detailLoading,setDetailLoading]=useState(false);
 const [detailError,setDetailError]=useState<string|null>(null);

 useEffect(()=>{
  if(pathname!=="/operations/overview"){setTarget(null);setDetailOpen(false);return;}
  let frame=0;
  const locate=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>setTarget(findBirthdayCell()));};
  locate();
  const observer=new MutationObserver(locate);
  observer.observe(document.body,{childList:true,subtree:true});
  return()=>{cancelAnimationFrame(frame);observer.disconnect();};
 },[pathname]);

 useEffect(()=>{
  if(pathname!=="/operations/overview")return;
  let active=true;
  let freshAccepted=false;
  void loadRetainedOverviewGuests<GuestIntelligenceResponse>().then(body=>{if(active&&!freshAccepted)setData(body)}).catch(()=>{});
  const load=()=>loadOverviewGuestIntelligence<GuestIntelligenceResponse>().then(body=>{if(active){freshAccepted=true;setData(body);setFailed(false);}}).catch(()=>{if(active)setFailed(true);});
  load();
  const timer=window.setInterval(load,OVERVIEW_DOB_REFRESH_MS);
  return()=>{active=false;window.clearInterval(timer);};
 },[pathname]);

 useEffect(()=>{
  if(!detailOpen)return;
  let active=true;setDetailLoading(true);setDetailError(null);
  fetch("/api/integrations/cloudbeds/dob-missing",{cache:"no-store"}).then(async response=>{const body=await response.json() as DobDetailResponse|{ok:false;error?:string};if(!response.ok||!body.ok)throw new Error("error" in body&&body.error?body.error:"DOB detail unavailable.");return body as DobDetailResponse;}).then(body=>{if(active)setDetail(body)}).catch(error=>{if(active)setDetailError(error instanceof Error?error.message:"DOB detail unavailable.")}).finally(()=>{if(active)setDetailLoading(false)});
  return()=>{active=false};
 },[detailOpen]);

 useEffect(()=>{if(!detailOpen)return;const onKey=(event:KeyboardEvent)=>{if(event.key==="Escape")setDetailOpen(false)};window.addEventListener("keydown",onKey);return()=>window.removeEventListener("keydown",onKey)},[detailOpen]);

 useEffect(()=>{
  if(!target)return;
  const birthdayValue=target.querySelector<HTMLElement>("b");
  const previous={position:target.style.position,paddingRight:target.style.paddingRight,minHeight:target.style.minHeight,overflow:target.style.overflow,birthdayColor:birthdayValue?.style.color||""};
  target.style.position="relative";
  target.style.paddingRight="128px";
  target.style.minHeight=planningCopy(data)?"132px":"112px";
  target.style.overflow="visible";
  const syncBirthdayTone=()=>{
   const value=target.querySelector<HTMLElement>("b");
   if(value)value.style.color=hasActiveBirthday(value.textContent||"")?"var(--red, #b83a32)":previous.birthdayColor;
  };
  syncBirthdayTone();
  const observer=new MutationObserver(syncBirthdayTone);
  observer.observe(target,{childList:true,subtree:true,characterData:true});
  return()=>{observer.disconnect();target.style.position=previous.position;target.style.paddingRight=previous.paddingRight;target.style.minHeight=previous.minHeight;target.style.overflow=previous.overflow;const value=target.querySelector<HTMLElement>("b");if(value)value.style.color=previous.birthdayColor;};
 },[target,data]);

 if(pathname!=="/operations/overview"||!target)return null;
 const coverage=data?.guestDataCoverage??null;
 const expected=coverage?.expectedGuests??0;
 const known=coverage?.dobKnown??0;
 const available=coverage?.dobCoverageStatus==="AVAILABLE";
 const percent=available&&expected>0?clampPct(known/expected*100):0;
 const primary=failed&&!coverage?"DOB OFFLINE":!coverage?"CHECKING":!available?"DOB UNAVAILABLE":expected===0?"NO GUESTS":`${known}/${expected} DOBs`;
 const secondary=failed?"Last confirmed · refresh unavailable":!coverage?"DOB coverage":!available?"Cloudbeds source":expected===0?"No target":coverage?.birthdayAlertsComplete===true?"100% · COMPLETE":`${percent}% of in-house guests · ${coverage?.dobUnknown??0} missing`;
 const title=available&&expected>0?`${known} of ${expected} in-house guest dates of birth are captured (${percent}%). Click to inspect current missing DOB records.`:"DOB completeness is shown only when the Cloudbeds guest profile source is readable.";
 const plan=planningCopy(data);

 return createPortal(<>
  <button type="button" data-houseos-dob-cake="true" title={title} aria-label="Open in-house guests missing date of birth" onClick={()=>setDetailOpen(true)} style={{position:"absolute",right:10,top:"50%",transform:"translateY(-50%)",width:108,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:0,textAlign:"center",pointerEvents:"auto",cursor:"pointer",color:"var(--ink, #191915)",zIndex:3,border:0,background:"transparent",padding:0,font:"inherit",borderRadius:8}}>
   <CakeCoverage percent={percent} available={available&&expected>0}/>
   <strong style={{fontSize:10,lineHeight:1.08,letterSpacing:".035em",fontWeight:650,whiteSpace:"normal"}}>{primary}</strong>
   <span style={{fontSize:8,lineHeight:1.08,letterSpacing:".03em",opacity:.58,whiteSpace:"normal"}}>{secondary}</span>
  </button>
  {plan&&<div data-houseos-birthday-plan-summary="true" style={{position:"absolute",left:11,bottom:10,right:128,pointerEvents:"none",fontFamily:"var(--mono)",textTransform:"uppercase",letterSpacing:".035em",zIndex:2}}>
   <strong style={{display:"block",fontSize:7.5,lineHeight:1.35,fontWeight:650,color:"var(--ink, #191915)"}}>{plan.timing} · {plan.partyText}</strong>
   <span style={{display:"block",fontSize:6.8,lineHeight:1.35,color:"var(--muted, #77746b)"}}>{plan.contactText}</span>
  </div>}
  {detailOpen&&<DobDetailDialog detail={detail} loading={detailLoading} error={detailError} onClose={()=>setDetailOpen(false)}/>} 
 </>,target);
}
