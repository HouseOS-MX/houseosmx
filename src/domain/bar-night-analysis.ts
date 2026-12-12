import {barRound, barTotal, type BarProduct, type BarReportDay, type BarReportHour} from './bar-performance-report';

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

function changes(left:BarProduct[],right:BarProduct[],key:'category'|'name'){
 const a=totals(left,key),b=totals(right,key);
 const absent={net:0,units:0};
 return [...new Set([...a.keys(),...b.keys()])].map(name=>{
  const before=a.get(name)??absent,after=b.get(name)??absent;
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
 if(hours.size!==24 || day.hours.length!==24 || barTotal(day.hours,h=>h.net)!==day.net)return null;
 return Array.from({length:24},(_,i)=>hours.get((i+7)%24));
}

export function analyzeNights(a:BarReportDay,b:BarReportDay){
 const left=serviceHours(a),right=serviceHours(b);
 if(a.net===null || b.net===null || !left || !right || left.some(h=>!h) || right.some(h=>!h))return null;
 const pairs=left.map((h,i)=>({a:h!,b:right[i]!}));
 const delta=barRound(b.net-a.net);
 const windows=pairs.slice(0,-1).map(({a,b},i)=>{
  const before=barRound(a.net!+pairs[i+1].a.net!),after=barRound(b.net!+pairs[i+1].b.net!);
  return {hour:a.hour,before,after,delta:barRound(after-before)};
 });
 const strongest=windows.sort((x,y)=>Math.abs(y.delta)-Math.abs(x.delta))[0];
 const itemsA:BarProduct[]=[],itemsB:BarProduct[]=[];
 let missing=0,unmatchedA=0,unmatchedB=0;
 for(const pair of pairs){
  const x=lines(pair.a),y=lines(pair.b);
  if(!x || !y){missing++;unmatchedA+=pair.a.net!;unmatchedB+=pair.b.net!;continue;}
  itemsA.push(...x);itemsB.push(...y);
 }
 const residual=(net:number,items:BarProduct[],excluded:number)=>barRound(net-excluded-items.reduce((n,p)=>n+p.net,0));
 const products=changes(itemsA,itemsB,'name');
 const categories=changes(itemsA,itemsB,'category');
 const up=products.filter(p=>p.delta>0).slice(0,3),down=products.filter(p=>p.delta<0).slice(0,3);
 const checksA=checkBreakdown(a),checksB=checkBreakdown(b);
 const volume=checksA?.ticket!=null && checksB?.ticket!=null
  ? barRound((checksB.paid-checksA.paid)*checksA.ticket) : null;
 return {delta,checksA,checksB,volume,ticketImpact:volume===null?null:barRound(delta-volume),
  strongest:strongest.delta===0?null:strongest,up,down,categories,missing,unmatchedA,unmatchedB,
  gapA:residual(a.net,itemsA,unmatchedA),gapB:residual(b.net,itemsB,unmatchedB)};
}
