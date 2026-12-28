import {barDailyGoal,barPeriodGoal} from '@/domain/bar-goals';
import {bands,bandPoints,gameMet,scanRank,scorecard,type ComparisonDay,type ScoreSource,type Independent} from '@/domain/house-scorecard';
import {shiftServiceDate} from '@/domain/reporting-period';
import {stayTotal} from '@/domain/private-stay-rate';

export type Amount=number|null|undefined;
export const number=(n:Amount,digits=0)=>n==null||!Number.isFinite(n)?'—':n.toLocaleString('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits});
export const money=(n:Amount)=>number(n,2);
export const score=(n:Amount)=>number(n,1);
export const percent=(n:Amount,digits=2)=>n==null?'—':number(n,digits)+'%';
export const diff=(a:Amount,b:Amount)=>a==null||b==null?null:a-b;
export const signed=(n:Amount,digits=2)=>n==null?'—':(n>0?'+':n<0?'−':'')+number(Math.abs(n),digits);
export const sum=(xs:Amount[])=>!xs.length||xs.some(v=>v==null||!Number.isFinite(v))?null:(xs as number[]).reduce((a,b)=>a+b,0);
const rate=(a:Amount,b:Amount)=>a==null||!b?null:a/b;
const pct=(a:Amount,b:Amount)=>a==null||!b?null:100*a/b;
export const dateText=(d:string,options:Intl.DateTimeFormatOptions)=>new Date(d+'T12:00Z').toLocaleDateString('en-US',{...options,timeZone:'UTC'});
export const short=(d:string)=>dateText(d,{month:'short',day:'numeric'});
export const dow=(d:string)=>dateText(d,{weekday:'long'});
export const day=(d:string)=>dow(d).slice(0,3)+' '+Number(d.slice(-2));
export const time=(stamp:string)=>new Date(stamp).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'America/Mexico_City'});
export const span=(start:string,end:string)=>start===end?short(start):start.slice(0,7)===end.slice(0,7)?short(start)+'–'+Number(end.slice(8)):
  short(start)+(start.slice(0,4)!==end.slice(0,4)?' '+start.slice(0,4):'')+'–'+short(end);
