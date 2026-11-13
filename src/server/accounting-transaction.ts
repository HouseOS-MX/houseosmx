import type {OperationalEvent} from './binding-store';

export type AccountingWrite={scope:string;state?:unknown;expectedRevision:number;assertOnly?:boolean};
/** Server-owned allowlist for the existing audited multi-document CAS. */
export function validAccountingTransaction(propertyId:string,writes:AccountingWrite[],audit:OperationalEvent){
 const accounting=`accounting-expenses:${propertyId}`;
 return propertyId==='8335835769864192'&&audit.propertyId===propertyId&&audit.entityType==='ACCOUNTING_EXPENSE'
  &&writes.length>=1&&writes.length<=4&&new Set(writes.map(w=>w.scope)).size===writes.length
  &&writes[0].scope===accounting&&!writes[0].assertOnly
  &&writes.every(w=>Number.isSafeInteger(w.expectedRevision)&&w.expectedRevision>=0&&(w.assertOnly?w.scope==='house'||new RegExp(`^bar-purchases:${propertyId}:\\d{4}-(0[1-9]|1[0-2])$`).test(w.scope):w.scope===accounting||new RegExp(`^bar-purchases:${propertyId}:\\d{4}-(0[1-9]|1[0-2])$`).test(w.scope)));
}
