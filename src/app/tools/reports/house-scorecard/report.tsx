import {barDailyGoal,barPeriodGoal} from '@/domain/bar-goals';
import {HOUSE_OCCUPANCY_TARGET,HOUSE_SCORE_START} from '@/domain/house-day-score';
import {reviewSpread} from '@/domain/scorecard-service';
import type {ReactNode} from 'react';
import {bands,roomResults,journeyGoalPct,bandPoints,gameMet,type Independent,type ScoreSource,type Operations} from '@/domain/house-scorecard';
import {cap,chunks,dateText,day,diff,dow,list,money,number,percent,period,repeat,review,score,short,signed,span,sum,time,words} from './analysis';

type R=ReturnType<typeof review>;
type Section={s:ScoreSource;r:R};
const journeyRate=(j:R['journey'])=>percent(j?.guests?100*j.reached/j.guests:null);
const mark=(n:number|null)=>score(n)+' / 10';
const reviewsText=(a:R['a'])=>a.reviewCount===null?'Review coverage unavailable':a.reviewCount===0?'0 new reviews':number(a.reviewAverage,2)+'/10 from '+repeat(a.reviewCount,'review');
const reviewWindow=(a:R['a'])=>a.reviewDays.length?period(a.reviewDays)+' '+a.reviewDays.at(-1)!.date.slice(0,4):'No closed dates';
const paired=(n:number,d:number)=>d?n+'/'+d:'—';
const year=(d:string)=>d.slice(0,4);
const full=(d:string)=>dateText(d,{day:'numeric',month:'long',year:'numeric'}).replace(/(\w+) (\d+),/,'$2 $1');
const dates=(s:ScoreSource)=>year(s.from)===year(s.to)&&s.from.slice(0,7)===s.to.slice(0,7)?
  (s.from===s.to?'':Number(s.from.slice(8))+'–')+full(s.to):full(s.from)+' – '+full(s.to);
const noteDate=(d:string)=>short(d)+' '+year(d);
const safety=(text:string)=>/leak|gas |hazard|fuga|safety|broken|peligro/i.test(text);
const weekday=(n:number)=>n===1?'day':'days';
function Table({heads,rows,widths=[],style='',label}:{heads:string[];rows:ReactNode[][];widths?:number[];style?:string;label:string}){
  return <div className={'sc-table '+style} role="region" aria-label={label} tabIndex={0}><table>
    {widths.length>0&&<colgroup>{widths.map((w,i)=><col key={i} style={{width:w+'%'}}/>)}</colgroup>}
    <thead><tr>{heads.map((h,i)=><th key={i} scope="col">{h}</th>)}</tr></thead>
    <tbody>{rows.map((row,i)=><tr key={i} className={label==='Closing observations'&&safety(String(row[1]))?'sc-alert':undefined}>{row.map((v,j)=>j?<td key={j}>{v}</td>:<th scope="row" key={j}>{v}</th>)}</tr>)}</tbody>
  </table></div>;
}
function Strip({cells}:{cells:string[][]}){
  return <div className="sc-hero">{cells.map(([k,v])=><div key={k}><span>{k}</span><strong className={v==='Unconfirmed'?'sc-unconfirmed':undefined}>{v}</strong></div>)}</div>;
}
function Page({s,r,n,title,children,local}:{s:ScoreSource;r:R;n:number;title:string;children:ReactNode;local:boolean}){
  const sections=['','Executive review','Rooms and Front Desk','Bar and Activities','House OS and operations'];
  return <article className={'sc-paper sc-p'+n}>
    <header className="sc-mast"><b>House OS <span> /　 Apapacho</span></b><span>Reports　 /　 {r.weekly?'Weekly ':''}{n?'summary':'scorecard'}</span></header>
    <div className="sc-eyebrow">{n?dow(s.from)+' '+Number(s.from.slice(8))+'　 /　 '+dow(s.to)+' '+full(s.to)+'　 /　 '+sections[n]:
      dates(s)+'　 /　 '+r.friday+' review　 /　 '+words(s.days.length)+' closed '+weekday(s.days.length)}</div>
    <h2>{title}</h2>
    {children}
    <footer><span>Mexico City　 /　 {noteDate(s.today)}{local?'　 /　 Local input':''}</span><span>Operations　 /　 {n?(s.days.length>7?'Section ':'')+n+' of 4':'1 of 1'}</span></footer>
  </article>;
}
const order=(a:R['a'])=>a.daily?[0,1,5,2,3,4]:[1,3,2,0,4];
const metric=(value:number|null|undefined)=>value===undefined?'N/A':score(value);
const areaName=(a:R['a'],i:number)=>a.areas[i].name+(a.daily?' · '+a.areas[i].weight+'%':'');

