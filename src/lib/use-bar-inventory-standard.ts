"use client";

import {useCallback} from "react";
import {beginBarInventoryDraft,discardBarInventoryDraft,emptyBarInventoryStandardState,normalizeBarInventoryStandard,publishBarInventoryDraft,removeBarInventoryDraftThreshold,setBarInventoryDraftThreshold,validateBarInventoryDraftForPublish,validateBarInventoryThreshold,type BarInventoryThresholdInput} from "@/domain/bar-inventory-standard";
import {useSharedState} from "@/lib/use-shared-state";

const SCOPE="bar-inventory-standard";
const STORAGE_KEY="houseos-bar-inventory-standard-v1";

type Result={ok:true}|{ok:false;error:string};

export function useBarInventoryStandard(){
  const {state,sync,commit}=useSharedState(SCOPE,emptyBarInventoryStandardState,STORAGE_KEY,{normalize:normalizeBarInventoryStandard});
  const safeCommit=useCallback(async(updater:Parameters<typeof commit>[0]):Promise<Result>=>{try{await commit(updater);return{ok:true};}catch(error){return{ok:false,error:error instanceof Error?error.message:"Inventory standard save failed."};}},[commit]);
  const beginDraft=useCallback(()=>safeCommit(current=>beginBarInventoryDraft(current,new Date().toISOString())),[safeCommit]);
  const saveThreshold=useCallback(async(input:BarInventoryThresholdInput):Promise<Result>=>{const error=validateBarInventoryThreshold(input);if(error)return{ok:false,error};return safeCommit(current=>{const result=setBarInventoryDraftThreshold(current,input,new Date().toISOString());return result.ok?result.state:current;});},[safeCommit]);
  const clearThreshold=useCallback((supplyUuid:string)=>safeCommit(current=>removeBarInventoryDraftThreshold(current,supplyUuid,new Date().toISOString())),[safeCommit]);
  const discardDraft=useCallback(()=>safeCommit(current=>discardBarInventoryDraft(current)),[safeCommit]);
  const publish=useCallback(async(actor="House OS user"):Promise<Result>=>{const error=validateBarInventoryDraftForPublish(state.draft);if(error)return{ok:false,error};return safeCommit(current=>{const result=publishBarInventoryDraft(current,actor,new Date().toISOString());return result.ok?result.state:current;});},[safeCommit,state.draft]);
  return{state,sync,beginDraft,saveThreshold,clearThreshold,discardDraft,publish};
}
