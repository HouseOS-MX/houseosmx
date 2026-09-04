"use client";

import {useEffect,useState} from "react";
import {usePathname,useRouter} from "next/navigation";

const lower=(value:string)=>value.trim().toLowerCase();

function findDateCell(){
 const labels=Array.from(document.querySelectorAll<HTMLElement>("span"));
 const label=labels.find(node=>lower(node.textContent||"")==="date");
 return label?.parentElement instanceof HTMLElement?label.parentElement:null;
}

/**
 * Overview entry point for the Daily Brief.
 *
 * The canonical briefing UI lives at /operations/briefing. Keep this bridge
 * intentionally thin so Overview can never drift into a second Daily Brief
 * implementation again.
 */
export function DailyHouseBriefBridge(){
 const pathname=usePathname();
 const router=useRouter();
 const [target,setTarget]=useState<HTMLElement|null>(null);

 useEffect(()=>{
  if(pathname!=="/operations/overview"){setTarget(null);return;}
  let frame=0;
  const locate=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>setTarget(findDateCell()));};
  locate();
  const observer=new MutationObserver(locate);
  observer.observe(document.body,{childList:true,subtree:true});
  return()=>{cancelAnimationFrame(frame);observer.disconnect();};
 },[pathname]);

 useEffect(()=>{
  if(!target)return;
  const small=target.querySelector<HTMLElement>("small");
  const previousSmall=small?.textContent||"";
  const previousCursor=target.style.cursor;
  const previousOutline=target.style.outline;
  const previousTab=target.getAttribute("tabindex");
  const previousRole=target.getAttribute("role");
  const previousAria=target.getAttribute("aria-label");
  const activate=()=>router.push("/operations/briefing");
  const key=(event:KeyboardEvent)=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();activate();}};

  target.style.cursor="pointer";
  target.style.outline="none";
  target.setAttribute("role","button");
  target.setAttribute("tabindex","0");
  target.setAttribute("aria-label","Open Daily House Brief");
  if(small&&!small.textContent?.includes("Open Daily Brief"))small.textContent=`${previousSmall} · Open Daily Brief →`;
  target.addEventListener("click",activate);
  target.addEventListener("keydown",key);

  return()=>{
   target.removeEventListener("click",activate);
   target.removeEventListener("keydown",key);
   target.style.cursor=previousCursor;
   target.style.outline=previousOutline;
   if(small)small.textContent=previousSmall;
   if(previousTab===null)target.removeAttribute("tabindex");else target.setAttribute("tabindex",previousTab);
   if(previousRole===null)target.removeAttribute("role");else target.setAttribute("role",previousRole);
   if(previousAria===null)target.removeAttribute("aria-label");else target.setAttribute("aria-label",previousAria);
  };
 },[target,router]);

 return null;
}
