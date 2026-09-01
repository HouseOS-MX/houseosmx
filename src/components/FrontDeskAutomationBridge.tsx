"use client";

import {useEffect} from "react";

/**
 * Keeps source-derived Front Desk controls current while House OS is open.
 * The server remains authoritative: this bridge only requests reconciliation.
 */
export function FrontDeskAutomationBridge(){
  useEffect(()=>{
    let active=true;
    const run=()=>fetch("/api/front-desk/automation",{method:"POST",cache:"no-store"}).catch(()=>null);
    void run();
    const timer=window.setInterval(()=>{if(active&&document.visibilityState!=="hidden")void run()},60_000);
    const onVisible=()=>{if(document.visibilityState==="visible")void run()};
    document.addEventListener("visibilitychange",onVisible);
    return()=>{active=false;window.clearInterval(timer);document.removeEventListener("visibilitychange",onVisible)};
  },[]);
  return null;
}
