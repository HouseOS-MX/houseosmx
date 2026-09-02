"use client";

import {useEffect,useState} from "react";
import {createPortal} from "react-dom";
import {usePathname} from "next/navigation";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {BarHourlyMixChart} from "@/components/BarHourlyMixChart";
import type {BarHourlyDrinkMix} from "@/domain/bar-drink-mix";

type Feed={ok:true;date:string;asOf:string;freshness:"LIVE"|"STALE";warning?:string;hourlyMix:BarHourlyDrinkMix[]};

export function BarHourlyMixDashboardBridge(){
 const pathname=usePathname();
 const {state}=useHouseRuntime();
 const [host,setHost]=useState<HTMLElement|null>(null);
 const [feed,setFeed]=useState<Feed|null>(null);
 const [error,setError]=useState("");

 useEffect(()=>{
  if(pathname!=="/operations/bar"){setHost(current=>{current?.remove();return null});return;}
  let disposed=false,frame=0;
  const sync=()=>{
   if(disposed)return;
   const grid=document.querySelector<HTMLElement>(".bar-page .grid");
   const salesCards=[...(grid?.querySelectorAll<HTMLElement>("section.card.bar-sales")||[])];
   const salesCard=salesCards[0];
   if(!grid||!salesCard){frame=window.requestAnimationFrame(sync);return;}
   setHost(current=>{
    if(current?.isConnected&&current.nextElementSibling===salesCard)return current;
    current?.remove();
    const node=document.createElement("div");node.className="bar-hourly-mix-dashboard-host311";node.style.gridColumn="1 / -1";
    salesCard.insertAdjacentElement("beforebegin",node);return node;
   });
  };
  const observer=new MutationObserver(sync);observer.observe(document.body,{childList:true,subtree:true});sync();
  return()=>{disposed=true;observer.disconnect();if(frame)window.cancelAnimationFrame(frame);setHost(current=>{current?.remove();return null})};
 },[pathname]);

 useEffect(()=>{
  if(pathname!=="/operations/bar")return;
  let active=true;
  const load=()=>fetch(`/api/integrations/parrot/hourly-mix?date=${encodeURIComponent(state.operatingDate)}`,{cache:"no-store"}).then(async response=>{const body=await response.json() as Feed|{ok?:false;error?:string};if(!response.ok||!body.ok)throw new Error("error" in body&&body.error?body.error:"Hourly drink mix unavailable.");return body as Feed}).then(body=>{if(active){setFeed(body);setError("")}}).catch(reason=>{if(active)setError(reason instanceof Error?reason.message:"Hourly drink mix unavailable.")});
  load();const timer=window.setInterval(load,60000);return()=>{active=false;window.clearInterval(timer)};
 },[pathname,state.operatingDate]);

 if(pathname!=="/operations/bar"||!host)return null;
 return createPortal(<section className="card bar-sales"><div className="cardhead"><h3>Drinks / hour</h3><span>{feed?`PARROT ${feed.freshness}`:error?"MIX UNAVAILABLE":"LOADING SOLD ITEMS"}</span></div><BarHourlyMixChart rows={feed?.hourlyMix||[]}/>{feed?.warning&&<p className="policy">{feed.warning}</p>}{error&&!feed&&<p className="policy">{error}</p>}</section>,host);
}
