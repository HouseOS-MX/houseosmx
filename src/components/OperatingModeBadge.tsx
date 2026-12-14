"use client";

import {useEffect,useState} from "react";
import type {OperatingMode} from "@/domain/operating-mode";

export function OperatingModeBadge(){
  const [mode,setMode]=useState<OperatingMode|null>(null);
  useEffect(()=>{
    let active=true;
    const load=()=>fetch("/api/system/operating-mode",{cache:"no-store"}).then(response=>response.json()).then(body=>{if(active&&body?.ok&&body?.state?.mode)setMode(body.state.mode as OperatingMode)}).catch(()=>{});
    void load();
    const timer=window.setInterval(()=>void load(),60_000);
    return()=>{active=false;window.clearInterval(timer)};
  },[]);
  if(!mode)return null;
  const explanation=mode==="DEVELOPMENT"?"TEST MODE · development work does not count as live operating performance":mode==="PILOT"?"PILOT MODE · only designated workflows count as operating performance":"LIVE MODE · full accountability rules active";
  return <div aria-label={`House OS ${mode} mode`} title={explanation} className="operating-mode-badge">MODE · {mode}{mode!=="LIVE"&&<span style={{fontWeight:500,letterSpacing:".03em"}}> · NOT LIVE PERFORMANCE</span>}</div>;
}
