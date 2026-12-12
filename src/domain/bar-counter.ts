import {barMedian,barRound,barTotal,type BarReportDay} from './bar-performance-report';
import {shiftServiceDate} from './reporting-period';
import {checkBreakdown} from './bar-night-analysis';

export function priorWeekdays(date:string){
 return [7,14,21,28].map(n=>shiftServiceDate(date,-n));
}

function service(day:BarReportDay){
 const hours=day.hours;
 if(hours.length!==24||hours.some((h,i)=>h.hour!==(7+i)%24||
    !Number.isSafeInteger(h.taps)||h.taps!<0||!Number.isSafeInteger(h.positiveChecks)||h.positiveChecks!<0)||
    barTotal(hours,h=>h.taps)!==day.taps||barTotal(hours,h=>h.net)!==day.net)return null;
 const checks=checkBreakdown(day);
 if(!checks)return null;
 return {date:day.date,paid:checks.paid,entries:day.taps!,hours};
}
type Service=NonNullable<ReturnType<typeof service>>;
function windowAt(s:Service,i:number){
 const rows=s.hours.slice(i,i+2);
 return {date:s.date,paid:barTotal(rows,h=>h.positiveChecks)!,entries:barTotal(rows,h=>h.taps)!,sales:barTotal(rows,h=>h.net)!};
}
function assess(day:BarReportDay,byDate:Map<string,BarReportDay>){
 const current=service(day);
 const peers=priorWeekdays(day.date).flatMap(date=>{
  const d=byDate.get(date),p=d&&service(d);
  return p && p.paid>=20 ? [p]:[];
 });
 const baseline=peers.map(({date,paid,entries})=>({date,paid,entries}));
 const average=peers.length?barRound(peers.reduce((sum,p)=>sum+p.entries,0)/peers.length):null;
 const result={date:day.date,entries:day.taps,paid:checkBreakdown(day)?.paid??null,baseline,average};
 const unknown={...result,status:'Insufficient data',gap:null};
 if(!current||current.paid<20||peers.length<3)return unknown;
 // Compare entries relative to transactions, never assume one tap per drink.
 const norm=barMedian(peers.map(p=>p.entries/p.paid))!;
 if(norm<=0||norm*current.paid<10)return unknown;
 const gaps=current.hours.slice(0,-1).flatMap((hour,i)=>{
  const now=windowAt(current,i);
  if(now.paid<20||hour.positiveChecks!<5||current.hours[i+1].positiveChecks!<5)return [];
  const past=peers.map(p=>windowAt(p,i)).filter(p=>p.paid>=10);
  if(past.length<3)return [];
  const typical=barMedian(past.map(p=>p.entries/p.paid))!*now.paid;
  if(typical<10||now.entries>=typical*.25)return [];
  return [{...now,hour:hour.hour,past,relative:now.entries/typical}];
 }).sort((a,b)=>a.relative-b.relative);
 const gap=gaps[0]??null;
 const relative=current.entries/(current.paid*norm);
 const status=current.entries<=3&&relative<.1?'Likely forgotten':gap||relative<.5?'Inconsistent':'Normal';
 return {...result,status,gap};
}
export function assessCounter(days:BarReportDay[],history:BarReportDay[]){
 const byDate=new Map([...history,...days].map(d=>[d.date,d]));
 return days.map(d=>assess(d,byDate));
}
