"use client";

import {useDeferInitialDashboardRead} from '@/lib/front-desk-startup';
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {useEffect,useState} from "react";
import type {RequirementReadiness} from '@/domain/requirement-readiness';
import {RequirementReadinessNotice} from './RequirementReadinessNotice';

/**
 * Displays existing scheduled controls. Opening a screen never requests
 * reconciliation, provider refresh, or capacity mutations.
 */
export function FrontDeskAutomationBridge(){
  const {profile}=useAccessSession();
  const waiting=useDeferInitialDashboardRead();
  const allowed=Boolean(profile&&hasPermission(profile,'FRONT_DESK_VIEW')&&hasPropertyAccess(profile,'8335835769864192'));
  const [error,setError]=useState("");
  const [notice,setNotice]=useState<RequirementReadiness|null>(null);
  const [confirmation,setConfirmation]=useState<{at:string;state:string}|null>(null);
  useEffect(()=>{
    if(!allowed||waiting)return;
    let active=true;
    let running=false,nextRun=0;
    const run=async()=>{
      if(!active||running||Date.now()<nextRun)return;
      running=true;nextRun=Date.now()+60000;
      try{
        const response=await fetch("/api/front-desk/automation",{cache:"no-store"});
        const body=await response.json();
        if(!response.ok||!body.ok){nextRun=Math.max(nextRun,Date.now()+(Number(response.headers.get("retry-after"))||60)*1000);throw new Error(body.error||body.reason||"Front Desk automation is incomplete.");}
        if(active){setError("");setNotice(body.readiness==="INCOMPLETE"?body:null);setConfirmation({at:body.confirmedAt,state:body.sourceState});}
      }catch(reason){if(active)setError(reason instanceof Error?reason.message:"Front Desk automation is unavailable.");}
      finally{running=false;}
    };
    void run();
    const timer=window.setInterval(()=>{if(active&&document.visibilityState!=="hidden")void run()},60_000);
    const onVisible=()=>{if(document.visibilityState==="visible")void run()};
    document.addEventListener("visibilitychange",onVisible);
    return()=>{active=false;window.clearInterval(timer);document.removeEventListener("visibilitychange",onVisible)};
  },[allowed,waiting]);
  return allowed?<>{error&&<div role="alert" aria-label="Front Desk automation unavailable" className="policy">Front Desk controls unavailable: {error}</div>}{(confirmation||notice)&&<RequirementReadinessNotice message={notice?.message} issues={notice?.issues} legacyVerificationDebt={notice?.legacyVerificationDebt} incomplete={Boolean(notice)} confirmation={confirmation?{...confirmation,state:error?'LAST_CONFIRMED':confirmation.state}:undefined}/>}</>:null;
}
