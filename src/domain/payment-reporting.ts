import type {PaymentRecord,PaymentStatus} from './types';
export type PaymentPeriod='ALL'|'TODAY'|'WEEK'|'MONTH'|'CUSTOM';
export type PaymentDateBasis='CREATED'|'PAID';
export type PaymentReportFilter={period:PaymentPeriod;basis:PaymentDateBasis;status:string;category:string;from?:string;to?:string};
export const financialTimezone='America/Mexico_City';
export function financialCalendarDate(value:string):string|null{
 if(/^\d{4}-\d{2}-\d{2}$/.test(value)){const d=new Date(`${value}T12:00:00Z`);return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value?value:null;}
 if(!/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)||!Number.isFinite(Date.parse(value)))return null;
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:financialTimezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(value));
 return ['year','month','day'].map(t=>parts.find(p=>p.type===t)?.value).join('-');
}
export const paymentCategoryKey=(p:PaymentRecord)=>p.category?`${p.category.level1} → ${p.category.level2} → ${p.category.level3}`:'Unclassified';
export function paymentReport(payments:PaymentRecord[],filter:PaymentReportFilter,asOf:string){
 const today=financialCalendarDate(asOf);if(!today)throw new Error('Reporting date unavailable.');
 let from='',to='';
 if(filter.period==='TODAY')from=to=today;
 if(filter.period==='MONTH'){from=today.slice(0,7)+'-01';to=today;}
 if(filter.period==='WEEK'){const d=new Date(today+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);from=d.toISOString().slice(0,10);to=today;}
 if(filter.period==='CUSTOM'){from=financialCalendarDate(filter.from??'')??'';to=financialCalendarDate(filter.to??'')??'';if(!from||!to||from>to)throw new Error('Choose a valid start and end date.');}
 const paid=(p:PaymentRecord)=>['PAID','VERIFIED'].includes(p.status);
 const overdue=(p:PaymentRecord)=>!paid(p)&&Boolean(financialCalendarDate(p.due)&&financialCalendarDate(p.due)!<today);
 const statuses:Record<string,PaymentStatus[]>={AWAITING_APPROVAL:['REQUESTED','REVIEWED'],APPROVED_UNPAID:['APPROVED','SCHEDULED']};
 const eligible=payments.filter(p=>(!filter.category||paymentCategoryKey(p)===filter.category)&&(filter.status==='ALL'||(filter.status==='OVERDUE'?overdue(p):(statuses[filter.status]??[filter.status]).includes(p.status))));
 const date=(p:PaymentRecord)=>financialCalendarDate((filter.basis==='PAID'?p.paidAt:p.createdAt)??'');
 const unknownDateCount=eligible.filter(p=>!date(p)).length;
 const rows=eligible.filter(p=>filter.period==='ALL'||Boolean(date(p)&&date(p)!>=from&&date(p)!<=to)).sort((a,b)=>(date(b)??'').localeCompare(date(a)??'')||a.id.localeCompare(b.id));
 const cents=(n:number)=>Math.round(n*100),sum=(list:PaymentRecord[],actual=false)=>list.reduce((n,p)=>n+cents(actual?(p.paidAmount??p.amount):p.amount),0)/100;
 const categories=Array.from(new Set(rows.map(paymentCategoryKey))).sort().map(category=>{const group=rows.filter(p=>paymentCategoryKey(p)===category);return{category,requests:sum(group),recordedPaid:sum(group.filter(paid),true),count:group.length}});
 return{rows,from,to,today,timezone:financialTimezone,unknownDateCount,requestsTotal:sum(rows),recordedPaidTotal:sum(rows.filter(paid),true),unpaidTotal:sum(rows.filter(p=>!paid(p))),categories};
}
