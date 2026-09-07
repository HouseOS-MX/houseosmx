import type {FinancialPeriodFact} from "@/domain/financial-period";

export const expenseCategories=["PAYROLL","COGS","OPERATING","OTHER"] as const;
export type ExpenseCategory=typeof expenseCategories[number];
export const expenseCategoryLabels:Record<ExpenseCategory,string>={PAYROLL:"Payroll",COGS:"Cost of goods consumed",OPERATING:"Operating expenses",OTHER:"Other costs"};
export type LedgerActor={id:string;name:string};
export type ExpenseEntry={id:string;serviceDate:string;category:ExpenseCategory;amountMinor:number;currency:"MXN";description:string;reference:string;createdAt:string;createdBy:LedgerActor;voidedAt?:string;voidedBy?:LedgerActor;voidReason?:string};
export type ExpenseReview={startDate:string;endDate:string;currency:"MXN";reviewedAt:string;reviewedBy:LedgerActor;note:string};
export type ExpenseReceipt={commandId:string;fingerprint:string;entryId?:string;action:string;at:string;actor:LedgerActor};
export type ExpenseLedger={version:1;entries:ExpenseEntry[];reviews:ExpenseReview[];receipts:ExpenseReceipt[]};
export type ExpenseCommand=
 |{action:"RECORD";commandId:string;expectedRevision:number;serviceDate:string;category:ExpenseCategory;amount:string;currency:"MXN";description:string;reference:string}
 |{action:"VOID";commandId:string;expectedRevision:number;entryId:string;reason:string}
 |{action:"REVIEW_PERIOD";commandId:string;expectedRevision:number;startDate:string;endDate:string;currency:"MXN";note:string;allCostsRecorded:true};
