"use client";

import {useEffect,useState} from "react";
import {usePathname} from "next/navigation";
import {DailyBriefNarrative} from "@/components/DailyBriefNarrative";

const lower=(value:string)=>value.trim().toLowerCase();
function findDateCell(){const labels=Array.from(document.querySelectorAll<HTMLElement>("span"));const label=labels.find(node=>lower(node.textContent||"")==="date");return label?.parentElement instanceof HTMLElement?label.parentElement:null;}

/** The Overview Date opens the same Daily Brief component used by /operations/briefing. */
export function DailyHouseBriefBridge(){
 const pathname=usePathname();
 const [target,setTarget]=useState<HTMLElement|null>(null);
 const [open,setOpen]=useState(false);
 useEffect(()=>{if(pathname!=="/operations/overview"){setTarget(null);setOpen(false);return;}let frame=0;const locate=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>setTarget(findDateCell()));};locate();const observer=new MutationObserver(locate);observer.observe(document.body,{childList:true,subtree:true});return()=>{cancelAnimationFrame(frame);observer.disconnect();};},[pathname]);
 useEffect(()=>{if(!target)return;const small=target.querySelector<HTMLElement>("small"),previousSmall=small?.textContent||"",previousCursor=target.style.cursor,previousTab=target.getAttribute("tabindex"),previousRole=target.getAttribute("role"),previousAria=target.getAttribute("aria-label");const activate=()=>setOpen(true);const key=(event:KeyboardEvent)=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();activate();}};target.style.cursor="pointer";target.setAttribute("role","button");target.setAttribute("tabindex","0");target.setAttribute("aria-label","Open Daily House Brief");if(small&&!small.textContent?.includes("Open Daily Brief"))small.textContent=`${previousSmall} · Open Daily Brief →`;target.addEventListener("click",activate);target.addEventListener("keydown",key);return()=>{target.removeEventListener("click",activate);target.removeEventListener("keydown",key);target.style.cursor=previousCursor;if(small)small.textContent=previousSmall;if(previousTab===null)target.removeAttribute("tabindex");else target.setAttribute("tabindex",previousTab);if(previousRole===null)target.removeAttribute("role");else target.setAttribute("role",previousRole);if(previousAria===null)target.removeAttribute("aria-label");else target.setAttribute("aria-label",previousAria);};},[target]);
 useEffect(()=>{if(!open)return;const key=(event:KeyboardEvent)=>{if(event.key==="Escape")setOpen(false);};window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);},[open]);
 return open?<DailyBriefNarrative mode="modal" onClose={()=>setOpen(false)}/>:null;
}
