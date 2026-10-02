import {hasPermission,type AccessProfile} from '@/config/access/permissions';
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const canonical=(v:unknown):unknown=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,value])=>[k,canonical(value)])):v;
const equal=(a:unknown,b:unknown)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
/** Payments are command-owned facts/history. Cash retains its independent authority. */
export function sharedMoneyDenial(before:unknown,after:unknown,profile:AccessProfile):string|null{
 const old=object(before),next=object(after);
 if('payments' in next&&!equal(old.payments,next.payments))return 'Payments must use the governed Money command; generic saves cannot rewrite payment facts or history.';
 if('paymentBudgets' in next&&!equal(old.paymentBudgets,next.paymentBudgets))return 'Payment budgets must use the governed Money command; generic saves cannot rewrite approved budgets or history.';
 if(hasPermission(profile,'MONEY_CONTROL'))return null;
 for(const field of ['cashRequests','cashSources'])if(field in next&&!equal(old[field],next[field]))return 'Permission required: MONEY_CONTROL.';
 return null;
}