export const emptyExpenseLedger=():ExpenseLedger=>({version:1,entries:[],reviews:[],receipts:[]});
export function parseExpenseLedger(value:unknown):ExpenseLedger{
 if(value===undefined||value===null)return emptyExpenseLedger();
 const row=value as ExpenseLedger;
 if(row.version!==1||!Array.isArray(row.entries)||!Array.isArray(row.reviews)||!Array.isArray(row.receipts))throw new Error("Expense ledger format is unavailable. No totals have been substituted.");
 return row;
}
export function validLedgerDate(date:unknown):date is string{
 if(typeof date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
 const parsed=new Date(date+"T12:00:00Z");return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===date;
}
export function validateLedgerPeriod(startDate:unknown,endDate:unknown,today:string){
 if(!validLedgerDate(startDate)||!validLedgerDate(endDate)||endDate<startDate||endDate>today)throw new Error("Choose a valid period ending today or earlier.");
 if((Date.parse(endDate)-Date.parse(startDate))/86400000>61)throw new Error("Expense reports are limited to 62 days at a time.");
}
export function parseExpenseAmount(value:unknown){
 if(typeof value!=="string"||!/^\d{1,9}(?:\.\d{1,2})?$/.test(value.trim()))throw new Error("Enter a positive amount with no more than two decimal places.");
 const [whole,decimal=""]=value.trim().split("."),minor=Number(whole)*100+Number(decimal.padEnd(2,"0"));
 if(!Number.isSafeInteger(minor)||minor<=0)throw new Error("Expense amount must be greater than zero.");return minor;
}
const requiredText=(value:unknown,label:string,max:number)=>{if(typeof value!=="string"||!value.trim()||value.trim().length>max)throw new Error(`${label} is required and must be at most ${max} characters.`);return value.trim()};
const identifier=(value:unknown)=>typeof value==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
/** Canonical payload excludes only the optimistic revision, so a transport retry
 * can return its original receipt but cannot reuse a key for different work. */
export function normalizeExpenseCommand(value:unknown,today:string):ExpenseCommand{
 if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("An expense command is required.");
 const b=value as Record<string,unknown>;
 if(!identifier(b.commandId)||!Number.isSafeInteger(b.expectedRevision)||(b.expectedRevision as number)<0)throw new Error("A command identity and current ledger revision are required.");
 const common={commandId:b.commandId as string,expectedRevision:b.expectedRevision as number};
 if(b.action==="RECORD"){
  if(!validLedgerDate(b.serviceDate)||b.serviceDate>today)throw new Error("Expense date must be a valid date no later than today.");
  if(b.currency!=="MXN")throw new Error("This ledger accepts MXN only; foreign amounts must not be added without conversion.");
  if(!expenseCategories.includes(b.category as ExpenseCategory))throw new Error("Choose a supported expense category.");
  const minor=parseExpenseAmount(b.amount);
  return{...common,action:"RECORD",serviceDate:b.serviceDate,category:b.category as ExpenseCategory,amount:(minor/100).toFixed(2),currency:"MXN",description:requiredText(b.description,"Description",300),reference:requiredText(b.reference,"Unique receipt or ledger reference",100)};
 }
 if(b.action==="VOID")return{...common,action:"VOID",entryId:requiredText(b.entryId,"Entry identity",100),reason:requiredText(b.reason,"Correction reason",300)};
 if(b.action==="REVIEW_PERIOD"){
  validateLedgerPeriod(b.startDate,b.endDate,today);
  if(b.currency!=="MXN"||b.allCostsRecorded!==true)throw new Error("Confirm that all costs, including categories with zero costs, are recorded in MXN for this period.");
  return{...common,action:"REVIEW_PERIOD",startDate:b.startDate as string,endDate:b.endDate as string,currency:"MXN",allCostsRecorded:true,note:requiredText(b.note,"Review note",300)};
 }
 throw new Error("Unsupported expense command.");
}
export function expenseCommandFingerprint(command:ExpenseCommand){const {expectedRevision:_,...payload}=command;return JSON.stringify(payload);}
export function applyExpenseCommand(ledger:ExpenseLedger,command:ExpenseCommand,actor:LedgerActor,at:string){
 const fingerprint=expenseCommandFingerprint(command),existing=ledger.receipts.find(row=>row.commandId===command.commandId);
 if(existing){if(existing.fingerprint!==fingerprint||existing.actor.id!==actor.id)throw new Error("That command identity already belongs to different work.");return{state:ledger,receipt:existing,duplicate:true};}
 let entries=ledger.entries,reviews=ledger.reviews,entryId:string|undefined;
 if(command.action==="RECORD"){
  const reference=command.reference.toLocaleLowerCase();
  if(entries.some(row=>!row.voidedAt&&row.reference.toLocaleLowerCase()===reference))throw new Error("An active expense already uses that reference. Review or void it before recording a correction.");
  entryId=command.commandId;
  entries=[...entries,{id:entryId,serviceDate:command.serviceDate,category:command.category,amountMinor:parseExpenseAmount(command.amount),currency:command.currency,description:command.description,reference:command.reference,createdAt:at,createdBy:actor}];
  reviews=reviews.filter(row=>command.serviceDate<row.startDate||command.serviceDate>row.endDate);
 }else if(command.action==="VOID"){
  const entry=entries.find(row=>row.id===command.entryId);if(!entry||entry.voidedAt)throw new Error("The expense is missing or already voided. Refresh the ledger.");
  entryId=entry.id;entries=entries.map(row=>row.id===entry.id?{...row,voidedAt:at,voidedBy:actor,voidReason:command.reason}:row);
  reviews=reviews.filter(row=>entry.serviceDate<row.startDate||entry.serviceDate>row.endDate);
 }else{
  reviews=[...reviews.filter(row=>row.startDate!==command.startDate||row.endDate!==command.endDate),{startDate:command.startDate,endDate:command.endDate,currency:command.currency,reviewedAt:at,reviewedBy:actor,note:command.note}];
 }
 const receipt:ExpenseReceipt={commandId:command.commandId,fingerprint,entryId,action:command.action,at,actor};
 return{state:{version:1 as const,entries,reviews,receipts:[...ledger.receipts,receipt]},receipt,duplicate:false};
}
export function buildExpenseReport(ledger:ExpenseLedger,revenue:FinancialPeriodFact){
 const {startDate,endDate}=revenue;
 const entries=ledger.entries.filter(row=>row.serviceDate>=startDate&&row.serviceDate<=endDate);
 const active=entries.filter(row=>!row.voidedAt);
 const currencyMatch=revenue.currency==="MXN"&&active.every(row=>row.currency===revenue.currency);
 const totals=Object.fromEntries(expenseCategories.map(category=>[category,active.filter(row=>row.category===category).reduce((sum,row)=>sum+row.amountMinor,0)])) as Record<ExpenseCategory,number>;
 const recordedCostMinor=Object.values(totals).reduce((sum,value)=>sum+value,0);
 if(!Number.isSafeInteger(recordedCostMinor))throw new Error("Recorded costs exceed the supported money range.");
 const review=ledger.reviews.find(row=>row.startDate===startDate&&row.endDate===endDate&&row.currency===revenue.currency)||null;
 const revenueComplete=revenue.revenue.houseRevenue!==null&&revenue.sources.cloudbeds.status==="LIVE"&&revenue.sources.parrot.status==="LIVE"&&revenue.daily.length===revenue.days&&revenue.daily.every(row=>row.houseRevenue!==null);
 const complete=Boolean(review&&currencyMatch&&revenueComplete);
 return{startDate,endDate,currency:revenue.currency,revenue,entries,categoryTotals:currencyMatch?Object.fromEntries(expenseCategories.map(category=>[category,totals[category]/100])) as Record<ExpenseCategory,number>:null,recordedCosts:currencyMatch?recordedCostMinor/100:null,review,status:complete?"COMPLETE" as const:"INCOMPLETE" as const,operatingResult:complete?(Math.round(revenue.revenue.houseRevenue!*100)-recordedCostMinor)/100:null,reason:!currencyMatch?"Revenue and costs must use the same supported currency.":!revenueComplete?"Room and Bar revenue are not complete for this period.":!review?"Costs have not been reviewed as complete for this period. Missing costs are not assumed to be zero.":"Revenue minus the recorded, reviewed costs for this period. This is an operating result, not a certified net-profit or tax report."};
}
