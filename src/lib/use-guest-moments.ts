"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {normalizeGuestMomentState,withholdGuestMomentPersonalization,type GuestMomentState} from "@/domain/guest-moments";
import type {BirthdayCelebrationProjection} from '@/domain/birthday-celebration';

export function useGuestMoments(enabled=true){
 const [state,setState]=useState<GuestMomentState>({});
 const [celebrations,setCelebrations]=useState<BirthdayCelebrationProjection|null>(null);
 const [status,setStatus]=useState<"CONNECTING"|"SYNCED"|"STALE">("CONNECTING");
 const privacyMasks=useRef(new Set<string>()),lifetime=useRef(0),sequence=useRef(0),controller=useRef<AbortController|null>(null);
 const withholdPersonalization=useCallback((key:string)=>{privacyMasks.current.add(key);sequence.current++;setState(previous=>withholdGuestMomentPersonalization(previous,key));},[]);
 const refresh=useCallback(async()=>{const epoch=lifetime.current,request=++sequence.current;try{if(!enabled)throw new Error('Guest Moments are restricted.');const response=await fetch("/api/guest-moments",{cache:"no-store",signal:controller.current?.signal});const body=await response.json();if(epoch!==lifetime.current||request!==sequence.current)throw new Error('Guest Moments access or request changed.');if(!response.ok||!body?.ok){if(response.status===401||response.status===403){setState({});setCelebrations(null);privacyMasks.current.clear();}throw new Error(body?.error||"Guest Moments unavailable");}let next=normalizeGuestMomentState(body.state);for(const key of privacyMasks.current){if(next[key]?.personalizationRetention==='DO_NOT_RETAIN'&&!next[key]?.retentionCleanupPending)privacyMasks.current.delete(key);else next=withholdGuestMomentPersonalization(next,key);}setState(next);setCelebrations(body.celebrations??null);setStatus(body.warning?"STALE":"SYNCED");if(body.warning)throw new Error('Canonical reconciliation is unavailable. Refresh before confirming the action.');return next;}catch(error){if(epoch===lifetime.current&&request===sequence.current)setStatus("STALE");throw error;}},[enabled]);
 useEffect(()=>{lifetime.current++;controller.current=new AbortController();if(!enabled){setState({});setCelebrations(null);setStatus('STALE');return;}const load=()=>refresh().catch(()=>{});void load();const timer=window.setInterval(()=>void load(),60_000);return()=>{lifetime.current++;controller.current?.abort();window.clearInterval(timer);};},[refresh,enabled]);
 return{state,celebrations,refresh,withholdPersonalization,sync:{status}};
}