const points=(n:number)=>n>0&&n<.01?'<0.01':number(n,2);
const opsWeights='Of 10 House points, inspections carry 1, manager checks 0.5, overdue repairs 0.25 and exceptions 0.25.';
const occupancyCost=(lost:number|null)=>lost===null?'Unconfirmed':lost===0?'No deduction':'−'+points(lost)+' pts';
function ScoreLosses({r}:{r:R}){
  const {a}=r;
  const occupancy=a.daily?.occupancy;
  const floor=occupancy?.lost!=null&&a.subtotal!==null&&occupancy.lost>a.subtotal;
  const total=a.house===null?'House total unconfirmed':points(10-a.house)+' of 10 lost';
  return <>
  {occupancy&&<p><b>House occupancy · {occupancyCost(occupancy.lost)}</b> · {HOUSE_OCCUPANCY_TARGET}% target · {occupancy.lost===null?'Waiting for confirmed daily scores':'Applied once to the House score'}{floor?' · Score stops at zero':''}</p>}
  <details className="sc-losses">
    <summary>What cost points · {total}{a.house!==null&&(a.partial||r.local)&&' · Provisional'}</summary>
    <small>These deductions are out of 10 after weighting and rounding. {a.daily&&'The daily percentage is for reference only.'}</small>
    {!!a.daily?.fixedDays&&<small>Each saved check uses its loss averaged over applicable days. {occupancy?'Sales and DOB':'Occupancy, sales and DOB'} use closed report data. {opsWeights} {a.daily.earlierDays>0&&'Earlier days retain their original weights.'}</small>}
    {occupancy&&<section>
      <strong>House occupancy · {HOUSE_OCCUPANCY_TARGET}% target</strong>
      <b>{occupancyCost(occupancy.lost)}</b>
      <small>Each percentage point below target costs one daily point. Divide total shortfalls by {repeat(occupancy.days+occupancy.earlier,'closed day')} and by 10. {occupancy.earlier>0&&'Earlier dates keep their share in Rooms. '}{floor&&'Only '+points(a.subtotal!)+' points could be deducted before reaching zero.'}</small>
    </section>}
    {order(a).map(i=>{
      const area=a.areas[i];
      return <section key={area.name}>
        <strong>{area.name} · {area.weight}%</strong>
        <b>{area.lost===null?'Unconfirmed':area.lost===0?'Full points':'−'+points(area.lost)+' pts'}</b>
        {!!area.losses.length&&<span>{area.losses.map(item=>item.label+' −'+points(item.points)).join(' · ')}</span>}
        {!!area.unconfirmed.length&&<small>Unconfirmed · {area.unconfirmed.join(', ')}</small>}
        {area.partial&&!area.unconfirmed.length&&<small>Partial records · provisional</small>}
      </section>;
    })}
  </details></>;
}

