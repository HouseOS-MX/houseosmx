/** Same-tab recovery, following BarManualPurchase. Never an authority to replay. */
export type PendingAccountingIntent={version:1;actorId:string;propertyId:string;body:string};
export const accountingPendingKey=(actorId:string,propertyId:string)=>`houseos:accounting-pending:${propertyId}:${actorId}`;
export function validateAccountingIntent(value:unknown,actorId:string,propertyId:string):PendingAccountingIntent{
 const p=value as PendingAccountingIntent;
 if(!p||p.version!==1||p.actorId!==actorId||p.propertyId!==propertyId||typeof p.body!=='string'||new TextEncoder().encode(p.body).length>16_384)throw Error('Retained Accounting intent is unreadable. No new save was submitted.');
 const command=JSON.parse(p.body);
 if(!command||command.propertyId!==propertyId||!['SAVE','DELETE','GENERATE','CLOSE','REOPEN'].includes(command.action)||typeof command.operationId!=='string'||!/^[-A-Za-z0-9]{8,80}$/.test(command.operationId)||!Number.isSafeInteger(command.expectedRevision))throw Error('Retained Accounting intent is inconsistent. No new save was submitted.');
 if(command.action==='SAVE'&&(!command.values||typeof command.values.description!=='string'||typeof command.values.expenseDate!=='string'||typeof command.values.currency!=='string'||typeof command.values.amount!=='number'||!Number.isFinite(command.values.amount)))throw Error('Retained expense values are unreadable. No new save was submitted.');
 if(command.action==='DELETE'&&(!command.expenseId&&!command.barPurchaseId||typeof command.reason!=='string'||!command.reason.trim()))throw Error('Retained deletion identity or reason is missing. Nothing submitted.');
 return p;
}
export function readAccountingIntent(actorId:string,propertyId:string){
 const raw=sessionStorage.getItem(accountingPendingKey(actorId,propertyId));return raw?validateAccountingIntent(JSON.parse(raw),actorId,propertyId):null;
}
export function retainAccountingIntent(p:PendingAccountingIntent){
 validateAccountingIntent(p,p.actorId,p.propertyId);const key=accountingPendingKey(p.actorId,p.propertyId),old=readAccountingIntent(p.actorId,p.propertyId);
 if(old&&old.body!==p.body)throw Error('An earlier save still needs canonical reconciliation. Nothing new was submitted.');
 const raw=JSON.stringify(p);sessionStorage.setItem(key,raw);if(sessionStorage.getItem(key)!==raw)throw Error('Could not retain the exact save for refresh recovery. Nothing submitted.');
}
/** Call only after a matching canonical COMMITTED/CANCELLED receipt. */
export function releaseAccountingIntent(p:PendingAccountingIntent){
 const old=readAccountingIntent(p.actorId,p.propertyId);if(old&&old.body!==p.body)throw Error('Retained save changed in this tab. Review before continuing.');
 sessionStorage.removeItem(accountingPendingKey(p.actorId,p.propertyId));
}
