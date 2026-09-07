"use client";

import {useEffect,useState} from "react";
import type {OperatingMode} from "@/domain/operating-mode";

export function OperatingModeBadge(){
  const [rehearsal,setRehearsal]=useState<string|null>(null);
  const [mode,setMode]=useState<OperatingMode|null>(null);
  useEffect(()=>{
    let active=true;
    const load=()=>fetch("/api/system/operating-mode",{cache:"no-store"}).then(response=>response.json()).then(body=>{if(active&&body?.ok&&body?.state?.mode){setMode(body.state.mode as OperatingMode);setRehearsal(body.rehearsal?.runTag||null);}}).catch(()=>{});
    void load();
    const timer=window.setInterval(()=>void load(),60_000);
    return()=>{active=false;window.clearInterval(timer)};
  },[]);
  if(!mode)return null;
  const explanation=mode==="DEVELOPMENT"?"TEST MODE · development work does not count as live operating performance":mode==="PILOT"?"PILOT MODE · only designated workflows count as operating performance":"LIVE MODE · full accountability rules active";
  return <div aria-label={`House OS ${mode} mode`} title={explanation} style={{position:"fixed",left:12,bottom:12,zIndex:10000,padding:"7px 10px",border:"1px solid currentColor",borderRadius:4,background:"Canvas",color:"CanvasText",fontSize:10,fontWeight:700,letterSpacing:".08em",textTransform:"uppercase",boxShadow:"0 2px 8px rgba(0,0,0,.12)"}}>MODE · {mode}{rehearsal&&<span> · FICTIONAL HOTEL-DAY DATA · {rehearsal}</span>}{mode!=="LIVE"&&<span style={{fontWeight:500,letterSpacing:".03em"}}> · NOT LIVE PERFORMANCE</span>}</div>;
}
