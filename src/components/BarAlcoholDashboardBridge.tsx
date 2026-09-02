"use client";

import {useEffect,useState} from "react";
import {createPortal} from "react-dom";
import {usePathname} from "next/navigation";
import {BarAlcoholProfitPanel} from "@/components/BarAlcoholProfitPanel";

const mexicoDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());

export function BarAlcoholDashboardBridge(){
 const pathname=usePathname(),[host,setHost]=useState<HTMLElement|null>(null),[date,setDate]=useState(mexicoDate());
 useEffect(()=>{if(pathname!=="/operations/bar"){setHost(current=>{current?.remove();return null});return;}let disposed=false,frame=0;const sync=()=>{if(disposed)return;setDate(mexicoDate());const grid=document.querySelector<HTMLElement>(".bar-page .grid");const first=grid?.querySelector<HTMLElement>(":scope > section.card");if(!grid||!first){frame=window.requestAnimationFrame(sync);return;}setHost(current=>{if(current?.isConnected&&current.previousElementSibling===first)return current;current?.remove();const node=document.createElement("div");node.className="bar-alcohol-dashboard-host311";node.style.gridColumn="1 / -1";first.insertAdjacentElement("afterend",node);return node;});};const observer=new MutationObserver(sync);observer.observe(document.body,{childList:true,subtree:true});sync();return()=>{disposed=true;observer.disconnect();if(frame)window.cancelAnimationFrame(frame);setHost(current=>{current?.remove();return null})}},[pathname]);
 if(!host||pathname!=="/operations/bar")return null;
 return createPortal(<section className="card"><BarAlcoholProfitPanel date={date} heading="Today · beer + alcohol profitability"/></section>,host);
}
