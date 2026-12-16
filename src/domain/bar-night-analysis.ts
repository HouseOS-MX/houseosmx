import {barRound, barTotal, barWeekday, type BarPerformancePeriod, type BarProduct, type BarReportDay, type BarReportHour} from './bar-performance-report';

import {periodDays,shiftServiceDate} from './reporting-period';

// Service nights close at 07:00 local time. Monday starts a fresh week.
export function weeklyBarComparison(now:Date){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(now);
 const part=(type:string)=>parts.find(p=>p.type===type)!.value;
 const today=[part('year'),part('month'),part('day')].join('-');
 const end=shiftServiceDate(today,Number(part('hour'))<7?-2:-1);
 const start=shiftServiceDate(end,-((barWeekday(end)+6)%7));
 return {start,end,previousStart:shiftServiceDate(start,-7),previousEnd:shiftServiceDate(end,-7)};
}

export function checkBreakdown(day:BarReportDay) {
 const paid=barTotal(day.hours,h=>h.positiveChecks);
 const zero=barTotal(day.hours,h=>h.zeroChecks);
 if(day.net===null || paid===null || zero===null || paid+zero!==day.checks ||
    day.hours.some(h=>h.checks===null || h.positiveChecks!+h.zeroChecks! !== h.checks ||
     h.net===null || h.net<0 || (h.net>0)!==(h.positiveChecks!>0))) return null;
 return {paid,zero,ticket:paid ? day.net/paid : null};
}

function totals(items:BarProduct[],key:'category'|'name') {
 const result=new Map<string,{net:number;units:number}>();
 for(const p of items){
  const label=p[key]?.trim() || (key==='category'?'Uncategorized':'Unnamed item');
  const row=result.get(label) ?? {net:0,units:0};
  row.net=barRound(row.net+p.net);
  row.units+=p.units-p.zeroUnits;
  result.set(label,row);
 }
 return result;
}

function changes(left:BarProduct[],right:BarProduct[],key:'category'|'name',scaleA:number,scaleB:number){
 const a=totals(left,key),b=totals(right,key);
 const absent={net:0,units:0};
 return [...new Set([...a.keys(),...b.keys()])].map(name=>{
  const scale=(row:typeof absent,n:number)=>({net:row.net/n,units:row.units/n});
  const before=scale(a.get(name)??absent,scaleA),after=scale(b.get(name)??absent,scaleB);
  return {name,before,after,delta:barRound(after.net-before.net)};
 }).sort((x,y)=>Math.abs(y.delta)-Math.abs(x.delta)||x.name.localeCompare(y.name));
}

// Use the same hours on both sides. A saved overnight total can lack product lines.
function lines(h:BarReportHour){
 if(h.products?.length)return h.products;
 return h.net===0 && h.checks===0 ? [] : null;
}

function serviceHours(day:BarReportDay){
 const hours=new Map(day.hours.map(h=>[h.hour,h]));
 if(day.net===null || hours.size!==24 || day.hours.length!==24 ||
    day.hours.some(h=>!Number.isInteger(h.hour)||h.hour<0||h.hour>23||!Number.isFinite(h.net)) ||
    barTotal(day.hours,h=>h.net)!==day.net)return null;
 return Array.from({length:24},(_,i)=>hours.get((i+7)%24)!);
}

function periodData(days:BarReportDay[],perNight:boolean){
 const hours=days.map(serviceHours);
 if(!days.length || hours.some(h=>!h))return null;
 const scale=perNight?days.length:1;
 const net=barTotal(days,d=>d.net)!;
 const checks=barTotal(days,d=>d.checks);
 const counts=days.map(checkBreakdown);
 const paid=barTotal(counts,c=>c?.paid??null);
 const zero=barTotal(counts,c=>c?.zero??null);
 // Use the pooled ticket, so quiet nights do not get extra weight.
 const breakdown=paid===null||zero===null?null:{paid:paid/scale,zero:zero/scale,ticket:paid?net/paid:null};
 const byHour=Array.from({length:24},(_,i)=>hours.map(h=>h![i]));
 return {scale,byHour,sales:net/scale,checks:checks===null?null:checks/scale,breakdown};
}