export const period=(rows:{date:string}[])=>rows.length?span(rows[0].date,rows[rows.length-1].date):'—';
export const words=(n:number)=>['zero','one','two','three','four','five','six','seven','eight','nine','ten'][n]??String(n);
export const cap=(s:string)=>s.charAt(0).toUpperCase()+s.slice(1);
export const list=(strings:string[])=>new Intl.ListFormat('en',{type:'conjunction'}).format(strings);
export const chunks=<T,>(xs:T[],size:number)=>Array.from({length:Math.ceil(xs.length/size)},(_,i)=>xs.slice(i*size,i*size+size));
export const repeat=(n:number,a:string,b=a+'s')=>n+' '+(n===1?a:b);
export function compareRooms(days:ComparisonDay[]){
  const occupancy=sum(days.map(d=>d.rooms[0]));
  const stay=stayTotal(days.map(d=>d.privateStay));
  const totals=[0,1].map(i=>{
    const sold=sum(days.map(d=>d.mix?.[i]?.sold)),capacity=sum(days.map(d=>d.mix?.[i]?.capacity)),revenue=sum(days.map(d=>d.mix?.[i]?.revenue));
    const cents=stay&&(sold===null||sold===stay.sold)?stay.cents:null;
    const adr=cents!==null&&stay?.sold?cents/(100*stay.sold):null;
    const rev=cents!==null&&capacity&&capacity>0?cents/(100*capacity):null;
    const netRev=revenue!==null&&capacity&&capacity>0?Math.round(revenue*100)/(100*capacity):null;
    return {sold,capacity,revenue,occupancy:pct(sold,capacity),rate:i===1?adr:rate(revenue,sold),rev:i===1?rev:rate(revenue,capacity),netRev};
  });
  const [d,p]=totals;
  return {dorm:d,private:p,values:[rate(occupancy,days.length),d.occupancy,d.sold,d.rate,d.rev,p.occupancy,p.sold,p.rate,p.rev,p.netRev],
    dob:pct(sum(days.map(v=>v.dob?.captured)),sum(days.map(v=>v.dob?.guests)))};
}
export function review(s:ScoreSource,file:Independent|null){
  const {days,previous=[]}=s;
  const social=file?.social??s.independent.social,journey=file?.journey??s.independent.journey;
  const extra=file?.social?file.openBadge:s.independent.openBadge;
  const scans=(social??[]).map(row=>({...row,...scanRank(row),open:false}));
  const display=extra?[...scans,{...extra,...scanRank(extra),open:true}]:scans;
  const a=scorecard(s,{journey,social});
  const firsts=scans.filter(r=>r.rank===1),ties=firsts.filter(r=>r.tie).length;
  const total=sum(days.map(d=>d.net)),prior=sum(previous.map(d=>d.net));
  const goal=barPeriodGoal([...days.map(d=>d.date),...a.open]),gap=total==null?null:Math.max(0,goal-total);
  const old=compareRooms(previous),current=compareRooms(days);
  const misses=days.filter(d=>d.net!=null&&d.net<barDailyGoal(d.date));
  const counterMiss=misses.filter(d=>gameMet(d)===false);
  const streaks=days.reduce<string[][]>((acc,d)=>{
    if(d.net!=null&&d.net<barDailyGoal(d.date))acc[acc.length-1].push(d.date);
    else acc.push([]);
    return acc;
  },[[]]);
  const streak=streaks.sort((x,y)=>y.length-x.length)[0];
  const lead=streak.length>1?'The bar missed target '+words(streak.length)+' nights in a row.':
    !days.length?'The selected nights are still open.':total==null?'Some closed sales are unconfirmed.':
    !misses.length?'The bar met target every closed night.':'The bar missed target on '+repeat(misses.length,'night')+'.';
  const daysText=(dates:string[])=>list(dates.map(d=>days.length<=7?dow(d):day(d)));
  const lost=counterMiss.length<=3?daysText(counterMiss.map(d=>d.date)):repeat(counterMiss.length,'night');
  const same=misses.filter(d=>firsts.some(r=>r.date===d.date)).length;
  const line=[same?'Apapacho led or tied for first in social density on '+(same===misses.length&&same>1?'all '+words(same):same+' of '+misses.length+' missed nights')+'.':'',
    counterMiss.length?'Counter usage fell short on '+lost+'.':a.game===null?'Check incomplete counter or sales evidence.':misses.length?'Counter usage reached 90% on each miss.':'All-target nights require no counter check.'].join(' ').trim();
  const colors=days.flatMap(d=>bands.map((_,i)=>bandPoints(d.rooms[i],i,d.date)));
  const missingEvents=days.flatMap(d=>d.activities?.filter(e=>e.participants===null||!e.filed).map(e=>e.title)??[]);
  const lowDays=days.filter(d=>bandPoints(d.rooms[2],2)===0);
  const lag=scans.filter(r=>r.rank!==null&&r.rank>1);
  const actions=[
    lowDays.length?'Review dorm pricing for '+(lowDays.length<=3?daysText(lowDays.map(d=>d.date)):repeat(lowDays.length,'day'))+'.':
      a.areas[0].partial?'Check the missing room readings.':'Review occupancy and rate changes.',
    lost?'Check why game participation fell short on '+lost+'.':a.game==null?'Confirm sales and game coverage.':a.misses?'Review the missed nights with the bar lead.':'Confirm the sales pattern for next week.',
    !journey?'Check the Apapacho journey figures.':!a.profiles?'Check the arrival roster.':'Review onward stays and '+repeat(a.profiles-a.captured,'profile without a confirmed DOB','profiles without a confirmed DOB')+'.',
    missingEvents.length?'Get turnout or debriefs for '+list([...new Set(missingEvents)].slice(0,2))+'.':a.promotions===null&&!a.promotionExempt?'Confirm published plans and promotion tasks.':'Check the promotion logs against event results.',
    !social?'Load PULSE history for the review.':a.reviewCount===null?'Check Hostelworld coverage for these dates.':a.reviewCount===0?'No reviews first seen in this period.':lag.length&&lag.length<3?'Compare '+daysText(lag.map(v=>v.date))+' with first-place days.':'Compare social rank with bar results.'
  ];
  if(a.daily){
    const opsLoss=a.daily.history.find(({result})=>result?.items.some(i=>i.area==='Operations'&&i.lost>0));
    actions.push(opsLoss?'Review missed checks on '+day(opsLoss.date)+'.':a.daily.operations==null?'Check daily records for gaps.':'Review the handover notes.');
  }
  const delta=diff(total,prior);
  const grouped=[days.filter(d=>d.net!=null&&d.net>=barDailyGoal(d.date)),misses].map(group=>{
    const shift=sum(group.map(d=>diff(d.net,previous[days.indexOf(d)]?.net)));
    return shift==null||!group.length?'':(group.length<=2?daysText(group.map(d=>d.date)):shiftServiceDate(group[0].date,group.length-1)===group.at(-1)?.date&&days.length<=7?dow(group[0].date)+' through '+dow(group.at(-1)!.date):repeat(group.length,'night'))+
      (shift>=0?' gained ':' lost ')+'MX$'+money(Math.abs(shift))+'.';
  });
  const comparison=delta==null?'The comparison needs complete Parrot evidence in both periods.':
    'Bar sales '+(delta<0?'fell':'rose')+' MX$'+money(Math.abs(delta))+' against the same weekdays. '+grouped.join(' ');
  return {a,local:!!file,journey,social,display,ties,firsts,prior,total,goal,gap,old,current,misses,lead,line,colors,actions,comparison,lag,
    friday:dow(shiftServiceDate(s.to,1)),weekly:dow(s.from)==='Friday'&&shiftServiceDate(s.from,6)===s.to};
}
