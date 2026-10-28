"use client";

import {useEffect,useState} from "react";
import {usePathname} from "next/navigation";

type TurnoverPlan={
 ok:true;
 date:string;
 asOf:string;
 scheduledUnits:number;
 plannedUnits:number;
 releasedUnits:number;
 pendingDepartureUnits:number;
 extendedUnits:number;
};

function findTurnoverCell(){
 const labels=Array.from(document.querySelectorAll<HTMLElement>("span"));
 const label=labels.find(node=>node.textContent?.trim().toLowerCase()==="turnover units");
 return label?.parentElement instanceof HTMLElement&&!label.parentElement.closest?.('[data-overview-context-authority="CANONICAL_SERVER"]')?label.parentElement:null;
}

export function TurnoverPlanningBridge(){
 const pathname=usePathname();
 const [target,setTarget]=useState<HTMLElement|null>(null);
 const [plan,setPlan]=useState<TurnoverPlan|null>(null);

 useEffect(()=>{
  if(pathname!=="/operations/overview"){setTarget(null);return;}
  let frame=0;
  const locate=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>setTarget(findTurnoverCell()));};
  locate();
  const observer=new MutationObserver(locate);
  observer.observe(document.body,{childList:true,subtree:true});
  return()=>{cancelAnimationFrame(frame);observer.disconnect();};
 },[pathname]);

 useEffect(()=>{
  if(pathname!=="/operations/overview")return;
  let active=true;
  const load=()=>fetch("/api/integrations/cloudbeds/turnover-plan",{cache:"no-store"})
   .then(async response=>{const body=await response.json() as TurnoverPlan|{ok:false};if(!response.ok||!body.ok)throw new Error("turnover-plan");return body as TurnoverPlan;})
   .then(body=>{if(active)setPlan(body);})
   .catch(()=>{if(active)setPlan(null);});
  void load();
  const timer=window.setInterval(()=>void load(),60000);
  return()=>{active=false;window.clearInterval(timer);};
 },[pathname]);

 useEffect(()=>{
  if(!target||!plan)return;
  const value=target.querySelector<HTMLElement>("b");
  const meta=target.querySelector<HTMLElement>("small");
  if(!value||!meta)return;
  const previousValue=value.textContent||"";
  const previousMeta=meta.textContent||"";
  value.textContent=String(plan.plannedUnits);
  meta.textContent=`${plan.releasedUnits} released to cleaning · ${plan.pendingDepartureUnits} still in house · ${plan.extendedUnits} extended`;
  value.title=`${plan.scheduledUnits} units were originally scheduled to depart today; ${plan.extendedUnits} have extended, leaving ${plan.plannedUnits} planned turnovers.`;
  return()=>{value.textContent=previousValue;meta.textContent=previousMeta;value.removeAttribute("title");};
 },[target,plan]);

 return null;
}
