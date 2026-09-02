"use client";

import {useCallback} from "react";
import {useAccessSession} from "@/components/AccessGate";
import {cloudbedsWorkScope,cloudbedsWorkStateKey,mergeCloudbedsWorkRecords,normalizeCloudbedsWorkRecord,type CloudbedsEvidence,type CloudbedsWorkItem,type CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {cloudbedsVerificationInvalidationReason} from "@/domain/cloudbeds-readiness";
import {useSharedState} from "@/lib/use-shared-state";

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
    let committed:CloudbedsWorkState|undefined;
    await commit(current=>{
      const previous=current[id]??{status:"OPEN",evidence:[]};const next={...updater(previous),updatedAt:new Date().toISOString(),updatedBy:user.displayName};committed=next;
      return{...current,[id]:next};
    });
    if(!committed)throw new Error("Housekeeping state could not be committed.");
    return committed;
  },[commit,user.displayName]);
  const reconcileVerifiedSourceTruth=useCallback(async(items:CloudbedsWorkItem[],blockedUnitIDs:ReadonlySet<string>)=>{
    const candidates=items.filter(item=>{
      const current=state[item.id];
      const blocked=Boolean(item.roomID&&blockedUnitIDs.has(item.roomID));
      return current?.status==="VERIFIED"&&Boolean(cloudbedsVerificationInvalidationReason(item,blocked));
    });
    if(!candidates.length)return[] as string[];
    const invalidated:string[]=[];
    const now=new Date().toISOString();
    await commit(current=>{
      const next={...current};
      for(const item of candidates){
        const existing=current[item.id];
        const blocked=Boolean(item.roomID&&blockedUnitIDs.has(item.roomID));
        const reason=cloudbedsVerificationInvalidationReason(item,blocked);
        if(!existing||existing.status!=="VERIFIED"||!reason)continue;
        next[item.id]={...existing,status:"OPEN",verifier:undefined,rejectionReason:`Verification invalidated automatically: ${reason}`,updatedAt:now,updatedBy:"House OS · source truth"};
        invalidated.push(item.id);
      }
      return next;
    });
    return invalidated;
  },[commit,state]);
  return {work:state,setWork:setState,patchWork,updateWork,commitWork,reconcileVerifiedSourceTruth,sync};
}

export async function uploadCloudbedsEvidence(date:string,workId:string,file:File):Promise<CloudbedsEvidence>{
  const body=new FormData();body.set("file",file);body.set("date",date);body.set("workId",workId);
  const response=await fetch("/api/evidence",{method:"POST",body});const data=await response.json();
  if(!response.ok||!data?.ok||!data?.evidence)throw new Error(data?.error||"Evidence upload failed.");
  return data.evidence as CloudbedsEvidence;
}
