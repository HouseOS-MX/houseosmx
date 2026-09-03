"use client";

import {useEffect,useState} from "react";
import {createPortal} from "react-dom";
import {usePathname} from "next/navigation";

type GuestDataCoverage={
 expectedGuests:number;
 dobKnown:number;
 dobUnknown:number|null;
 dobCoverageStatus:"AVAILABLE"|"UNAVAILABLE";
};
type GuestIntelligenceResponse={ok:true;guestDataCoverage?:GuestDataCoverage};

const clampPct=(value:number)=>Math.max(0,Math.min(100,Math.round(value)));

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

export function BirthdayCoverageBridge(){
 const pathname=usePathname();
 const [target,setTarget]=useState<HTMLElement|null>(null);
 const [coverage,setCoverage]=useState<GuestDataCoverage|null>(null);
 const [failed,setFailed]=useState(false);

 useEffect(()=>{
  if(pathname!=="/operations/overview"){setTarget(null);return;}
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
  const load=()=>fetch("/api/integrations/cloudbeds/guest-intelligence",{cache:"no-store"}).then(async response=>{
   const body=await response.json() as GuestIntelligenceResponse|{ok:false};
   if(!response.ok||!body.ok)throw new Error("guest-intelligence");
   return body as GuestIntelligenceResponse;
  }).then(body=>{if(active){setCoverage(body.guestDataCoverage??null);setFailed(false);}}).catch(()=>{if(active){setCoverage(null);setFailed(true);}});
  load();
  const timer=window.setInterval(load,60000);
  return()=>{active=false;window.clearInterval(timer);};
 },[pathname]);

 useEffect(()=>{
  if(!target)return;
  const birthdayValue=target.querySelector<HTMLElement>("b");
  const previous={position:target.style.position,paddingRight:target.style.paddingRight,minHeight:target.style.minHeight,birthdayColor:birthdayValue?.style.color||""};
  target.style.position="relative";
  target.style.paddingRight="128px";
  target.style.minHeight="112px";
  const syncBirthdayTone=()=>{
   const value=target.querySelector<HTMLElement>("b");
   if(value)value.style.color=hasActiveBirthday(value.textContent||"")?"var(--red, #b83a32)":previous.birthdayColor;
  };
  syncBirthdayTone();
  const observer=new MutationObserver(syncBirthdayTone);
  observer.observe(target,{childList:true,subtree:true,characterData:true});
  return()=>{observer.disconnect();target.style.position=previous.position;target.style.paddingRight=previous.paddingRight;target.style.minHeight=previous.minHeight;const value=target.querySelector<HTMLElement>("b");if(value)value.style.color=previous.birthdayColor;};
 },[target]);

 if(pathname!=="/operations/overview"||!target)return null;
 const expected=coverage?.expectedGuests??0;
 const known=coverage?.dobKnown??0;
 const available=coverage?.dobCoverageStatus==="AVAILABLE";
 const percent=available&&expected>0?clampPct(known/expected*100):0;
 const primary=failed?"DOB OFFLINE":!coverage?"CHECKING":!available?"DOB UNAVAILABLE":expected===0?"NO GUESTS":`${known}/${expected} DOBs`;
 const secondary=failed?"Guest data":!coverage?"DOB coverage":!available?"Cloudbeds source":expected===0?"No target":percent===100?"100% · COMPLETE":`${percent}% captured`;
 const title=available&&expected>0?`${known} of ${expected} in-house guest dates of birth are captured (${percent}%). Solid cake is known; ghosted cake is missing.`:"DOB completeness is shown only when the Cloudbeds guest profile source is readable.";

 return createPortal(<div data-houseos-dob-cake="true" title={title} style={{position:"absolute",right:12,top:"calc(50% + 3px)",transform:"translateY(-50%)",width:104,maxHeight:104,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:0,textAlign:"center",pointerEvents:"none",color:"var(--ink, #191915)",overflow:"hidden"}}>
  <CakeCoverage percent={percent} available={available&&expected>0}/>
  <strong style={{fontSize:10,lineHeight:1.08,letterSpacing:".035em",fontWeight:650,whiteSpace:"normal"}}>{primary}</strong>
  <span style={{fontSize:8,lineHeight:1.08,letterSpacing:".03em",opacity:.58,whiteSpace:"normal"}}>{secondary}</span>
 </div>,target);
}
