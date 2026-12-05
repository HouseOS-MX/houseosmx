"use client";

import {useEffect,useMemo,useState} from "react";
import {createPortal} from "react-dom";
import {usePathname} from "next/navigation";
import {useHouseRuntime} from "@/components/HouseRuntime";
import type {CloudbedsWorkQueue} from "@/domain/cloudbeds-work";
import {cloudbedsVerificationInvalidationReason} from "@/domain/cloudbeds-readiness";
import {turnoverProgressStats} from "@/domain/turnover-progress";
import {useCloudbedsWorkState} from "@/lib/use-cloudbeds-work-state";
import {TurnoverProgressCard} from './TurnoverProgressCard';
import {requestOverviewSource} from "@/lib/use-overview-source";

type HostMode="overview"|"housekeeping";

export function TurnoverProgressBridge(){
 const pathname=usePathname();
 // Overview owns its canonical card. Other screens must not mount the legacy
 // work-state reader/subscription merely because the application shell opened.
 return pathname==='/operations/housekeeping'?<ActiveTurnoverProgressBridge/>:null;
}

function ActiveTurnoverProgressBridge(){
  const pathname=usePathname();
  const {state}=useHouseRuntime();
  const [queue,setQueue]=useState<CloudbedsWorkQueue|null>(null);
  const [failed,setFailed]=useState(false);
  const [host,setHost]=useState<HTMLElement|null>(null);
  const [mode,setMode]=useState<HostMode|null>(null);
  const sharedDate=queue?.date||state.operatingDate;
  const {work,sync,reconcileVerifiedSourceTruth}=useCloudbedsWorkState(sharedDate);
  const blockedUnitIDs=useMemo(()=>new Set(queue?.physicalBlocks?.status==='CURRENT'?queue.physicalBlocks.unitIds:queue?.turnover.flatMap(item=>item.roomID?[item.roomID]:[])),[queue]);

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
        if(grid?.getAttribute("data-overview-authority")==="CANONICAL_SERVER"){setHost(null);setMode(null);return;}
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
    if(queue?.physicalBlocks?.status!=='CURRENT')return;
    const age=Date.now()-Date.parse(queue.asOf);
    if(!(age>=0&&age<=5*60_000))return;
    void reconcileVerifiedSourceTruth(queue.turnover,blockedUnitIDs,queue.asOf);
  },[queue,work,reconcileVerifiedSourceTruth,blockedUnitIDs]);

  const stats=useMemo(()=>turnoverProgressStats(queue,work,blockedUnitIDs),[queue,work,blockedUnitIDs]);

  if(!host||!mode)return null;
  const loading=!queue;
  return createPortal(<TurnoverProgressCard stats={stats} mode={mode} date={queue?.date} sourceState={sync.status} failed={failed} invalidatedVerified={invalidatedVerified.length} loading={loading}/>,host);
}
