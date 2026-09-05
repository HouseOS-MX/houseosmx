"use client";
import {useCallback,useEffect,useState} from "react";
import {normalizeGuestMomentState,type GuestMomentState} from "@/domain/guest-moments";

export function useGuestMoments(){
 const [state,setState]=useState<GuestMomentState>({});
 const [status,setStatus]=useState<"CONNECTING"|"SYNCED"|"STALE">("CONNECTING");
 const refresh=useCallback(async()=>{try{const response=await fetch("/api/guest-moments",{cache:"no-store"});const body=await response.json();if(!response.ok||!body?.ok)throw new Error(body?.error||"Guest Moments unavailable");setState(normalizeGuestMomentState(body.state));setStatus("SYNCED");return normalizeGuestMomentState(body.state);}catch(error){setStatus("STALE");throw error;}},[]);
 useEffect(()=>{let active=true;const load=()=>refresh().catch(()=>{});void load();const timer=window.setInterval(()=>{if(active)void load();},60_000);return()=>{active=false;window.clearInterval(timer);};},[refresh]);
 return{state,refresh,sync:{status}};
}
