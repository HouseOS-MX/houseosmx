"use client";

import {useEffect} from "react";
import {operatingDateFor} from "@/domain/operating-day";

export function OperatingDayRolloverBridge(){
  useEffect(()=>{
    let active=true;let lastConfirmed="";let inFlight=false;
    const tick=async()=>{
      const target=operatingDateFor();if(!active||inFlight||target===lastConfirmed)return;
      inFlight=true;
      try{
        const response=await fetch("/api/system/operating-day",{method:"POST",cache:"no-store"});
        const body=await response.json().catch(()=>null) as {briefPublished?:boolean}|null;
        if(response.ok&&body?.briefPublished===true&&active)lastConfirmed=target;
      }catch{}finally{inFlight=false;}
    };
    void tick();const timer=window.setInterval(()=>void tick(),30_000);
    return()=>{active=false;window.clearInterval(timer)};
  },[]);
  return null;
}
