import {randomUUID} from "node:crypto";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";

type LeaseState={owner:string;expiresAt:string};
export type RefreshLease={acquired:boolean;scope:string;owner:string;expiresAt:string};

const asLease=(value:unknown):LeaseState|null=>{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const row=value as Partial<LeaseState>;
 return typeof row.owner==="string"&&typeof row.expiresAt==="string"?{owner:row.owner,expiresAt:row.expiresAt}:null;
};

export async function tryAcquireSharedRefreshLease(scope:string,leaseMs=30_000):Promise<RefreshLease>{
 const leaseScope=`refresh-lease-${scope}`,owner=randomUUID();
 for(let attempt=0;attempt<4;attempt++){
  const document=await getSharedDocument(leaseScope),existing=asLease(document?.state),now=Date.now();
  if(existing&&Date.parse(existing.expiresAt)>now)return{acquired:false,scope:leaseScope,owner:existing.owner,expiresAt:existing.expiresAt};
  const expiresAt=new Date(now+leaseMs).toISOString(),saved=await saveSharedDocument(leaseScope,{owner,expiresAt},document?.revision||0,"SYSTEM · integration refresh lease");
  if(saved.ok)return{acquired:true,scope:leaseScope,owner,expiresAt};
 }
 const document=await getSharedDocument(leaseScope),existing=asLease(document?.state);
 return{acquired:false,scope:leaseScope,owner:existing?.owner||"unknown",expiresAt:existing?.expiresAt||new Date(Date.now()+leaseMs).toISOString()};
}

export async function releaseSharedRefreshLease(lease:RefreshLease){
 if(!lease.acquired)return;
 const document=await getSharedDocument(lease.scope),existing=asLease(document?.state);
 if(!existing||existing.owner!==lease.owner)return;
 await saveSharedDocument(lease.scope,{owner:lease.owner,expiresAt:new Date(0).toISOString()},document?.revision||0,"SYSTEM · integration refresh lease release");
}

export async function waitForSharedSnapshot<T>(scope:string,read:(value:unknown)=>T|null,waitMs=2_500){
 const deadline=Date.now()+waitMs;
 while(Date.now()<deadline){
  await new Promise(resolve=>setTimeout(resolve,250));
  const document=await getSharedDocument(scope),value=read(document?.state);
  if(value)return value;
 }
 return null;
}
