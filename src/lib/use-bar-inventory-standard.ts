"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import {emptyBarInventoryStandardState,normalizeBarInventoryStandard,type BarInventoryThresholdInput} from "@/domain/bar-inventory-standard";
import type {SharedSyncState} from "@/lib/use-shared-state";
import type {BarCountUnit} from '@/domain/bar-count-units';

type Result={ok:true}|{ok:false;error:string};

type Envelope={state:unknown;revision:number;updatedBy:string|null;updatedAt:string|null;permissions:{read:boolean;edit:boolean;publish:boolean;thresholdEdit:boolean}};
const noPermissions={read:false,edit:false,publish:false,thresholdEdit:false};
export function useBarInventoryStandard(propertyId?:string){
  const endpoint=`/api/bar/inventory-standard${propertyId?`?propertyId=${encodeURIComponent(propertyId)}`:""}`;
  const [state,setState]=useState(emptyBarInventoryStandardState),[sync,setSync]=useState<SharedSyncState>({status:"LOADING",revision:0}),[permissions,setPermissions]=useState(noPermissions);
  const revision=useRef(0),saving=useRef(false),reading=useRef(false),generation=useRef(0),ready=useRef(false);
  const accept=useCallback((value:Envelope)=>{
    revision.current=value.revision;setState(normalizeBarInventoryStandard(value.state));setPermissions(value.permissions);ready.current=true;
    setSync({status:"SYNCED",revision:value.revision,updatedBy:value.updatedBy||undefined,updatedAt:value.updatedAt||undefined});
  },[]);
  const refresh=useCallback(async()=>{
    if(saving.current||reading.current)return;reading.current=true;const currentGeneration=generation.current;
    try{
      const response=await fetch(endpoint,{cache:"no-store"}),body=await response.json();
      if(currentGeneration!==generation.current)return;
      if(!response.ok){ready.current=false;setPermissions(noPermissions);if(response.status===401||response.status===403)setState(emptyBarInventoryStandardState);throw new Error(body?.error||"The saved inventory standard is unavailable.");}
      accept(body);
    }catch(error){if(currentGeneration===generation.current){ready.current=false;setSync(current=>({...current,status:"OFFLINE",message:error instanceof Error?error.message:"The saved inventory standard is unavailable."}));}}
    finally{if(currentGeneration===generation.current)reading.current=false;}
  },[endpoint,accept]);
  useEffect(()=>{
    generation.current+=1;ready.current=false;saving.current=false;reading.current=false;revision.current=0;setState(emptyBarInventoryStandardState);setPermissions(noPermissions);setSync({status:"LOADING",revision:0});
    void refresh();const onFocus=()=>{if(document.visibilityState==="visible")void refresh();};
    const timer=window.setInterval(onFocus,10_000);window.addEventListener("focus",onFocus);
    return()=>{generation.current+=1;window.clearInterval(timer);window.removeEventListener("focus",onFocus);};
  },[refresh]);
  const change=useCallback(async(action:string,input:Record<string,unknown>={}):Promise<Result>=>{
    if(!ready.current||saving.current)return {ok:false,error:"Wait for the saved shared standard to load before changing it."};
    // Save may start during a background read. Invalidate that read so its late
    // response cannot overwrite the committed values or keep future reads blocked.
    saving.current=true;reading.current=false;generation.current+=1;const currentGeneration=generation.current;setSync(current=>({...current,status:"SAVING",message:undefined}));
    try{
      const response=await fetch(endpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,expectedRevision:revision.current,...input})}),body=await response.json();
      if(currentGeneration!==generation.current)return {ok:false,error:"Property changed while saving. Reload the original property's thresholds to check the result."};
      if(!response.ok)throw new Error(body?.error||"Inventory standard save failed.");
      accept(body);return {ok:true};
    }catch(error){
      const message=error instanceof Error?error.message:"Inventory standard save failed.";
      if(currentGeneration!==generation.current)return {ok:false,error:message};
      saving.current=false;
      await refresh();setSync(current=>({...current,message:`${action==='CONFIRM_UNIT'||action==='CONFIRM_PRICE'?'Confirmation save is unconfirmed; review saved state':'Changes were not saved'}: ${message}`}));return {ok:false,error:message};
    }finally{if(currentGeneration===generation.current)saving.current=false;}
  },[endpoint,accept,refresh]);
  return {state,sync,permissions,propertyId:propertyId??'',saveThreshold:(input:BarInventoryThresholdInput):Promise<Result>=>permissions.thresholdEdit?change("SAVE",{supplyUuid:input.supplyUuid,minimum:input.minimum,ideal:input.ideal}):Promise.resolve({ok:false,error:'Only an authenticated Owner can change MIN/PAR thresholds.'}),confirmUnit:(supplyUuid:string,unit:BarCountUnit,pricePerUnitConfirmed:boolean)=>change('CONFIRM_UNIT',{supplyUuid,unit,pricePerUnitConfirmed}),confirmBottleQuote:(supplyUuid:string,amount:number,evidence:string)=>change('CONFIRM_PRICE',{supplyUuid,bottleQuote:{amount,currency:'MXN',evidence}})};
}
