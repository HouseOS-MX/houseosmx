import {getSharedDocument,saveSharedDocuments,type StoredUser} from "@/server/house-store";
import {applyExpenseCommand,buildExpenseReport,normalizeExpenseCommand,parseExpenseLedger,validateLedgerPeriod} from "@/domain/expense-ledger";
import {getFinancialPeriod} from "@/server/financial-period";
const deployedPropertyId=()=>process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";

export class ExpenseCommandError extends Error{constructor(message:string,readonly status=400){super(message);}}
export const ledgerToday=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Mexico_City",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
export async function expenseContext(){
 const document=await getSharedDocument("operating-mode"),state=document?.state as {mode?:string;propertyId?:string}|undefined;
 if(!document||state?.propertyId!==deployedPropertyId()||!["DEVELOPMENT","PILOT","LIVE"].includes(state.mode||""))throw new ExpenseCommandError("A valid property operating mode is required.",409);
 return{scope:`expense-ledger:${deployedPropertyId()}:${state.mode}`,mode:state.mode!,modeRevision:document.revision};
}
export async function readExpenseReport(startDate:string,endDate:string){
 validateLedgerPeriod(startDate,endDate,ledgerToday());
 const context=await expenseContext();
 const [document,revenue]=await Promise.all([getSharedDocument(context.scope),getFinancialPeriod(startDate,endDate)]);
 return{...buildExpenseReport(parseExpenseLedger(document?.state),revenue),revision:document?.revision||0,mode:context.mode};
}
/** Expense, correction/review and durable receipt commit as one operation.
 * No payment request, cash movement or external payment is performed here. */
export async function commitExpenseCommand(value:unknown,actor:Pick<StoredUser,"id"|"displayName">,accessRevision:number){
 const command=normalizeExpenseCommand(value,ledgerToday()),context=await expenseContext();
 const document=await getSharedDocument(context.scope),ledger=parseExpenseLedger(document?.state);
 const prepared=applyExpenseCommand(ledger,command,{id:actor.id,name:actor.displayName},new Date().toISOString());
 if(prepared.duplicate)return{ok:true,duplicate:true,receipt:prepared.receipt,revision:document?.revision||0};
 if(command.expectedRevision!==(document?.revision||0))throw new ExpenseCommandError("Expenses changed on another device. Refresh before saving; your draft has not been submitted.",409);
 const result=await saveSharedDocuments([
  {scope:"access",assertOnly:true,expectedRevision:accessRevision},
  {scope:"operating-mode",assertOnly:true,expectedRevision:context.modeRevision},
  {scope:context.scope,state:prepared.state,expectedRevision:command.expectedRevision},
 ],actor.displayName,[{propertyId:deployedPropertyId(),eventType:`EXPENSE_${command.action}`,source:context.mode==="LIVE"?"HOUSE_OS":"SYNTHETIC_TEST",entityType:"EXPENSE_LEDGER",entityId:prepared.receipt.entryId||command.commandId,actor:actor.displayName,payload:{actorId:actor.id,mode:context.mode,commandId:command.commandId,command,beforeRevision:command.expectedRevision,afterRevision:command.expectedRevision+1}}]);
 if(!result.ok)throw new ExpenseCommandError("Access, operating mode or expenses changed. Refresh before retrying.",409);
 return{ok:true,duplicate:false,receipt:prepared.receipt,revision:result.documents.find(row=>row.scope===context.scope)!.revision};
}
