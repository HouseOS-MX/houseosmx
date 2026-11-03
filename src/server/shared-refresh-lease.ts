import {randomUUID} from "node:crypto";
import {getSharedDocument,saveSharedDocument} from "@/server/house-store";

type LeaseState={owner:string;expiresAt:string;cooldownUntil?:string};
export type RefreshLease={acquired:boolean;scope:string;owner:string;expiresAt:string;cooldownUntil?:string};

const asLease=(value:unknown):LeaseState|null=>{
 if(!value||typeof value!=="object"||Array.isArray(value))return null;
 const row=value as Partial<LeaseState>;
 return typeof row.owner==="string"&&typeof row.expiresAt==="string"?{owner:row.owner,expiresAt:row.expiresAt,...(typeof row.cooldownUntil==='string'&&Number.isFinite(Date.parse(row.cooldownUntil))?{cooldownUntil:row.cooldownUntil}:{})}:null;
};

export async function tryAcquireSharedRefreshLease(scope:string,leaseMs=30_000):Promise<RefreshLease>{
 const leaseScope=`refresh-lease-${scope}`,owner=randomUUID();
 for(let attempt=0;attempt<4;attempt++){
  const document=await getSharedDocument(leaseScope),existing=asLease(document?.state),now=Date.now();
  if(existing&&Date.parse(existing.expiresAt)>now)return{acquired:false,scope:leaseScope,owner:existing.owner,expiresAt:existing.expiresAt};
  const expiresAt=new Date(now+leaseMs).toISOString(),saved=await saveSharedDocument(leaseScope,{owner,expiresAt,...(existing?.cooldownUntil?{cooldownUntil:existing.cooldownUntil}:{})},document?.revision||0,"SYSTEM · integration refresh lease");
  if(saved.ok)return{acquired:true,scope:leaseScope,owner,expiresAt,...(existing?.cooldownUntil?{cooldownUntil:existing.cooldownUntil}:{})};
 }
 const document=await getSharedDocument(leaseScope),existing=asLease(document?.state);
 return{acquired:false,scope:leaseScope,owner:existing?.owner||"unknown",expiresAt:existing?.expiresAt||new Date(Date.now()+leaseMs).toISOString()};
}

export async function releaseSharedRefreshLease(lease:RefreshLease){
 if(!lease.acquired)return;
 const document=await getSharedDocument(lease.scope),existing=asLease(document?.state);
 if(!existing||existing.owner!==lease.owner)return;
 await saveSharedDocument(lease.scope,{...existing,owner:lease.owner,expiresAt:new Date(0).toISOString()},document?.revision||0,"SYSTEM · integration refresh lease release");
}

/** Persist only when a provider asks us to cool down, not for every request. */
export async function rememberSharedRefreshCooldown(lease:RefreshLease,until:string){
 const at=Date.parse(until);if(!lease.acquired||!Number.isFinite(at))throw new Error('Invalid refresh cooldown.');
 for(let attempt=0;attempt<3;attempt++){
  const document=await getSharedDocument(lease.scope),existing=asLease(document?.state);
  if(!existing||existing.owner!==lease.owner||Date.parse(existing.expiresAt)<=Date.now())throw new Error('Refresh ownership lost.');
  if(Date.parse(existing.cooldownUntil??'')>=at)return;
  const saved=await saveSharedDocument(lease.scope,{...existing,cooldownUntil:until},document?.revision||0,'SYSTEM · Cloudbeds provider cooldown');if(saved.ok)return;
 }
 throw new Error('Refresh cooldown could not be persisted.');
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
