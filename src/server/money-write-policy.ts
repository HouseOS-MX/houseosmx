import {hasPermission,type AccessProfile,type Permission} from "@/config/access/permissions";
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
/** Transitional row/stage boundary. This does not claim double-entry accounting,
 * payment execution, source-backed balance measurement, or independent settlement. */
export function moneyWriteAllowed(key:string,before:unknown,after:unknown,profile:AccessProfile):boolean{
 if(!Array.isArray(after))return false;
 const old=new Map((Array.isArray(before)?before:[]).map(value=>{const row=record(value);return[String(row.id),row] as const;}));
 const seen=new Set<string>();
 for(const value of after){
  const row=record(value);if(typeof row.id!=="string"||!row.id||seen.has(row.id))return false;seen.add(row.id);
  const prior=old.get(row.id);if(JSON.stringify(prior)===JSON.stringify(row))continue;
  const amount=key==="payments"?row.amount:row.amountRequested;
  if(typeof amount!=="number"||!Number.isFinite(amount)||amount<0)return false;
  if(!prior){if(row.status!=="REQUESTED"||!hasPermission(profile,"PAYMENT_REQUEST_CREATE"))return false;
   if(key==="cashRequests"&&[row.cashReleased,row.receipts,row.cashReturned].some(value=>value!==0))return false;
   continue;
  }
  if(prior.status==="VERIFIED"||prior.status==="CLOSED")return false;
  const stages=key==="payments"?["REQUESTED","REVIEWED","APPROVED","SCHEDULED","PAID","VERIFIED"]:["REQUESTED","APPROVED","CASH_RELEASED","SPENT","RECONCILED","CLOSED"];
  const oldIndex=stages.indexOf(String(prior.status)),nextIndex=stages.indexOf(String(row.status));
  if(oldIndex<0||nextIndex<oldIndex||nextIndex>oldIndex+1)return false;
  if(oldIndex>=stages.indexOf("APPROVED")&&amount!==(key==="payments"?prior.amount:prior.amountRequested))return false;
  const permission:Permission=nextIndex===oldIndex&&oldIndex<stages.indexOf("APPROVED")?"PAYMENT_REQUEST_EDIT":row.status==="APPROVED"?"PAYMENT_REQUEST_APPROVE":row.status==="REVIEWED"?"PAYMENT_REQUEST_EDIT":"PAYMENT_RESOLUTION_RECORD";
  if(!hasPermission(profile,permission))return false;
  if(key==="cashRequests"){
   if([row.cashReleased,row.receipts,row.cashReturned].some(value=>typeof value!=="number"||!Number.isFinite(value)||value<0))return false;
   if(["RECONCILED","CLOSED"].includes(String(row.status))&&Math.round(Number(row.cashReleased)*100)!==Math.round((Number(row.receipts)+Number(row.cashReturned))*100))return false;
  }
 }
 return [...old.keys()].every(id=>seen.has(id));
}
