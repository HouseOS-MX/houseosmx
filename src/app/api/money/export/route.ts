import {authorizeDataAccess} from '@/server/data-access';
import {ACCOUNTING_PROPERTY,accountingAccess,readAccounting} from '@/server/accounting-expenses';
import {ExpenseError} from '@/domain/accounting-expenses';
import {hasPermission} from '@/config/access/permissions';
import {moneyExportSelection,moneyWorkbook} from '@/server/money-export';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'cache-control':'private, no-store',vary:'Cookie','x-content-type-options':'nosniff'};
export async function GET(request:Request){try{
 const auth=await authorizeDataAccess(['MONEY_CONTROL']);if('response'in auth)return auth.response;
 if(!hasPermission(auth.profile,'FINANCIAL_EXPORT'))throw new ExpenseError('Financial export access is required.',403);
 const selection=moneyExportSelection(new URL(request.url).searchParams);accountingAccess(auth.profile,selection.propertyId);
 const view=await readAccounting(selection.period,selection.currency,auth.profile,auth.user.id);
 if(!view.exportSnapshot||view.exportSnapshot!==selection.snapshot)throw new ExpenseError('Saved data or access changed. Refresh saved records, then export again.',409);
 if(view.propertyId!==ACCOUNTING_PROPERTY)throw new ExpenseError('Matching property access is required.',403);
 const file=await moneyWorkbook(view,selection,new Date());
 return new Response(new Uint8Array(file.bytes),{headers:{...headers,'content-type':file.mime,'content-disposition':`attachment; filename="${file.fileName}"`}});
}catch(e){return Response.json({ok:false,error:e instanceof ExpenseError?e.message:'The Excel export is unavailable. No file was generated.'},{status:e instanceof ExpenseError?e.status:503,headers});}}
