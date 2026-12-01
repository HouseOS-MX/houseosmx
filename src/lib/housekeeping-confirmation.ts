import {cloudbedsWorkScope,normalizeCloudbedsWorkState,type CloudbedsWorkState} from '@/domain/cloudbeds-work';
import {ClientSecurityChangedError,getClientSecuritySnapshot,isClientSecurityCurrent,rejectCurrentAuthorization,SourceAuthorizationError} from './client-security-context';

export type CleaningSaveReceipt={revision:number;state:CloudbedsWorkState};
/** Existing saved-only GETs. This never repeats START/SUBMIT or reconciles work.
 * A newer whole-document revision permits one bounded current-record read. */
export async function checkCleaningSave(date:string,id:string,receipt?:CleaningSaveReceipt){
 const scope=cloudbedsWorkScope(date),validRevision=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0;
 const security=getClientSecuritySnapshot();
 const read=async(url:string)=>{
  if(!isClientSecurityCurrent(security))throw new ClientSecurityChangedError();
  const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(25000)}),body=await response.json().catch(()=>null);
  if(!isClientSecurityCurrent(security))throw new ClientSecurityChangedError();
  if(response.status===401||response.status===403){rejectCurrentAuthorization(security);throw new SourceAuthorizationError(response.status,'Saved work confirmation unavailable: access is no longer authorized.');}
  return {response,body};
 };
 let revision:number=receipt?.revision??-1;
 if(revision<0){
  const {response,body}=await read(`/api/shared/${scope}?metadata=1`);
  if(!response.ok||body?.scope!==scope||!validRevision(body.revision))throw Error('Saved work details are unavailable. This action was not repeated.');
  revision=body.revision;
 }
 const url=(r:number)=>'/api/housekeeping/work?'+new URLSearchParams({date,id,revision:String(r)});
 let result=await read(url(revision));
 if(result.response.status===409&&result.body?.reset===true&&validRevision(result.body.revision)&&result.body.revision>revision){revision=result.body.revision;result=await read(url(revision));}
 const {response,body}=result;
 if(!response.ok||body?.scope!==scope||!validRevision(body.revision)||body.revision!==revision||!body.state||typeof body.state!=='object'||Array.isArray(body.state)||!Array.isArray(body.removedIds))throw Error('Saved work confirmation is unavailable or changed again. This action was not repeated.');
 const state=Object.prototype.hasOwnProperty.call(body.state,id)?normalizeCloudbedsWorkState(body.state[id]):null;
 return {revision:body.revision,state,receiptMatches:Boolean(receipt&&state&&body.revision>=receipt.revision&&JSON.stringify(state)===JSON.stringify(normalizeCloudbedsWorkState(receipt.state)))};
}
