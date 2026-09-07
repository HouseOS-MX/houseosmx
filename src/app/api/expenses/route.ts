import {authorizeApi} from "@/server/api-authorization";
import {getSharedDocument} from "@/server/house-store";
import {commitExpenseCommand,ExpenseCommandError,ledgerToday,readExpenseReport} from "@/server/expense-ledger";
import {hasPermission} from "@/config/access/permissions";

export const runtime="nodejs";export const dynamic="force-dynamic";
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
export async function GET(request:Request){
 const auth=await authorizeApi(["OWNER_FINANCIAL_HEALTH","FINANCIAL_HISTORY"]);if(auth.response)return auth.response;
 const params=new URL(request.url).searchParams,startDate=params.get("startDate")||ledgerToday(),endDate=params.get("endDate")||startDate;
 try{return json({ok:true,canEdit:hasPermission(auth.profile,"EXPENSE_LEDGER_EDIT"),report:await readExpenseReport(startDate,endDate)});}
 catch(error){return json({ok:false,error:error instanceof Error?error.message:"Expense report unavailable."},error instanceof ExpenseCommandError?error.status:400);}
}
export async function POST(request:Request){
 // Capture the access revision before resolving permissions. Account changes
 // advance this document atomically and invalidate an in-flight write.
 const access=await getSharedDocument("access"),auth=await authorizeApi(["EXPENSE_LEDGER_EDIT"]);if(auth.response)return auth.response;
 try{return json(await commitExpenseCommand(await request.json(),auth.user,access?.revision||0));}
 catch(error){return json({ok:false,error:error instanceof Error?error.message:"Expense command failed."},error instanceof ExpenseCommandError?error.status:400);}
}
