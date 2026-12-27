import type {ExpenseValues} from './accounting-expenses';

export const cashSources={PETTY_CASH:'Petty cash',RECEPTION_DRAWER:'Reception drawer',BAR_DRAWER:'Bar drawer'} as const;
export type CashSource=keyof typeof cashSources;
export const cashLimit=5000;
export const pesos=(value:number)=>'MX$'+value.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
export const cashEntryUrl='/operations/money?tab=expenses&entry=cash';
export const cashAmountError=(amount:number)=>!Number.isFinite(amount)||amount<=0||Math.round(amount*100)/100!==amount
 ?'Enter a positive amount with up to two decimals.'
 :amount>cashLimit?'Maximum '+pesos(cashLimit)+' per cash expense. Check the amount or contact Accounting. Do not split a receipt.':'';

const units='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens='zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
function words(n:number):string{
 if(n<20)return units[n];
 if(n<100)return tens[Math.floor(n/10)]+(n%10?'-'+words(n%10):'');
 const scale=n<1000?100:1000;
 return words(Math.floor(n/scale))+(scale===100?' hundred':' thousand')+(n%scale?' '+words(n%scale):'');
}
export function cashAmountWords(value:number){
 if(cashAmountError(value))return '';
 const cents=Math.round(value*100),whole=Math.floor(cents/100);
 return words(whole)+(whole===1?' peso':' pesos')+' and '+String(cents%100).padStart(2,'0')+'/100 MXN';
}

const normalize=(s:string)=>s.trim().replace(/\s+/g,' ').toLowerCase();
type Match=Pick<ExpenseValues,'currency'|'expenseDate'|'description'|'amount'|'reference'|'supplier'|'receiptPath'>;
export function sameCashPurchase(a:Match,b:Match){
 if(a.receiptPath&&b.receiptPath&&a.receiptPath.split('/').pop()===b.receiptPath.split('/').pop())return true;
 if(a.reference&&b.reference&&normalize(a.reference)===normalize(b.reference)&&
    (!a.supplier||!b.supplier||normalize(a.supplier)===normalize(b.supplier)))return true;
 return a.currency===b.currency&&a.amount===b.amount&&a.expenseDate===b.expenseDate&&
   normalize(a.description)===normalize(b.description)&&
   !(a.reference&&b.reference&&normalize(a.reference)!==normalize(b.reference));
}
