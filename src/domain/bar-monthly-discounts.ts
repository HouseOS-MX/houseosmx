export type MonthlyDiscountDay={date:string;value:number|null;discounts?:number|null;state:string};
export type MonthlyBarDiscounts={period:string;through:string;amount:number|null;netSales:number|null;availableDays:number;requiredDays:number;state:'COMPLETE'|'PARTIAL'|'STALE'|'UNAVAILABLE';ratePct:number|null;aboveTenPercent:boolean|null};
const round=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
const valid=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
/** Same CDMX calendar dates and finished-order population as the monthly net-sales series. */
export function monthlyBarDiscounts(date:string,days:MonthlyDiscountDay[],options:{stale?:boolean;truncated?:boolean}={}):MonthlyBarDiscounts{
 const parsed=new Date(`${date}T12:00:00Z`),dateValid=/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===date;
 const requiredDays=dateValid?Number(date.slice(8)):0,period=date.slice(0,7);
 const expected=Array.from({length:requiredDays},(_,i)=>`${period}-${String(i+1).padStart(2,'0')}`);
 const rows=expected.flatMap(day=>{const matches=days.filter(row=>row.date===day);return matches.length===1&&valid(matches[0].value)&&valid(matches[0].discounts)&&['COMPLETE','LIVE'].includes(matches[0].state)?[matches[0]]:[]});
 const complete=requiredDays>0&&rows.length===requiredDays&&!options.truncated;
 const amount=rows.length?round(rows.reduce((sum,row)=>sum+row.discounts!,0)):null,netSales=rows.length?round(rows.reduce((sum,row)=>sum+row.value!,0)):null;
 const state=complete?options.stale?'STALE':'COMPLETE':rows.length?'PARTIAL':'UNAVAILABLE';
 const rate=state==='COMPLETE'&&netSales!==null&&netSales>0&&amount!==null?amount/netSales*100:null;
 const ratePct=rate!==null&&Number.isFinite(rate)?rate:null;
 return{period,through:date,amount,netSales,availableDays:rows.length,requiredDays,state,ratePct,aboveTenPercent:ratePct===null?null:ratePct>10};
}

export function monthlyDiscountRateLabel(fact:MonthlyBarDiscounts|null|undefined){
 if(fact?.ratePct===null||fact?.ratePct===undefined)return 'Unavailable';
 if(fact.aboveTenPercent&&fact.ratePct<10.01)return '>10%';
 return `${new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).format(fact.ratePct)}%`;
}
