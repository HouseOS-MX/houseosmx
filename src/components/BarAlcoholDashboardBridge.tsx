"use client";

import {useEffect,useState} from "react";
import {createPortal} from "react-dom";
import {usePathname} from "next/navigation";
import dynamic from 'next/dynamic';

const BarDashboardDays = dynamic(() => import('./BarDashboardDays').then(module => module.BarDashboardDays));

export function BarAlcoholDashboardBridge(){
 const pathname=usePathname();
 const [host,setHost]=useState<HTMLElement|null>(null);
 useEffect(()=>{
  if(pathname!=="/operations/bar"){setHost(current=>{current?.remove();return null});return;}
  let disposed=false,frame=0;
  const mount=()=>{
   if(disposed)return;
   const grid=document.querySelector<HTMLElement>(".bar-page .grid");
   const hero=grid?.querySelector<HTMLElement>("section.card.bar-hero");
   if(!grid||!hero){frame=window.requestAnimationFrame(mount);return;}
   const existing=grid.querySelector<HTMLElement>(":scope > .bar-alcohol-dashboard-host311");
   if(existing){setHost(existing);return;}
   const node=document.createElement("div");node.className="bar-alcohol-dashboard-host311";node.style.gridColumn="1 / -1";node.style.display='grid';node.style.gap='12px';hero.insertAdjacentElement("afterend",node);setHost(node);
  };
  mount();
  return()=>{disposed=true;if(frame)window.cancelAnimationFrame(frame);setHost(current=>{current?.remove();return null})};
 },[pathname]);
 if(!host||pathname!=="/operations/bar")return null;
 return createPortal(<BarDashboardDays/>,host);
}
