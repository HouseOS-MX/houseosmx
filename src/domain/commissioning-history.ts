import type {CapacityHistoryReceipt,CapacityHistoryPreview} from './commissioning-capacity-history';
export type CommissioningHistoryClass={candidates:number;eligible:number;exclusions:Record<string,number>};
export type CommissioningHistoryReceipt=CapacityHistoryReceipt&{
 classes:{capacity:{retired:number};roomMoves:{retired:number;unitCount:number;requirementCount:number}};
 sourceScope:string;sourceRevision:number;sourceConfirmedAt:string;
};
export type CommissioningHistoryPreview=Omit<CapacityHistoryPreview,'lastReceipt'|'receipt'>&{
 classes?:{capacity:CommissioningHistoryClass;roomMoves:CommissioningHistoryClass&{affectedUnits:number}};
 lastReceipt?:CommissioningHistoryReceipt|null;receipt?:CommissioningHistoryReceipt|null;
};

const object=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==='object'&&!Array.isArray(v));
const count=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
export function isCommissioningHistoryReceipt(v:unknown):v is CommissioningHistoryReceipt{
 if(!object(v)||v.schemaVersion!==1||v.propertyId!=='8335835769864192'||typeof v.requestId!=='string'||typeof v.actorUserId!=='string'||typeof v.actor!=='string'||!v.actor||typeof v.reason!=='string'||v.reason.trim().length<8||typeof v.recordedAt!=='string'||!Number.isFinite(Date.parse(v.recordedAt))||!object(v.classes))return false;
 const a=v.classes.capacity,b=v.classes.roomMoves;
 return object(a)&&object(b)&&count(v.retired)&&count(a.retired)&&count(b.retired)&&count(b.unitCount)&&count(b.requirementCount)
  &&v.retired===(a.retired as number)+(b.retired as number)&&(b.unitCount as number)<=(b.retired as number);
}
export function isCommissioningHistoryPreview(v:unknown):v is CommissioningHistoryPreview{
 if(!object(v))return false;
 if('receipt'in v)return v.receipt===null||isCommissioningHistoryReceipt(v.receipt);
 if(v.lastReceipt!==undefined&&v.lastReceipt!==null&&!isCommissioningHistoryReceipt(v.lastReceipt))return false;
 if(v.available===false)return typeof v.reason==='string';
 if(v.available!==true||v.complete!==true||typeof v.token!=='string'||!/^[0-9a-f]{32}$/.test(v.token)||!object(v.classes))return false;
 const a=v.classes.capacity,b=v.classes.roomMoves;
 return object(a)&&object(b)&&count(a.eligible)&&count(a.candidates)&&count(b.eligible)&&count(b.candidates)&&count(b.affectedUnits)
  &&v.eligible===(a.eligible as number)+(b.eligible as number)&&v.candidates===(a.candidates as number)+(b.candidates as number)
  &&(a.eligible as number)<=(a.candidates as number)&&(b.eligible as number)<=(b.candidates as number)&&(b.affectedUnits as number)<=(b.eligible as number);
}
