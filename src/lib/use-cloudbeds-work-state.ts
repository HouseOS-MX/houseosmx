"use client";

import {useCallback} from "react";
import {useAccessSession} from "@/components/AccessGate";
import {cloudbedsWorkScope,cloudbedsWorkStateKey,mergeCloudbedsWorkRecords,normalizeCloudbedsWorkRecord,normalizeCloudbedsWorkState,type CloudbedsEvidence,type CloudbedsWorkItem,type CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {cloudbedsVerificationInvalidationReason} from "@/domain/cloudbeds-readiness";
import type {HousekeepingWorkAction} from "@/domain/housekeeping-workflow";
import {useSharedState} from "@/lib/use-shared-state";

function canonicalTransition(previous:CloudbedsWorkState,proposed:CloudbedsWorkState):HousekeepingWorkAction|null{
  if(proposed.status==="VERIFIED")return"VERIFY";
  if(proposed.status==="REJECTED")return"REJECT";
  if((previous.status==="OPEN"||previous.status==="REJECTED")&&proposed.status==="IN_PROGRESS")return"START";
  if(previous.status==="IN_PROGRESS"&&proposed.status==="SUBMITTED")return"SUBMIT";
  return null;
}

export function useCloudbedsWorkState(date:string){
  const {user}=useAccessSession();
  const {state,setState,sync,commit}=useSharedState<Record<string,CloudbedsWorkState>>(
    cloudbedsWorkScope(date),
    {},
    cloudbedsWorkStateKey(date),
    {normalize:normalizeCloudbedsWorkRecord,mergeRemote:mergeCloudbedsWorkRecords},
  );
  const updateWork=useCallback((id:string,updater:(current:CloudbedsWorkState)=>CloudbedsWorkState)=>{
    setState(current=>{const previous=current[id]??{status:"OPEN",evidence:[]};const next=updater(previous);return{...current,[id]:{...next,updatedAt:new Date().toISOString(),updatedBy:user.displayName}}});
  },[setState,user.displayName]);
  const patchWork=useCallback((id:string,patch:Partial<CloudbedsWorkState>)=>{
    updateWork(id,current=>({...current,...patch}));
  },[updateWork]);
  const commitWork=useCallback(async(id:string,updater:(current:CloudbedsWorkState)=>CloudbedsWorkState)=>{
    const previous=state[id]??{status:"OPEN",evidence:[]};
    const proposed=updater(previous);
    const action=canonicalTransition(previous,proposed);
    if(action){
      const response=await fetch("/api/housekeeping/work",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({date,workId:id,action,reason:proposed.rejectionReason})});
      const data=await response.json().catch(()=>null);
      if(!response.ok||!data?.ok||!data?.workState)throw new Error(data?.error||"Turnover action could not be saved.");
      const committed=normalizeCloudbedsWorkState(data.workState);
      setState(current=>({...current,[id]:committed}));
      return committed;
    }
    let committed:CloudbedsWorkState|undefined;
    await commit(current=>{
      const currentState=current[id]??{status:"OPEN",evidence:[]};const next={...updater(currentState),updatedAt:new Date().toISOString(),updatedBy:user.displayName};committed=next;
      return{...current,[id]:next};
    });
    if(!committed)throw new Error("Housekeeping state could not be committed.");
    return committed;
  },[commit,date,setState,state,user.displayName]);
  const reconcileVerifiedSourceTruth=useCallback(async(items:CloudbedsWorkItem[],blockedUnitIDs:ReadonlySet<string>)=>{
    const candidates=items.filter(item=>{
      const current=state[item.id];if(current?.status!=="VERIFIED")return false;
      const blocked=Boolean(item.roomID&&blockedUnitIDs.has(item.roomID));
      return Boolean(cloudbedsVerificationInvalidationReason(item,blocked));
    });
    if(!candidates.length)return[] as string[];
    const changed:string[]=[];
    const now=new Date().toISOString();
    await commit(current=>{
      const next={...current};
      for(const item of candidates){
        const existing=current[item.id];if(existing?.status!=="VERIFIED")continue;
        const blocked=Boolean(item.roomID&&blockedUnitIDs.has(item.roomID));
        const reason=cloudbedsVerificationInvalidationReason(item,blocked);if(!reason)continue;
        next[item.id]={...existing,status:"OPEN",verifier:undefined,rejectionReason:`Verification invalidated automatically: ${reason}`,updatedAt:now,updatedBy:"House OS · source truth"};
        changed.push(item.id);
      }
      return next;
    });
    return changed;
  },[commit,state]);
  return {work:state,setWork:setState,patchWork,updateWork,commitWork,reconcileVerifiedSourceTruth,sync};
}

export async function uploadCloudbedsEvidence(date:string,workId:string,file:File):Promise<CloudbedsEvidence>{
  const body=new FormData();body.set("file",file);body.set("date",date);body.set("workId",workId);
  const response=await fetch("/api/evidence",{method:"POST",body});const data=await response.json();
  if(!response.ok||!data?.ok||!data?.evidence)throw new Error(data?.error||"Evidence upload failed.");
  return data.evidence as CloudbedsEvidence;
}
