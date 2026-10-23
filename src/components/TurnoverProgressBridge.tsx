"use client";

import {useEffect,useMemo,useState} from "react";
import {createPortal} from "react-dom";
import {usePathname} from "next/navigation";
import {useHouseRuntime} from "@/components/HouseRuntime";
import type {CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {cloudbedsVerificationInvalidationReason} from "@/domain/cloudbeds-readiness";
import {openBedBlockUnitIds} from "@/domain/front-desk-controls";
import {turnoverProgressStats} from "@/domain/turnover-progress";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";
import {requestOverviewSource} from "@/lib/use-overview-source";

type HostMode="overview"|"housekeeping";

export function TurnoverProgressBridge(){
  const pathname=usePathname();
  const {state}=useHouseRuntime();
  const [queue,setQueue]=useState<CloudbedsWorkQueue|null>(null);
  const [failed,setFailed]=useState(false);
  const [host,setHost]=useState<HTMLElement|null>(null);
  const [mode,setMode]=useState<HostMode|null>(null);
  const sharedDate=queue?.date||state.operatingDate;
  const {work,sync,reconcileVerifiedSourceTruth}=useCloudbedsWorkState(sharedDate);
  const blockedUnitIDs=useMemo(()=>openBedBlockUnitIds(state.guestCases),[state.guestCases]);

  useEffect(()=>{
    if(pathname!=="/operations/overview"&&pathname!=="/operations/housekeeping"){setQueue(null);return;}
    let active=true;
    const load=()=>requestOverviewSource("overview-work-queue",()=>fetch("/api/integrations/cloudbeds/operations",{cache:"no-store",signal:AbortSignal.timeout(45000)})
      .then(async response=>{const body=await response.json();if(!response.ok||!body.ok||body.sourceFreshness!=="LIVE"||body.housekeepingAvailable!==true)throw new Error("Turnover queue unavailable");return body as CloudbedsWorkQueue})
    )
      .then(body=>{if(active){setQueue(body);setFailed(false)}})
      .catch(()=>{if(active){setQueue(null);setFailed(true)}});
    load();
    const timer=window.setInterval(load,60000);
    return()=>{active=false;window.clearInterval(timer)};
  },[pathname]);

  useEffect(()=>{
    if(pathname!=="/operations/overview"&&pathname!=="/operations/housekeeping"){setHost(null);setMode(null);return;}
    let disposed=false;
    let frame=0;
    const mount=()=>{
      if(disposed)return;
      document.querySelectorAll(".turnover-progress-host311").forEach(node=>node.remove());
      if(pathname==="/operations/overview"){
        const page=document.querySelector(".overview311");
        const grid=page?.querySelector(".grid");
        const mapCard=[...(grid?.querySelectorAll<HTMLElement>(".card")||[])].find(card=>card.querySelector(".cardhead h3")?.textContent?.trim().toLowerCase()==="house map");
        if(!grid||!mapCard){frame=window.requestAnimationFrame(mount);return;}
        const node=document.createElement("div");node.className="turnover-progress-host311 turnover-progress-overview-host311";grid.insertBefore(node,mapCard);setMode("overview");setHost(node);return;
      }
      const page=document.querySelector(".housekeeping311");
      const coverage=page?.querySelector<HTMLElement>(".hk-coverage-host311");
      const workbench=page?.querySelector<HTMLElement>(".hk-workbench311");
      if(!page||!coverage||!workbench){frame=window.requestAnimationFrame(mount);return;}
      const node=document.createElement("div");node.className="turnover-progress-host311 turnover-progress-housekeeping-host311";coverage.insertAdjacentElement("afterend",node);setMode("housekeeping");setHost(node);return;
    };
    mount();
    return()=>{disposed=true;if(frame)window.cancelAnimationFrame(frame);setHost(current=>{current?.remove();return null});setMode(null)};
  },[pathname]);

  const invalidatedVerified=useMemo(()=>{
    if(!queue)return[];
    return queue.turnover.filter(item=>{
      const stored=work[item.id]?.status??"OPEN";
      const blocked=Boolean(item.roomID&&blockedUnitIDs.has(item.roomID));
      return stored==="VERIFIED"&&Boolean(cloudbedsVerificationInvalidationReason(item,blocked));
    });
  },[queue,work,blockedUnitIDs]);

  useEffect(()=>{
    if(!queue)return;
    void reconcileVerifiedSourceTruth(queue.turnover,blockedUnitIDs);
  },[queue,work,reconcileVerifiedSourceTruth,blockedUnitIDs]);

  const stats=useMemo(()=>turnoverProgressStats(queue,work,blockedUnitIDs),[queue,work,blockedUnitIDs]);

  if(!host||!mode)return null;
  const loading=!queue;
  return createPortal(
    <section className={`card turnover-progress311 ${mode==="housekeeping"?"turnover-progress-expanded311":"turnover-progress-compact311"}`}>
      <div className="turnover-progress-head311">
        <div><span>Today · turnover progress</span><b>{loading?(failed?"Turnover source unavailable":"Refreshing turnover queue"):stats.total?`${stats.ready} / ${stats.total} READY · ${stats.percent===null?"UNKNOWN":stats.percent+"%"}`:"No confirmed turnovers today"}</b></div>
        <small>{queue?`${queue.date} · ${failed?"Last confirmed · refresh unavailable":sync.status} · Cloudbeds + House OS`:`Cloudbeds + House OS housekeeping queue`}</small>
      </div>
      <div className="turnover-progress-track311" role="progressbar" aria-label="Verified turnover progress" aria-valuemin={0} aria-valuemax={stats.total||0} aria-valuenow={stats.unknown?undefined:stats.ready} aria-valuetext={stats.unknown?`${stats.unknown} turnover readiness unknown`:stats.total?`${stats.ready} of ${stats.total} turnovers verified ready`:"No turnovers loaded"}>
        <div className="turnover-progress-fill311" style={{width:`${stats.percent??0}%`}}/>
      </div>
      <div className="turnover-progress-stages311">
        <div><span>Waiting</span><b>{loading?"—":stats.waiting}</b></div>
        <div><span>Cleaning</span><b>{loading?"—":stats.cleaning}</b></div>
        <div><span>Inspection</span><b>{loading?"—":stats.inspection}</b></div>
        <div className="ready"><span>Ready</span><b>{loading?"—":stats.ready}</b></div>
        {mode==="housekeeping"&&<><div className={`priority ${stats.sameDay?"attention":""}`}><span>Same-day arrivals</span><b>{loading?"—":stats.sameDay}</b></div><div className={`risk ${stats.atRisk?"attention":""}`}><span>At risk</span><b>{loading?"—":stats.atRisk}</b></div></>}
      </div>
      {mode==="overview"&&<div className="turnover-progress-foot311"><span>{loading?(failed?"No confirmed turnover state available":"Waiting for confirmed turnover state"):stats.unknown?`${stats.unknown} turnover readiness unknown pending governed linkage`:invalidatedVerified.length?`${invalidatedVerified.length} previous READY state${invalidatedVerified.length===1?"":"s"} invalidated by a current physical block`:stats.atRisk?`${stats.atRisk} at risk · ${stats.sameDay} same-day arrival${stats.sameDay===1?"":"s"}`:`${stats.sameDay} same-day arrival${stats.sameDay===1?"":"s"} · no turnover currently at risk`}</span><a href="/operations/housekeeping">Open Housekeeping →</a></div>}
    </section>,host
  );
}
