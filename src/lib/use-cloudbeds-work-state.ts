"use client";

import {useCallback} from "react";
import {useAccessSession} from "@/components/AccessGate";
import {cloudbedsWorkScope,cloudbedsWorkStateKey,mergeCloudbedsWorkRecords,normalizeCloudbedsWorkRecord,type CloudbedsEvidence,type CloudbedsWorkState} from "@/domain/cloudbeds-work";
import {useSharedState} from "@/lib/use-shared-state";

export function useCloudbedsWorkState(date:string){
  const {user}=useAccessSession();
  const {state,setState,sync}=useSharedState<Record<string,CloudbedsWorkState>>(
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
  return {work:state,setWork:setState,patchWork,updateWork,sync};
}

export async function uploadCloudbedsEvidence(date:string,workId:string,file:File):Promise<CloudbedsEvidence>{
  const body=new FormData();body.set("file",file);body.set("date",date);body.set("workId",workId);
  const response=await fetch("/api/evidence",{method:"POST",body});const data=await response.json();
  if(!response.ok||!data?.ok||!data?.evidence)throw new Error(data?.error||"Evidence upload failed.");
  return data.evidence as CloudbedsEvidence;
}
