import {hasPermission,type AccessProfile} from "@/config/access/permissions";
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
/** A request creator may append a pending request, never approve/settle or replace it. */
export function sharedMoneyDenial(before:unknown,after:unknown,profile:AccessProfile):string|null{
 const old=object(before),next=object(after);
 if(hasPermission(profile,"MONEY_CONTROL"))return null;
 for(const field of ["cashRequests","cashSources"])if(field in next&&!equal(old[field],next[field]))return"Permission required: MONEY_CONTROL.";
 if(!("payments" in next)||equal(old.payments,next.payments))return null;
 if(!hasPermission(profile,"PAYMENT_REQUEST_CREATE"))return"Permission required: PAYMENT_REQUEST_CREATE or MONEY_CONTROL.";
 const prior=old.payments??[],submitted=next.payments;
 if(!Array.isArray(prior)||!Array.isArray(submitted))return"Invalid payment collection.";
 const rows=submitted.map(object),ids=rows.map(row=>row.id);
 if(ids.some(id=>typeof id!=="string"||!id.trim())||new Set(ids).size!==ids.length)return"Payment IDs must be unique.";
 for(const raw of prior){const row=object(raw);if(!equal(row,rows.find(candidate=>candidate.id===row.id)))return"Request creation cannot change or remove an existing payment.";}
 const existing=new Set(prior.map(row=>object(row).id));
 const allowed=new Set(["id","vendor","purpose","amount","owner","due","status","category","blocking","proof","related","factura"]);
 for(const row of rows.filter(row=>!existing.has(row.id))){
  if(row.status!=="REQUESTED"||typeof row.amount!=="number"||!Number.isFinite(row.amount)||row.amount<=0||![row.vendor,row.purpose,row.owner].every(v=>typeof v==="string"&&Boolean(v.trim()))||Object.keys(row).some(key=>!allowed.has(key))||(row.proof!==undefined&&(!Array.isArray(row.proof)||row.proof.length)))return"New payments must be valid unapproved REQUESTED records without payment proof.";
 }
 return null;
}
