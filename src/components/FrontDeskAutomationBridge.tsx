"use client";

import {useEffect} from "react";

/**
 * Keeps source-derived Front Desk and capacity controls current while House OS
 * is open. The server remains authoritative: this bridge only requests
 * reconciliation and never writes Cloudbeds.
 */
export function FrontDeskAutomationBridge(){
  useEffect(()=>{
    let active=true;
    const run=()=>Promise.allSettled([
      fetch("/api/front-desk/automation",{method:"POST",cache:"no-store"}),
      fetch("/api/operations/capacity",{cache:"no-store"}),
    ]);
    void run();
    const timer=window.setInterval(()=>{if(active&&document.visibilityState!=="hidden")void run()},60_000);
    const onVisible=()=>{if(document.visibilityState==="visible")void run()};
    document.addEventListener("visibilitychange",onVisible);
    return()=>{active=false;window.clearInterval(timer);document.removeEventListener("visibilitychange",onVisible)};
  },[]);
  return null;
}