function completeDates(p:BarPerformancePeriod){
 return p.days.length===periodDays(p.startDate,p.endDate) &&
  p.days.every((d,i)=>d.date===shiftServiceDate(p.startDate,i));
}

export function incompleteBarDates(p:BarPerformancePeriod){
 const byDate=new Map(p.days.map(day=>[day.date,day]));
 return Array.from({length:periodDays(p.startDate,p.endDate)},(_,i)=>shiftServiceDate(p.startDate,i))
  .filter(date=>{const day=byDate.get(date);return !day || !serviceHours(day)});
}

export function analyzePeriods(a:BarPerformancePeriod,b:BarPerformancePeriod){
 if(!completeDates(a)||!completeDates(b))return null;
 return compareDays(a.days,b.days);
}

export function analyzeNights(a:BarReportDay,b:BarReportDay){
 return compareDays([a],[b]);
}

function compareDays(a:BarReportDay[],b:BarReportDay[]){
 const perNight=a.length!==b.length;
 const left=periodData(a,perNight),right=periodData(b,perNight);
 if(!left || !right)return null;
 const delta=barRound(right.sales-left.sales);
 const hourly=(hours:BarReportHour[])=>barTotal(hours,h=>h.net)!;
 const windows=left.byHour.slice(0,-1).map((rows,i)=>{
  const before=barRound((hourly(rows)+hourly(left.byHour[i+1]))/left.scale);
  const after=barRound((hourly(right.byHour[i])+hourly(right.byHour[i+1]))/right.scale);
  return {hour:rows[0].hour,before,after,delta:barRound(after-before)};
 });
 const timeBands=[[7,17],[17,19],[19,21],[21,23],[23,24],[24,31]].map(([from,to])=>{
  const amount=(p:typeof left)=>barRound(p.byHour.slice(from-7,to-7).reduce((n,rows)=>n+hourly(rows),0)/p.scale);
  return {from,to,before:amount(left),after:amount(right)};
 }).filter(t=>t.before!==0||t.after!==0);
 // Prefer a displayed two-hour band when adjacent windows tie.
 const inTable=(hour:number)=>Number(timeBands.some(t=>t.from===hour && t.to-t.from===2));
 const strongest=windows.sort((x,y)=>Math.abs(y.delta)-Math.abs(x.delta)||inTable(y.hour)-inTable(x.hour))[0];
 const aligned=!perNight && a.length>1 && barWeekday(a[0].date)===barWeekday(b[0].date);
 // Find the local product driver on each matched weekday, even if it is
 // different from the period leader. Only rank hours with detail on both sides.
 const dayDriver=(i:number)=>{
  const bands=[[7,13],[13,17],[17,19],[19,21],[21,23],[23,25],[25,31]];
  return bands.flatMap(([from,to])=>{
   const collect=(side:NonNullable<typeof left>)=>side.byHour.slice(from-7,to-7).map(rows=>lines(rows[i]));
   const x=collect(left),y=collect(right);
   if(x.includes(null)||y.includes(null))return [];
   const products=changes(x.flatMap(h=>h!),y.flatMap(h=>h!),'name',1,1);
   const item=products.find(p=>p.delta*(b[i].net!-a[i].net!)>0);
   return item?[{from,to,item}]:[];
  }).sort((x,y)=>Math.abs(y.item.delta)-Math.abs(x.item.delta))[0];
 };
 const daily=aligned ? a.map((d,i)=>({
  driver:dayDriver(i),before:d.date,after:b[i].date,salesA:d.net!,salesB:b[i].net!,delta:barRound(b[i].net!-d.net!),
  zeroA:checkBreakdown(d)?.zero,zeroB:checkBreakdown(b[i])?.zero,
  lateA:hourly(left.byHour.slice(15).map(rows=>rows[i])),lateB:hourly(right.byHour.slice(15).map(rows=>rows[i]))
 })) : [];
 const bigDay=[...daily].sort((x,y)=>Math.abs(y.delta)-Math.abs(x.delta))[0];
 const itemsA:BarProduct[]=[],itemsB:BarProduct[]=[];
 const windowA:BarProduct[]=[],windowB:BarProduct[]=[];
 let windowComplete=true;
 let missing=0,unmatchedA=0,unmatchedB=0;
 // Pair equal periods by service day and hour. With unequal lengths, compare
 // only clock hours with product coverage on every selected night.
 function collect(x:BarReportHour[],y:BarReportHour[]){
  const first=x.map(lines),second=y.map(lines);
  const inWindow=x[0].hour===strongest.hour||x[0].hour===(strongest.hour+1)%24;
  if(inWindow){
   if(first.includes(null)||second.includes(null))windowComplete=false;
   else {windowA.push(...first.flatMap(r=>r!));windowB.push(...second.flatMap(r=>r!));}
  }
  if(first.includes(null)||second.includes(null)){
   missing++;unmatchedA+=hourly(x);unmatchedB+=hourly(y);return;
  }
  for(const rows of first)itemsA.push(...rows!);
  for(const rows of second)itemsB.push(...rows!);
 }
 left.byHour.forEach((rows,i)=>{
  if(perNight)collect(rows,right.byHour[i]);
  else rows.forEach((h,j)=>collect([h],[right.byHour[i][j]]));
 });
 unmatchedA/=left.scale;
 unmatchedB/=right.scale;
 const residual=(net:number,items:BarProduct[],excluded:number,n:number)=>barRound(net-excluded-items.reduce((sum,p)=>sum+p.net,0)/n);
 const products=changes(itemsA,itemsB,'name',left.scale,right.scale);
 const categories=changes(itemsA,itemsB,'category',left.scale,right.scale);
 const up=products.filter(p=>p.delta>0).slice(0,4),down=products.filter(p=>p.delta<0).slice(0,4);
 const checksA=left.breakdown,checksB=right.breakdown;
 const volume=checksA?.ticket!=null && checksB?.ticket!=null
  ? barRound((checksB.paid-checksA.paid)*checksA.ticket) : null;
 const basket=(items:BarProduct[],scale:number)=>{
  const units=barTotal(items,p=>p.units-p.zeroUnits)!;
  const net=barTotal(items,p=>p.net)!;
  if(!units||items.some(p=>p.zeroUnits<0||p.units<p.zeroUnits||p.net<0))return null;
  return {units:units/scale,average:net/units,net:net/scale};
 };
 const basketA=basket(itemsA,left.scale),basketB=basket(itemsB,right.scale);
 const unitEffect=basketA&&basketB?barRound((basketB.units-basketA.units)*basketA.average):null;
 const mixEffect=basketA&&basketB&&unitEffect!==null?barRound(basketB.net-basketA.net-unitEffect):null;
 const windowProduct=windowComplete?changes(windowA,windowB,'name',left.scale,right.scale)
  .find(item=>item.delta*strongest.delta>0):undefined;
 const hourlySales=left.byHour.map((rows,i)=>({
  hour:rows[0].hour,before:barRound(hourly(rows)/left.scale),after:barRound(hourly(right.byHour[i])/right.scale)
 }));
 return {hourlySales,basketA,basketB,unitEffect,mixEffect,daily,windowProduct,delta,perNight,timeBands,bigDay:bigDay?.delta?bigDay:null,salesA:left.sales,salesB:right.sales,
  finishedA:left.checks,finishedB:right.checks,checksA,checksB,volume,ticketImpact:volume===null?null:barRound(delta-volume),
  strongest:strongest.delta===0?null:strongest,up,down,categories,missing,unmatchedA,unmatchedB,
  gapA:residual(left.sales,itemsA,unmatchedA,left.scale),gapB:residual(right.sales,itemsB,unmatchedB,right.scale)};
}
