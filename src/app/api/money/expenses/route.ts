import {authorizeDataAccess} from '@/server/data-access';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {ACCOUNTING_PROPERTY,accountingAccess,accountingHistory,accountingOperation,reconcileAccounting,changeAccounting,readAccounting} from '@/server/accounting-expenses';
import {ExpenseError} from '@/domain/accounting-expenses';
import {financialCalendarDate} from '@/domain/payment-reporting';
export const runtime='nodejs';export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
const failure=(error:unknown)=>reply({ok:false,error:error instanceof ExpenseError?error.message:'Accounting read/save could not be confirmed. Refresh saved expenses before retrying.'},error instanceof ExpenseError?error.status:503);
export async function GET(request:Request){try{
 const auth=await authorizeDataAccess(['MONEY_CONTROL']);if('response'in auth)return auth.response;
 const q=new URL(request.url).searchParams;accountingAccess(auth.profile,q.get('propertyId')||ACCOUNTING_PROPERTY);
 if(q.has('operationId'))return reply(await accountingOperation(auth.profile,auth.user.id,q.get('operationId')!));
 if(q.has('expenseId')||q.has('reportVersion'))return reply(await accountingHistory(auth.profile,q.get('expenseId'),q.get('period'),q.has('reportVersion')?Number(q.get('reportVersion')):null));
 return reply(await readAccounting(q.get('period')||financialCalendarDate(new Date().toISOString())!.slice(0,7),q.get('currency')||'MXN',auth.profile,auth.user.id));
}catch(error){return failure(error)}}
export const POST=withHumanAttribution(async(request:Request)=>{try{
 const auth=await authorizeDataAccess(['MONEY_CONTROL']);if('response'in auth)return auth.response;
 const text=await request.text(),bytes=new TextEncoder().encode(text).length;if(bytes>32_768)throw new ExpenseError('Expense command is too large.',413);
 let body;try{body=JSON.parse(text)}catch{throw new ExpenseError('A valid expense command is required.');}
 if(!body||typeof body!=='object'||Array.isArray(body))throw new ExpenseError('A valid expense command is required.');
 if(body.action==='RECONCILE'){
  accountingAccess(auth.profile,String(body.propertyId));
  if(Object.keys(body).some(k=>!['action','propertyId','original','expectedRevision'].includes(k)))throw new ExpenseError('Unsupported reconciliation fields.');
  return reply(await reconcileAccounting(body.original,body.expectedRevision,auth.profile,{id:auth.user.id,name:auth.user.displayName}));
 }
 if(bytes>16_384)throw new ExpenseError('Expense command is too large.',413);
 const result=await changeAccounting(body,auth.profile,{id:auth.user.id,name:auth.user.displayName});return reply({ok:true,...result});
}catch(error){return failure(error)}});