function DailyScores({r}:{r:R}){
  const daily=r.a.daily;
  if(!daily)return null;
  const {history,average}=daily;
  return <section aria-label="Daily House Score" className="sc-daily">
    <h3>Daily House Score{average!==null&&' · '+percent(average,1)+' average'}</h3>
    {!!history.length&&<dl>{history.map(({date,before,result})=><div key={date}>
      <dt>{day(date)}</dt>
      <dd>{before?'Prior':!result?'Missing':result.percent===null?'Unscored':result.percent+'%'}{result?.partial&&' *'}</dd>
    </div>)}</dl>}
    <small>Closed at 07:00 CDMX. {history.some(h=>h.before)&&'Prior dates precede daily scoring. '}{history.some(h=>h.result?.partial)&&'* Partial evidence. '}{average!==null?'Average shown for reference.':'Awaiting complete daily scores.'}</small>
    {daily.occupancy&&<small>Verify turnovers by 14:00 or first use, whichever comes first. Later releases are due by first use or 07:00 close. Each miss costs 0.50 once, up to 10 daily.</small>}
    {history.some(h=>h.result)&&<details>
      <summary>Points lost, preflights and unconfirmed checks</summary>
      <small>Daily deductions are out of 100. Open “What cost points” for their effect on the score out of 10.</small>
      {history.map(({date,result,occupancy})=>{
        if(!result)return null;
        const count=result.items.reduce((sum,i)=>sum+(i.preflightCount??0),0);
        const issues=result.items.filter(i=>i.preflightCount||i.lost>0||i.state==='PENDING'||i.state==='UNCONFIRMED'||
          result.formula===4&&(i.key==='occupancy'||i.key==='inspections'));
        return <section key={date}>
          <b>{day(date)}{count>0&&' · '+repeat(count,'preflight')}</b>
          {issues.length?issues.map(i=><div key={i.area+'-'+i.key}>
            <strong>{i.key==='occupancy'&&result.formula===4?i.label:i.area+' · '+i.label}</strong>
            <span data-loss={i.lost>0||undefined}>{i.key==='occupancy'&&occupancy!==undefined?occupancyCost(occupancy):i.lost>0?(i.lost<.01?'−<0.01':'−'+number(i.lost,2))+' pts':
              i.state==='PENDING'?'Pending':i.state==='UNCONFIRMED'?'Unconfirmed':i.state==='MET'?'Met':'No deduction'}</span>
            <small>{i.detail}</small>
          </div>):<span>{result.partial||result.percent===null?'Incomplete evidence':'No points lost'}</span>}
        </section>;
      })}
    </details>}
  </section>;
}
function Service({s,r,detail=false}:Section & {detail?:boolean}){
  const window=period(s.days);
  const {cases,inspections:ins,birthdays:b}=s.experience??{};
  const ratings=reviewSpread(r.a.reviewDays);
  const rate=(v?:{met:number;total:number}|null,empty='None due',small=false)=>
    !v?'Unavailable':!v.total?empty:v.met+'/'+v.total+(small&&v.total<5?' · small sample':' · '+percent(100*v.met/v.total,1));
  const observed=ins&&ins.dates.length!==s.days.length?' · '+ins.dates.length+'/'+s.days.length+' days':'';
  const deadlines=r.a.daily?.history.filter(h=>h.result?.formula===4)
    .map(h=>h.result?.items.find(i=>i.area==='Operations'&&i.key==='inspections')).filter(i=>i?.credit!=='NA');
  const missing=r.a.daily?.history.some(h=>!h.before&&!h.result);
  const missed=deadlines?.length?sum(deadlines.map(i=>typeof i?.credit==='number'?i.units?.missed:null)):null;
  const lines=[
    r.a.daily?.occupancy?['Missed inspections',missing?'Unconfirmed':!deadlines?.length?'None due':missed===null?'Unconfirmed':String(missed),'0',
      'By 14:00 or first use. Late releases by first use or close.']:
      ['Inspected before occupancy',rate(ins,'None observed')+observed,'100%','Verified by first recorded occupancy.'],
    ['Guest-confirmed recovery',rate(cases?.recovery,'None closed',true),'≥90%','Guest confirmed the fix on a closed complaint.'],
    ['On-time follow-ups',rate(cases?.followUp,'None due',true),'100%','Updates logged by the agreed deadline.'],
    ['Birthday care',rate(b,'No outcomes',true)+(b?.pending?' · '+b.pending+' pending':''),'100%','Privacy respected · '+(b?b.declined:'—')+'. Late finds excluded · '+(b?b.late:'—')+'.'],
    ['Reviews of 9 or higher',rate(ratings&&{met:ratings.excellent,total:ratings.total},'No reviews'),'≥80%','New Hostelworld ratings first seen in this period.'],
    ['Reviews below 8',rate(ratings&&{met:ratings.poor,total:ratings.total},'No reviews'),'≤10%','Ratings already count in Social.'],
    ['Reopened cases',cases?String(cases.reopened):'Unavailable','0','Each reopened complaint counts once.']
  ];
  return <section className="sc-service" aria-label="Guest Experience">
    <h3>Guest Experience · {r.a.daily?'service measures':'unscored'}</h3>
    <small>{s.days.length?window+' · Reporting a problem never costs points.':'No closed dates to assess.'}</small>
    {s.days.length>0&&(detail?<><Table label="Guest Experience measures" heads={['Measure','Recorded','Aim','How to read it']} widths={[23,22,10,45]} rows={lines}/>
      <small>Proposed aims. Small samples have fewer than five outcomes.
      {r.a.daily?.occupancy?' For context · verified by first occupancy · '+rate(ins,'None observed')+observed+'.':''}
      {ins?' Inspection records · '+ins.dates.map(short).join(', ')+'. Missing records do not establish condition.':''}</small></>:
      <dl>{lines.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>)}
  </section>;
}
function Quick({s,r}:{s:ScoreSource;r:R}){
  const {a,journey:j}=r;
  const measures=[
    [a.daily?.occupancy?'Dorm occupancy  '+score(a.roomScores[1]):'House occupancy  '+score(a.roomScores[0]),'Dorm bed rate  '+score(a.roomScores[2])],
    ['Sales target  '+score(a.sales),'Game counter usage  '+score(a.game)],
    ['Guest Journeys · '+journeyRate(j)+' vs '+journeyGoalPct+'% goal · '+score(a.journeys)+'/10','DOB capture  '+score(a.dob)],
    ['Promotion tasks  '+(a.promotionExempt?'N/A':score(a.promotions)),'Event debriefs  '+score(a.debrief)],
    ['Social density  '+number(a.rank,2),'Hostelworld  '+number(a.reviewAverage,2)],
    ['Daily checks  '+metric(a.daily?.operations),a.daily?.fixedDays?'Inspections, manager and issues':'Inspections and handover']
  ];
  return <>
    <Strip cells={[[ 'House score',a.reviewCount===0?'Unconfirmed':mark(a.house)],['Bar score',mark(a.areas[1].score)],['Social score',a.reviewCount===0?'Unconfirmed':mark(a.socialScore)],['Hostelworld',a.reviewCount===0?'0 reviews':a.reviewAverage==null?'—':number(a.reviewAverage,2)+' / 10']]}/>
    <h3>{r.lead}</h3><p>{r.line}</p>
    <h3>{a.daily?'Six weighted':'Five'} scores out of 10</h3>
    <Table label={a.daily?"Six weighted scores out of ten":"Five scores out of ten"} heads={['Area','Score','Measures  /  10','Next action']} widths={[19,11,33,37]} style="sc-summary" rows={order(a).map(i=>{
      const v=a.areas[i].score;
      return [areaName(a,i),<span key="mark" className={'sc-mark '+(v===null?'':v<5?'low':v>=8?'high':'')}>{score(v)}</span>,
        <span key="metrics">{measures[i][0]}<br/>{measures[i][1]}
          {a.daily&&i===1&&<><br/>Checks {metric(a.daily.checklist)}</>}
          {a.daily&&i===2&&<><br/>Birthdays {metric(a.daily.birthday)} · Follow-ups {metric(a.daily.followUp)}</>}
          {a.daily&&i===3&&<><br/>Preflight {metric(a.daily.preflight)} · Execution {metric(a.daily.execution)}</>}{i===0&&<><br/>Private ADR {money(r.current.values[7])} · RevPAR {money(r.current.values[8])} MXN</>}</span>,r.actions[i]];
    })}/>
    <ScoreLosses r={r}/>
    <DailyScores r={r}/>
    <p className="sc-call"><b>{r.friday} decision</b> {a.misses?'Who will lead the drinking game on slower nights, and how will the team check participation?':a.game===10?'Which parts of the bar routine should we repeat next week?':'Who will confirm the missing results before the review?'}</p>
    <Service s={s} r={r}/>
    <h3>Where to check the numbers</h3>
    <small>Weekly summary　 /　 1　House and Social　　 2　Rooms and Front Desk　　 3　Bar and Activities　　 4　Handover</small>
    <small>Bar rule · If every closed night meets its sales target, counter usage earns 10/10. Otherwise, only missed nights count.</small>
    <small>{a.daily?'Only applicable checks count.':'Historical · 20% each. Daily scoring from '+noteDate(HOUSE_SCORE_START)+'.'} {period(s.days)} closed. DOB records {s.days.some(d=>!d.dob||d.dob.partial)||!a.profiles?'partial or missing':'matched'}. Apapacho Guest Journeys · {j?span(j.from,j.through)+' '+year(j.through):'unavailable'}.</small>
    <small>Social · 50% density ({r.social?period(r.social)+' '+year(r.social[0].date):'dates unavailable'}, ties count) and 50% Hostelworld ({reviewWindow(a)}). {reviewsText(a)}. Dates reflect first observation in Mexico City.</small>
  </>;
}

function Executive({s,r}:Section){
  const {a,display,firsts,ties,colors}=r,c=s.complaints;
  const explain=[
    a.daily?.occupancy?'Six dorm and private measures keep their original weights. House occupancy is deducted separately.'+(a.daily.occupancy.earlier?' Earlier days keep their Rooms bands.':''):
      (s.days.length>7?'Each measure uses all closed dates.':'Average the seven scores on page 2.')+' Across '+repeat(s.days.length,'day')+' there were '+colors.filter(n=>n===10).length+' green, '+colors.filter(n=>n===5).length+' yellow and '+colors.filter(n=>n===0).length+' red readings.',
    paired(a.met,a.knownSales)+' sales targets ('+score(a.sales)+') and '+(a.covered===a.misses?paired(a.gameHits,a.misses):'Incomplete')+' counter goals ('+score(a.game)+'). '+(a.daily?'Opening and closing checks ('+metric(a.daily.checklist)+'). ':'')+'All sales targets met earns full counter credit.',
    'Guest Journeys · '+journeyRate(r.journey)+' vs '+journeyGoalPct+'% goal ('+mark(a.journeys)+'). DOB capture · 100% goal ('+mark(a.dob)+'). '+(a.daily?'Birthday care ('+metric(a.daily.birthday)+') and follow-ups ('+metric(a.daily.followUp)+').':'Each contributes half of Front Desk.'),
    (a.promotionExempt?'No promotions required. ':paired(a.logged,a.required)+' promotion tasks logged ('+score(a.promotions)+') and ')+paired(a.filed,a.events)+' published events with debriefs ('+score(a.debrief)+'). '+(a.daily?'Preflights ('+metric(a.daily.preflight)+') and execution ('+metric(a.daily.execution)+').':'Both count equally.'),
    '50% density ('+number(a.rank,2)+') and 50% new Hostelworld reviews ('+number(a.reviewAverage,2)+'). '+(a.scans?repeat(firsts.length-ties,'outright lead')+' and '+repeat(ties,'tie')+' for first in '+repeat(a.scans,'scan')+'.':'No comparable PULSE scans.'),
    a.daily?.fixedDays?opsWeights+(a.daily.earlierDays?' Earlier days keep their weights.':''):'Mean of each day’s applicable Operations checks. See daily scores and losses in section 4.'
  ];
  return <>
    <Strip cells={[[ 'Occupancy',percent(r.current.values[0])],['Bar sales MXN',money(r.total)],['Bar score',mark(a.areas[1].score)],['To goal MXN',money(r.gap)]]}/>
    <h3>{r.lead}</h3><p>{r.comparison}</p>
    <small>Closed results · {period(s.days)} versus {period(s.previous??[])}. Money in MXN. Open days are excluded.</small>
    <h3>{a.daily?'Six weighted scores':'Five equally weighted scores'} · House {mark(a.house)}</h3>
    <Table label="Calculation" heads={['Area','Score','How to read the score']} widths={[22,12,66]} rows={order(a).map(i=>[areaName(a,i),score(a.areas[i].score),explain[i]])}/>
    <ScoreLosses r={r}/>
    <small>{a.daily?.fixedDays?'Only applicable days count for each saved check.':a.daily?'Applicable measures within each area count equally.':'Historical · 20% each. Daily scoring from '+noteDate(HOUSE_SCORE_START)+'.'} The public rating and complaint count carry no points.</small>
    <h3>New Hostelworld reviews · {reviewWindow(a)}</h3>
    {chunks(a.reviewDays,7).map((rows,i)=><Table key={i} style="sc-numeric" label="New Hostelworld reviews" heads={['First seen',...rows.map(v=>short(v.date))]} rows={[
      ['Reviews',...rows.map(v=>number(v.count))],
      ['Ratings',...rows.map(v=>v.ratings?.length?v.ratings.map(n=>number(n,1)).join(' · '):'—')],
      ['Average / 10',...rows.map(v=>number(v.average,2))]
    ]}/>)}
    <small>{reviewsText(a)}. Each review counts once when first seen in Mexico City. {a.reviewCount===0?'Social and House unconfirmed.':a.reviewCount===null?'A missing count means coverage is unconfirmed.':a.reviewDays.some(v=>v.count&&!v.ratings)?'Some dates have totals only.':'Posting dates may differ.'}</small>
    <h3>Social density · CDMX</h3>
    {!display.length?<p>PULSE history unavailable.</p>:chunks(display,7).map((rows,i)=><Table key={i} style="sc-numeric" label="Social density" heads={['Badge',...rows.map(v=>day(v.date)+(v.open?'*':''))]} rows={[
      ['Apapacho',...rows.map(v=>v.house===null?'—':v.house+'+')],
      ['Best rival',...rows.map(v=>v.best===null?'—':v.best+'+')],
      ['Rank',...rows.map(v=>v.rank===null?'—':v.tie?'Tied 1st':v.rank===1?'1st':v.rank===2?'2nd':v.rank===3?'3rd':v.rank+'th')],
      ['Points',...rows.map(v=>v.open?'Open':v.rank===null?'—':v.rank===1?10:0)]
    ]}/>)}
    <small>PULSE · {display.length?period(display)+' '+year(display[0].date)+' · '+display.map(v=>v.reported).join(' / ')+' numeric badges per scan. ':''}Ten tracked CDMX hostels. Badge counts are lower bounds and cannot establish occupancy. *Open scan excluded.</small>
    <h3>Complaints logged in House OS</h3>
    <p className="sc-call">{c?<><b>{repeat(c.count,'complaint')} · {c.open} open</b> {c.open?list([...new Set((c.openDates??[]).map(day))])+' · Confirm ownership and the next guest update. ':''}{c.otherOpen?repeat(c.otherOpen,'open staff interaction')+' tracked separately. ':''}{c.unplaced?c.unplaced+' undated.':''}</>:'Saved complaint records unavailable.'}</p>
    <small>Count by date opened in Mexico City. Routine room moves are excluded. Recording complaints carries no penalty.</small>
    {a.open.length>0&&<p><b>{list(a.open.map(dow))} still open</b> {s.openSales?day(s.openSales.date)+' at '+time(s.openSales.at)+' sales stood at MX$'+money(s.openSales.amount)+'. ':''}
      {r.gap!==null?'Remaining against closed sales · MX$'+money(r.gap)+' to reach MX$'+money(r.goal)+'. ':''}Check final sales after 07:00.</p>}
  </>;
}

function Rooms({s,r}:Section){
  const {a,current,old,journey:j}=r,hw=s.rating;
  const occupancy=a.daily?.occupancy;
  const labels=[occupancy?'Property occupancy · Cloudbeds':'Property occupancy','Dorm occupancy','Dorm beds sold','Average bed rate (ABR)','Revenue per available bed (RevPAB)','Private occupancy','Private rooms sold','Average daily room rate (ADR)','Private RevPAR · before adjustments','Net private RevPAR · after adjustments'];
  const rows=labels.map((label,i)=>{
    const pct=[0,1,5].includes(i),sold=i===2||i===6;
    const value=(v:typeof current)=>pct?percent(v.values[i]):sold?number(v.values[i])+' / '+number((i===2?v.dorm:v.private).capacity):money(v.values[i]);
    return [label,value(old),value(current),signed(diff(current.values[i],old.values[i]),sold?0:2)+(pct&&current.values[i]!=null&&old.values[i]!=null?' pts':'')];
  });
  const units=diff(current.dorm.sold,old.dorm.sold);
  const delta=(x:number|null)=>x===null?'unavailable':x===0?'unchanged':(x<0?'lost ':'gained ')+'MX$'+money(Math.abs(x));
  const signals=s.signals;
  return <>
    <p className="sc-call"><b>Room mix</b> Private rooms {delta(diff(current.private.revenue,old.private.revenue))}. Dorms {delta(diff(current.dorm.revenue,old.dorm.revenue))}{!units?'':' on '+Math.abs(units)+(units<0?' fewer':' more')+' bed nights'}.</p>
    <h3>{cap(words(s.days.length))} closed nights compared</h3>
    <Table label="Accommodation comparison" style="sc-numeric sc-total-first" heads={['Measure',period(s.previous??[]),period(s.days),'Change']} widths={[44,18,19,19]} rows={rows}/>
    <small>MXN · Private ADR and scored RevPAR use nightly charges before tax and adjustments per sold and available room respectively.</small>
    <h3>Rooms · daily results and scores out of 10</h3>
    {occupancy&&<small>House occupancy uses saved shortfalls below {HOUSE_OCCUPANCY_TARGET}%. {occupancy.earlier?'Earlier dates keep the occupancy band. ':''}Each dorm and private measure retains one seventh of the Rooms weight.</small>}
    {s.days.length>7&&<small>Each table scores only the dates shown. The summary uses all selected closed dates.</small>}
    {chunks(s.days,7).map((group,k)=>{
      const {roomScores,occupancy,history}=roomResults(group,s.dailyScores);
      return <Table key={k} label="Daily bands" style="sc-numeric sc-bands" heads={['Metric','Band / goal',...group.map(d=>day(d.date)),'Score']}
      widths={[19,15,...group.map(()=>57/group.length),9]}
      rows={bands.map(([label,lo,hi],i)=>{
        const pct=[0,1,4].includes(i);
        if(i===0&&occupancy)return ['House shortfall','Daily pts',...group.map((_,index)=>{
          const loss=history[index].occupancy;
          return loss==null?'—':number(loss,2);
        }),occupancy.lost===null?'—':occupancy.lost===0?'0':'−'+points(occupancy.lost)];
        return [i===0?'House occupancy':label,number(lo)+'–'+number(hi)+(pct?'%':''),...group.map(d=>
          <span key={d.date} className={'sc-mark sc-b'+bandPoints(d.rooms[i],i,d.date)}>{pct?percent(d.rooms[i],1):number(d.rooms[i],i===5||i===6?2:0)}</span>),score(roomScores[i])];
      }).concat(occupancy?.earlier?[['Earlier occupancy','80–90%',...group.map((d,index)=>history[index].occupancy===undefined?
        percent(d.rooms[0],1):'—'),score(roomScores[0])]]:[])}/>;
    })}
    <small>Above band earns 10, within 5, below 0. Private ADR excludes unsold nights. {occupancy?'Dorm and private occupancy earn 10 at 90%.':a.daily?'Occupancy of 90% earns 10 from '+short(HOUSE_SCORE_START)+'.':'Rounded MXN.'}</small>
    <h3>Front Desk · {a.daily?'capture and journeys':'two measures'}</h3>
    <p><b>DOB records</b> {[...s.days,...s.pending??[]].map(d=>day(d.date)+' '+(d.dob?d.dob.captured+'/'+d.dob.guests:'—')+(a.open.includes(d.date)?' open':'')).join(' · ')}</p>
    <p><b>DOB capture</b> {a.profiles?a.captured+'/'+a.profiles+' matched profiles had a DOB ('+(a.profiles-a.captured)+' without confirmation). Coverage was '+percent(100*a.captured/a.profiles)+' vs a 100% goal.':'Matched coverage unavailable.'} Prior · {percent(old.dob)}. {s.days.some(d=>!d.dob||d.dob.partial)?'Rosters are partial. ':''}Entry dates are unknown.</p>
    <p><b>Guest Journeys</b> {j?j.reached+' of '+j.guests+' Apapacho guests made onward stays ('+journeyRate(j)+' vs '+journeyGoalPct+'% goal · '+score(a.journeys)+'/10, '+span(j.from,j.through)+' '+year(j.through)+').':'Apapacho window unavailable. Goal '+journeyGoalPct+'%.'} Apapacho only. A matched stay does not prove a referral.</p>
    <Service s={s} r={r} detail/>
    <h3>Reviews and guest signals</h3>
    <p><b>Public Hostelworld rating</b> {hw?fmtRating(hw.rating)+' on '+noteDate(hw.date)+' · '+hw.freshness.toLowerCase()+'.':'No saved rating.'} Lifetime reviews · {s.reviews?.map(v=>number(v.count)+' on '+short(v.date)).join(', ')||'—'}. </p>
    <p><b>{signals?cap(words(signals.attention))+(signals.attention===1?' needs attention':' need attention'):'Guest signals'}</b> {signals?'Currently monitored · '+(signals.topics.join(', ')||'None recorded')+'.':'Unavailable.'} Signals may predate the review.</p>
  </>;
}
const fmtRating=(n:number)=>number(n,1)+'/10';
function Chart({s,r}:Section){
  const xs=s.days,prev=s.previous??[],w=610/Math.max(1,xs.length);
  const max=Math.ceil(Math.max(1,...xs.map(d=>barDailyGoal(d.date)),...[...xs,...prev].map(d=>d.net??0))/10000)*10000;
  const y=(n:number)=>124-n/max*95;
  const left=r.weekly?period(prev):'Previous',right=r.weekly?period(xs):'Selected';
  return <svg className="sc-chart" viewBox="0 0 720 148" role="img" aria-label="Net sales by service night, MXN. Values are in the table below.">
    <rect width="720" height="148" fill="#f7f5ef"/>
    <text x="12" y="16" fontWeight="bold">Net sales by service night in MXN</text>
    {[[left,'var(--green)'],[right,'#1b1b19'],['Daily target','#ee572b']].map(([label,color],i)=><g key={label} transform={'translate('+(330+i*121)+' 12)'}>
      <line x2="18" stroke={color} strokeWidth="5"/><text x="24" y="4">{label}</text></g>)}
    {[0,1,2,3,4].map(tick=><g key={tick} transform={'translate(0 '+y(max*tick/4)+')'}><line x1="72" x2="705" stroke="#dedbd2"/><text textAnchor="end" x="65" y="4">{number(max*tick/4)}</text></g>)}
    {xs.map((d,i)=><g key={d.date} transform={'translate('+(82+(i+.5)*w)+' 0)'}>
      {[prev[i]?.net,d.net].map((n,j)=>n!=null&&n>=0?<rect key={j} x={j===0?-w*.31:w*.01} y={y(n)} height={124-y(n)} width={w*.30} fill={j?'#1b1b19':'var(--green)'}/>:null)}
      <text x="0" y="140" textAnchor="middle">{xs.length>10?Number(d.date.slice(8)):dow(d.date).slice(0,3)}</text>
    </g>)}
    {xs.map((d,i)=><line key={d.date} x1={82+i*w} x2={82+(i+1)*w} y1={y(barDailyGoal(d.date))} y2={y(barDailyGoal(d.date))} stroke="#ff5a2c" strokeWidth="2" strokeDasharray="6 4"/>)}
  </svg>;
}
function Bar({s,r}:Section){
  const {days,previous=[]}=s,{a,misses}=r,all=[...days,...s.pending??[]];
  const drinks=sum(misses.map(d=>d.drinks)),entries=sum(misses.map(d=>d.entries));
  const totalGoal=barPeriodGoal(days.map(d=>d.date));
  return <>
    <Chart s={s} r={r}/>
    <Table label="Bar sales" style="sc-numeric sc-totals" widths={[14,18,18,16,16,18]} heads={['Night',r.weekly?'Last week':'Previous',r.weekly?'This week':'Selected','Target','Gap','Paid checks']}
      rows={[...days.map((d,i)=>[day(d.date),money(previous[i]?.net),money(d.net),money(barDailyGoal(d.date)),signed(diff(d.net,barDailyGoal(d.date))),number(d.paid)]),
        [repeat(days.length,'night'),money(r.prior),money(r.total),money(totalGoal),signed(diff(r.total,totalGoal)),number(sum(days.map(d=>d.paid)))]]}/>
    <small>Parrot · MXN by service night from 07:00 to 06:59 CDMX. Paid checks are orders with a positive total.</small>
    <p><b>Sales target · {mark(a.sales)}</b> {a.knownSales?paired(a.met,a.knownSales)+' nights met their goal.':'No confirmed sales.'} {a.misses?repeat(a.misses,'night')+' below target.':''} {r.a.open.length?'Full period goal · MX$'+number(r.goal)+'.':''}</p>
    <h3>Drinking game counter usage · {mark(a.game)}</h3>
    {misses.length>0&&<Table label="Counter on missed nights" style="sc-numeric sc-totals" widths={[19,20,17,23,21]} heads={['Night','Drinks sold','Entries','Entries / sold','90% goal']}
      rows={[...misses.map(d=>[day(d.date),number(d.drinks),number(d.entries),percent(d.drinks&&d.entries!==null?100*d.entries/d.drinks:null,1),gameMet(d)===null?'—':gameMet(d)?'Met':'Missed']),
        [repeat(misses.length,'night'),number(drinks),number(entries),percent(drinks&&entries!==null?100*entries/drinks:null,1),a.game===null?'Incomplete':a.gameHits+' of '+a.misses]]}/>}
    <small>If all closed nights hit target, award 10/10 for appropriate use. Otherwise, score the share of missed nights with entries ≥90% of drinks sold. Include paid soft drinks. Exclude voids and free drinks. Entries can exceed sales.</small>
    <h3>Published activities and recorded outcomes</h3>
    <Table label="Published activities" heads={['Night','Calendar activity','Promo','Guests','Event MXN','Debrief']} widths={[13,30,12,13,16,16]}
      rows={all.flatMap(d=>d.activities?.length?d.activities.map(e=>[day(d.date),e.title,a.open.includes(d.date)?'Open':e.required?e.done+'/'+e.required:'—',number(e.participants),money(e.revenue),e.filed?'Filed':a.open.includes(d.date)?'Pending':'Missing']):[[day(d.date),d.activities?'None published':'Unknown','—','—','—','—']])}/>
    <small>Score logged promotions ({paired(a.logged,a.required)}) and filed debriefs ({paired(a.filed,a.events)}) as 10 × completion rate. Missing logs do not prove work was skipped. Dashes mean unknown. Event sales can overlap bar sales.</small>
    {s.operations?.filter(o=>o.staff?.unlinked).map(o=><p key={o.date}><b>{day(o.date)} · schedule check</b> {all.find(d=>d.date===o.date)?.activities?.map(e=>e.title+(e.tasks?' ('+e.tasks.done+'/'+e.tasks.total+' tasks done)':'')).join(', ')||'No confirmed event'}. Unlinked roster · {o.staff?.activityLabels.join(', ')||'—'}.</p>)}
  </>;
}

function followUp(o:Operations,s:ScoreSource){
  const events=[...s.days,...s.pending??[]].find(d=>d.date===o.date)?.activities;
  if(!o.checks?.note)return o.checks?.filed?'Review the closing note with the manager.':'Confirm the closing record.';
  if(safety(o.checks.note))return 'Confirm safety follow-up and verify repairs separately.';
  if(o.staff?.unlinked)return 'Check the activity shown to guests against the published plan.';
  if(events?.some(e=>!e.filed||e.participants===null))return 'Get attendance and the dated debrief from the lead.';
  if(o.checks.hand<8)return 'Check pending handover items with the shift lead.';
  return 'Confirm who owns any outstanding action and when it is due.';
}
function Handover({s,r}:Section){
  const ops=s.operations??[],staff=ops.flatMap(o=>o.staff?[o.staff]:[]);
  const totals=new Map<string,number>();
  for(const entry of staff)for(const [team,n] of Object.entries(entry.byFunction))totals.set(team,(totals.get(team)??0)+n);
  const started=ops.flatMap(o=>o.brief?[time(o.brief)]:[]).sort();
  const absent=ops.filter(o=>o.staff&&!o.staff.morningVolunteer).map(o=>day(o.date));
  const pending=ops.filter(o=>o.checks&&(o.checks.hand<8||o.checks.huddle<10));
  const value=(n:number,total:number)=>n?n+'/'+total:'Blank';
  return <>
    <DailyScores r={r}/>
    <p className="sc-call"><b>For context only</b> {staff.length&&staff.every(v=>v.published)?'All selected schedules are published.':'Publication across the full selection is unconfirmed.'} Shifts show planned coverage. Attendance remains unverified.</p>
    <h3>Published shifts and operating checks</h3>
    <Table label="Operating checks" heads={['Day','Shifts','House mgr','Bar close','Huddle','Ready','Handoff','Turnover']} widths={[11,9,14,20,11,10,12,13]}
      rows={ops.map(({date,staff:v,checks:w,turnover:t})=>[day(date),v?.shifts??'—',v?v.managers.join(', ')||'Unlisted':'—',v?v.closers.join(', ')||'Unlisted':'—',
        w?value(w.huddle,10):'—',w?value(w.ready,8):'—',w?value(w.hand,8):'—',t?t.verified+'/'+t.logged:'—'])}/>
    <small>Huddle, readiness and handover count saved yes responses. The eight readiness items include one historical check. Turnover shows verified records among logged bed checks. Historical outcomes do not show current availability.</small>
    <p><b>Staffing</b> {staff.length?sum(staff.map(v=>v.shifts))+' published shifts cover '+list([...totals].sort((a,b)=>b[1]-a[1]).map(([team,n])=>team+' ('+n+')'))+'.':'Unavailable.'} {absent.length?'No morning Front Desk volunteer listed · '+absent.join(', ')+'.':''}</p>
    <p><b>Briefs and handover</b> {started.length?started.length+' of '+ops.length+' briefs generated '+(started[0]===started.at(-1)?'at '+started[0]:'between '+started[0]+' and '+started.at(-1))+'.':'Generation times unavailable.'} {pending.length?'Check huddle or handover gaps with the leads for '+list(pending.map(o=>day(o.date)))+'.':''}</p>
    <h3>Closing observations from the House Manager tab</h3>
    <Table label="Closing observations" heads={['Date','What the manager recorded','Follow-up for the review']} widths={[13,48,39]}
      rows={ops.map(o=>[day(o.date),o.checks?.note|| (o.checks?.filed?'Filed · restricted':o.checks?.filed===false?'Blank':'—'),followUp(o,s)])}/>
    <h3>{r.friday} closeout</h3>
    <p><b>Before signing off</b> {r.a.open.length?'Replace open figures with closed sales, occupancy, counter and inspection results. ':''}Check pending activity debriefs. Give each unresolved item an owner and a due date.</p>
    <small>House OS, Cloudbeds, Parrot and Hostelworld · {short(s.today)}. Manager notes appear as recorded where authorized. Follow-ups are proposals.</small>
  </>;
}

export function ScoreReport({source:s,detail,file}:{source:ScoreSource;detail:boolean;file:Independent|null}){
  const r=review(s,file),weekly=r.weekly?'weekly ':'';
  const pages=detail?[
    ['Apapacho '+weekly+'summary',Executive],['Rooms and guest experience',Rooms],
    ['Bar and activity outcomes',Bar],['Operations and handover notes',Handover]
  ] as const:[['Apapacho '+weekly+'scorecard',Quick]] as const;
  const status=r.a.house===null?'Incomplete':r.a.partial||file?'Provisional':'Complete';
  return <div className={detail?'sc-detail':'sc-quick'}>
    {pages.map(([title,Body],i)=><Page key={title} title={title} s={s} r={r} n={detail?i+1:0} local={!!file}>
      <Body s={s} r={r}/>
      {!i&&<small className="sc-proof">{status} · {s.from} – {s.to} · {s.days.length} closed. {r.a.open.length?'Open · '+list(r.a.open.map(day))+'. ':''}
        {file?'Local file used for '+[file.journey?'Guest Journeys':'',file.social?'Social Rank':''].filter(Boolean).join(' and ')+'. ':''}
        {r.a.areas.some(v=>v.partial)?'Partial sources · '+r.a.areas.filter(v=>v.partial).map(v=>v.name).join(', ')+'. ':''}
        Read {time(s.created)} CDMX. Dashes indicate missing or inapplicable data.</small>}
    </Page>)}
  </div>;
}
