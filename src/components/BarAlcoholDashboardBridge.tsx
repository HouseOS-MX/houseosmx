"use client";

import {useEffect,useState} from "react";
import {createPortal} from "react-dom";
import {usePathname} from "next/navigation";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {BarAlcoholProfitPanel} from "@/components/BarAlcoholProfitPanel";

export function BarAlcoholDashboardBridge(){
 const pathname=usePathname();
 const {state}=useHouseRuntime();
 const [host,setHost]=useState<HTMLElement|null>(null);
 useEffect(()=>{
  if(pathname!=="/operations/bar"){setHost(current=>{current?.remove();return null});return;}
  let disposed=false,frame=0;
  const sync=()=>{
   if(disposed)return;
   const grid=document.querySelector<HTMLElement>(".bar-page .grid");
   const hero=grid?.querySelector<HTMLElement>("section.card.bar-hero");
   if(!grid||!hero){frame=window.requestAnimationFrame(sync);return;}
   setHost(current=>{
    if(current?.isConnected&&current.previousElementSibling===hero)return current;
    current?.remove();const node=document.createElement("div");node.className="bar-alcohol-dashboard-host311";node.style.gridColumn="1 / -1";hero.insertAdjacentElement("afterend",node);return node;
   });
  };
  const observer=new MutationObserver(sync);observer.observe(document.body,{childList:true,subtree:true});sync();
  return()=>{disposed=true;observer.disconnect();if(frame)window.cancelAnimationFrame(frame);setHost(current=>{current?.remove();return null})};
 },[pathname]);
 if(!host||pathname!=="/operations/bar")return null;
 return createPortal(<section className="card"><BarAlcoholProfitPanel date={state.operatingDate} heading="Today · bar sales + beer / alcohol profit"/></section>,host);
}
