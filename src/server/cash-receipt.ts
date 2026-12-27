import {createHash} from 'node:crypto';
import {readEvidence} from './evidence-store';
import {ExpenseError} from '@/domain/accounting-expenses';

export const receiptOwner=(actorId:string)=>'cash-expense-'+createHash('sha256').update(actorId).digest('hex');
export const receiptDigest=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');

export async function verifyCashReceipt(path:string,actorId:string){
 const [,work,file]=path.split('/');
 if(work!==receiptOwner(actorId))throw new ExpenseError('Use a receipt uploaded under your own account.',403);
 const {bytes}=await readEvidence(path);
 if(file!==receiptDigest(bytes)+'-receipt.jpg')throw new ExpenseError('Receipt verification failed. Nothing saved.',409);
}
