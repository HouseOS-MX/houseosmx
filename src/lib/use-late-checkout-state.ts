"use client";

import {useStaffDraft,staffSubmissionId} from "./use-staff-draft";
import {useCallback,useEffect,useState} from "react";
import {lateCheckoutScope,normalizeLateCheckoutControlState,type LateCheckoutControlState} from "@/domain/late-checkout";

export type LateCheckoutSync={status:"LOADING"|"SYNCED"|"SAVING"|"OFFLINE";message?:string;updatedAt?:string;updatedBy?:string;};
type Action="APPROVE"|"REVERT"|"CONTACT";
type ActionInput={reservationID:string;action:Action;checkoutTime?:string;note?:string};

type Envelope={state:unknown;updatedAt?:string|null;updatedBy?:string|null};

export function useLateCheckoutState(date:string){
  const [state,setState]=useState<LateCheckoutControlState>({});
  const [sync,setSync]=useState<LateCheckoutSync>({status:"LOADING"});
  const scope=lateCheckoutScope(date);
  const draft=useStaffDraft(scope);

  const refresh=useCallback(async()=>{
    try{
      const response=await fetch(`/api/shared/${scope}`,{cache:"no-store"});
      if(!response.ok)throw new Error(`Late-checkout state unavailable (${response.status}).`);
      const body=await response.json() as Envelope;
      setState(normalizeLateCheckoutControlState(body.state));
      setSync({status:"SYNCED",updatedAt:body.updatedAt||undefined,updatedBy:body.updatedBy||undefined});
    }catch(error){setSync({status:"OFFLINE",message:error instanceof Error?error.message:"Late-checkout state unavailable."});}
  },[scope]);

  useEffect(()=>{
    let active=true;
    const load=async()=>{if(active)await refresh()};
    void load();const timer=window.setInterval(()=>void load(),10_000);
    return()=>{active=false;window.clearInterval(timer)};
  },[refresh]);

  const act=useCallback(async(input:ActionInput)=>{
    setSync(current=>({...current,status:"SAVING",message:undefined}));
    try{
      const key=input.reservationID+':'+input.action+':';
      const requestId=staffSubmissionId(draft,JSON.stringify([date,input.reservationID,input.action,input.checkoutTime||'',input.note||'']),key);
      const response=await fetch("/api/front-desk/late-checkout",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({date,...input,requestId})});
      const body=await response.json().catch(()=>null) as {ok?:boolean;error?:string;state?:unknown;approvalId?:string;effect?:string}|null;
      if(!response.ok||!body?.ok)throw new Error(body?.error||"Late-checkout action failed.");
      if(draft.read()[key+"submissionId"]===requestId)draft.forget([key+"submissionId",key+"submissionIntent"]);
      const next=normalizeLateCheckoutControlState(body.state);setState(next);setSync({status:"SYNCED"});
      return{state:next,approvalId:body.approvalId,effect:body.effect};
    }catch(error){setSync({status:"OFFLINE",message:error instanceof Error?error.message:"Late-checkout action failed."});throw error;}
  },[date,draft]);

  return{state,sync,act,refresh};
}
