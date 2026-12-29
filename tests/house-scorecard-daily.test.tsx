import {describe,expect,it} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {BAR_REPORT_PROPERTY} from '@/domain/bar-performance-report';
import {HOUSE_SCORE_START,houseDayScore,houseOccupancyCredit,type HouseScoreInput} from '@/domain/house-day-score';
import {scorecard,roomResults,bandPoints,type ScoreSource} from '@/domain/house-scorecard';
import {shiftServiceDate} from '@/domain/reporting-period';
import {ScoreReport} from '@/app/tools/reports/house-scorecard/report';

const first=HOUSE_SCORE_START;
const next=(date:string)=>shiftServiceDate(date,1);
function close(date:string,preflight:HouseScoreInput['credit']=0){
  const check=(area:HouseScoreInput['area'],key:string,credit:HouseScoreInput['credit'])=>({area,key,credit,label:key,detail:key+' evidence'});
  return houseDayScore(date,next(date)+'T12:59:59Z','CLOSED',[
    check('Rooms','occupancy',0),check('Bar','sales',0),check('Front Desk','dob',0),
    check('Bar','opening',1),check('Bar','closing',0),check('Front Desk','birthday','NA'),
    check('Front Desk','followUp',1),check('Activities','preflight',preflight),
    check('Activities','execution',1),check('Operations','inspections',0.5),check('Operations','handover',1)
  ],1);
}
function sample(from=first):ScoreSource{
  const to=next(from),today=next(to),dates=[from,to];
  return {propertyId:BAR_REPORT_PROPERTY,from,to,today,created:today+'T14:00:00Z',rating:null,complaints:null,
    days:dates.map(date=>({date,rooms:[90,90,301,301,90,1501,1401],net:30000,drinks:0,entries:null,
      dob:{captured:8,guests:10,partial:false},unlinkedShifts:null,closing:null,
      activities:[{title:'Event',filed:true,done:1,required:1,revenue:null,participants:null}]})),
    independent:{journey:{from,through:to,reached:1,guests:20},social:[{date:from,house:12,peers:[9]}]},
    weeklyReviews:dates.map(date=>({date,count:1,totalTenths:80})),
    dailyScores:[close(from),close(to,1)]};
}

describe('Daily House Scores on closed scorecards',()=>{
  it('uses the six weights once, preserving the independent room, DOB and sales measures',()=>{
    const s=sample(),a=scorecard(s);
    expect(a.partial).toBe(false);
    expect(a.areas.map(x=>x.weight)).toEqual([25,20,15,10,10,20]);
    expect(a.areas.map(x=>x.score)).toEqual([10,25/3,28/3,8.75,9,7.5]);
    expect(a.house).toBeCloseTo((250+20*25/3+15*28/3+87.5+90+150)/100,9);
    expect(a.daily?.average).toBe(s.dailyScores!.reduce((sum,d)=>sum+d.percent!,0)/2);
    expect(a.daily?.birthday).toBeUndefined();
    expect(a.daily?.preflight).toBe(5);
    expect(a.daily?.operations).toBe(7.5);
  });
  it('lists both preflights but only grades the missed event and counts the closed reminder once',()=>{
    const s=sample();
    const [day,second]=s.dailyScores!;
    const makeDay=(credit:number)=>houseDayScore(day.date,day.asOf,'CLOSED',day.items.map(i=>{
      if(i.key==='birthday')return {...i,label:'Birthday preflight',preflightCount:1,detail:'Guest presence unconfirmed'};
      if(i.key==='preflight')return {...i,label:'Event preflight',preflightCount:1};
      if(i.key==='opening')return {...i,credit,label:'Bar opening'};
      return i;
    }),1);
    const baseline=scorecard({...s,dailyScores:[makeDay(1),second]});
    s.dailyScores=[makeDay(14/15),second];
    const a=scorecard(s);
    expect(a.daily?.birthday).toBeUndefined();
    expect(a.daily?.preflight).toBe(5);
    expect(a.areas[2]).toEqual(baseline.areas[2]);
    // One missed check among 15 on one of two days, averaged with closing,
    // then one of three Bar metrics at 20% of the ten-point scorecard.
    expect(baseline.house!-a.house!).toBeCloseTo(10/15/2/2/3*.2,10);
    const html=renderToStaticMarkup(<ScoreReport source={s} detail={false} file={null}/>);
    for(const text of ['2 preflights','Front Desk · Birthday preflight','Guest presence unconfirmed','No deduction','Activities · Event preflight'])
      expect(html).toContain(text);
  });
  it('respects historic bands and only gives occupancy full credit at the exact upper threshold',()=>{
    const older=sample(shiftServiceDate(first,-2)),legacy=scorecard(older);
    expect(legacy.daily).toBeNull();
    expect(legacy.areas.map(v=>v.weight)).toEqual([20,20,20,20,20]);
    for(const i of [0,1,4])expect(legacy.roomScores[i]).toBe(5);
    expect(bandPoints(300,2)).toBe(5);
    const mixed=scorecard(sample(shiftServiceDate(first,-1)));
    expect(mixed.roomScores[0]).toBe(7.5);
    expect(mixed.daily?.history[0]).toMatchObject({before:true,result:null});
    expect(mixed.partial).toBe(true);
  });
  it('withholds marks for duplicate, missing, live or unconfirmed checks without hiding confirmed losses',()=>{
    const s=sample(),[one,two]=s.dailyScores!;
    for(const dailyScores of [[],[one],[one,one,two],[close(next(s.to)),two],[{...one,status:'LIVE' as const},two]]){
      const a=scorecard({...s,dailyScores});
      expect(a).toMatchObject({house:null,partial:true,daily:{operations:null,average:null}});
    }
    const a=scorecard({...s,dailyScores:[close(first,'UNCONFIRMED'),two]});
    expect(a).toMatchObject({house:null,partial:true,daily:{preflight:null,average:null,operations:7.5}});
    expect(a.areas[3].score).toBeNull();
  });
  it('exempts zero promo obligations while retaining preflights, execution and debriefs',()=>{
    const s=sample();
    for(const d of s.days)Object.assign(d.activities![0],{done:0,required:0});
    const a=scorecard(s);
    expect(a.promotionExempt).toBe(true);
    expect(a.areas[3].score).toBeCloseTo(25/3,9);
    s.days[1].activities![0].required=null;
    expect(scorecard(s).house).toBeNull();
  });
  it('reconciles House point deductions with weights including daily exemptions, without adding the daily total',()=>{
    const s=sample();
    const one=s.dailyScores![0];
    one.items.find(i=>i.key==='handover')!.credit='NA';
    const a=scorecard(s);
    expect(a.areas[5].lost).toBeCloseTo(.75);
    expect(a.areas[5].losses).toEqual([{label:'inspections',points:.75}]);
    expect(a.areas[1].losses[0].label).toBe('closing');
    expect(a.areas[3].losses).toEqual([{label:'Preflights',points:.125}]);
    expect(a.areas[2].losses).toEqual([{label:'DOB capture',points:.1}]);
    for(const area of a.areas)expect(area.losses.reduce((sum,d)=>sum+d.points,0)).toBeCloseTo(area.lost!,10);
    expect(a.areas.reduce((sum,area)=>sum+area.lost!,0)).toBeCloseTo(10-a.house!,10);
    const missing=scorecard({...s,dailyScores:[]});
    expect(missing.areas[5]).toMatchObject({lost:null,losses:[],unconfirmed:['Daily checks']});
  });
  it('makes dated losses and partial coverage available in both report views',()=>{
    const s=sample();
    for(const detail of [true,false]){
      const render=(source:ScoreSource)=>renderToStaticMarkup(<ScoreReport source={source} file={null} detail={detail}/>);
      const html=render(s);
      for(const token of ['What cost points','of 10 lost','Preflights −0.13','Daily House Score','Operations · 20%','Points lost','preflight evidence','inspections evidence','25%','10%'])expect(html).toContain(token);
      const missing=render({...s,dailyScores:[]});
      expect(missing).toContain('Missing');
      expect(missing).toContain('House total unconfirmed');
      expect(missing).toContain('Incomplete');
      expect(missing).not.toContain('preflight evidence');
      expect(render(sample(shiftServiceDate(first,-2)))).toContain('Historical · 20% each');
    }
  });
});

function fixedDay(date:string,credits:Record<string,HouseScoreInput['credit']>={},formula:3|4=3){
  const rows:HouseScoreInput[]=[
    ...close(date).items,
    ...['walkthrough','morningHuddle','afternoonHuddle','housekeeping','maintenance','exceptions']
      .map(key=>({area:'Operations' as const,key,label:key,detail:key+' evidence',credit:1}))
  ];
  return houseDayScore(date,next(date)+'T12:59:59Z','CLOSED',rows.map(({key,area,label,detail})=>{
    const credit=credits[key]??1;
    const item:HouseScoreInput={key,area,label,detail,credit};
    if(typeof credit!=='number')return item;
    const missed=credit===1?0:1;
    if(key==='opening')item.units={missed:0,reminder:missed};
    if(key==='preflight'){item.preflightCount=1;item.units={missed,due:1};}
    if(key==='inspections')item.units={missed:Math.round(20*(1-credit))};
    if(key==='maintenance')item.units={missed:0,critical:missed};
    if(['birthday','followUp','execution'].includes(key))item.units={missed};
    return item;
  }),formula);
}

function occupancyReport(...readings:number[]){
  const s=sample();
  for(const d of s.days)d.dob!.captured=10;
  for(const row of s.weeklyReviews!)row.totalTenths=100;
  s.dailyScores=s.days.map(({date},i)=>fixedDay(date,{occupancy:houseOccupancyCredit(readings[i])},4));
  return s;
}

describe('Scorecard windows',()=>{
  it('shows the same 2.40% and 4.8 score in both views and keeps an explicit local override',()=>{
    const s=sample();
    s.independent.journey={from:first,through:s.to,guests:916,reached:22};
    for(const detail of [true,false]){
      const html=renderToStaticMarkup(<ScoreReport source={s} detail={detail} file={null}/>);
      expect(html).toMatch(/2.40% vs 5% goal[^<]*4.8/);
      const local=renderToStaticMarkup(<ScoreReport source={s} detail={detail} file={sample().independent}/>);
      expect(local).toMatch(/5.00% vs 5% goal[^<]*10.0/);
    }
  });
  it.each([8,14,15,31])('scores every table on its own dates across %i days',length=>{
    const s=sample('2026-03-01');
    s.days=Array.from({length},(_,i)=>({...s.days[0],date:shiftServiceDate(s.from,i),rooms:Array(7).fill(i<7?0:9999)}));
    s.to=s.days[length-1].date;
    s.today=next(s.to);
    s.dailyScores=[];
    const html=renderToStaticMarkup(<ScoreReport source={s} detail file={null}/>);
    const tables=html.split('aria-label="Daily bands"').slice(1).map(t=>t.split('</table>')[0]);
    expect(tables).toHaveLength(Math.ceil(length/7));
    expect(tables[0].match(/<td>0.0<\/td><\/tr>/g)).toHaveLength(7);
    for(const table of tables.slice(1))expect(table.match(/<td>10.0<\/td><\/tr>/g)).toHaveLength(7);
    expect(scorecard(s).roomScores[1]).toBeCloseTo(10*(length-7)/length);
  });
  it('matches saved shortfalls by date and keeps missing evidence local to its table',()=>{
    const s=occupancyReport(80,90);
    s.dailyScores!.reverse();
    s.days[0].rooms[2]=null;
    const early=roomResults(s.days.slice(0,1),s.dailyScores),late=roomResults(s.days.slice(1),s.dailyScores);
    expect(early.occupancy?.lost).toBe(1);
    expect(late.occupancy?.lost).toBe(0);
    expect(early.roomScores[2]).toBeNull();
    expect(late.roomScores[2]).toBe(10);
    expect(scorecard(s).roomScores[2]).toBeNull();
    expect(scorecard(s).daily?.occupancy?.lost).toBe(.5);
  });
});

describe('House occupancy shortfall at close',()=>{
  it('deducts one weekly point at 80% without regrading or counting an extra Rooms mark',()=>{
    const s=occupancyReport(80,80);
    s.days[0].rooms[0]=null;
    s.days[1].rooms[0]=0;
    const a=scorecard(s);
    expect(a).toMatchObject({house:9,subtotal:10,partial:false,daily:{occupancy:{lost:1,days:2,earlier:0}}});
    expect(a.roomScores[0]).toBeNull();
    expect(a.areas[0]).toMatchObject({score:10,lost:0,losses:[]});
    for(const d of s.days)d.rooms[1]=0;
    expect(scorecard(s).house).toBeCloseTo(9-2.5/7,10);
    expect(scorecard(occupancyReport(80.07,96)).house).toBeCloseTo(10-9.93/20,10);
    expect(scorecard(occupancyReport(100,90)).house).toBe(10);
  });
  it('keeps earlier bands only on earlier days and preserves fixed inspection losses',()=>{
    const s=occupancyReport(90,80);
    s.days[0].rooms[0]=75;
    s.dailyScores![0]=fixedDay(first,{inspections:.7});
    s.dailyScores![1]=fixedDay(s.to,{occupancy:houseOccupancyCredit(80),inspections:'NA',opening:14/15},4);
    const a=scorecard(s);
    expect(a.daily?.occupancy).toEqual({lost:.5,days:1,earlier:1});
    expect(a.areas[0].lost).toBeCloseTo(2.5/7/2,10);
    expect(a.areas[5].lost).toBeCloseTo(.3,10);
    expect(a.house).toBeCloseTo(10-.5-2.5/7/2-.3-.05,10);
  });
  it('never falls back to report occupancy for missing or restricted new evidence',()=>{
    for(const condition of ['unknown','missing','duplicate','invalid','restricted']){
      const s=occupancyReport(90,90);
      const day=s.dailyScores![0],item=day.items.find(i=>i.key==='occupancy')!;
      if(condition==='unknown')item.credit='UNCONFIRMED';
      if(condition==='missing')day.items=day.items.filter(i=>i!==item);
      if(condition==='duplicate')day.items.push(item);
      if(condition==='invalid')item.lost=NaN;
      if(condition==='restricted')day.items=day.items.filter(i=>i.area!=='Rooms');
      expect(scorecard(s)).toMatchObject({house:null,partial:true,daily:{occupancy:{lost:null}}});
    }
  });
  it('shows the 100 and 10 point scales, verifies inspection timing and floors House at zero',()=>{
    const s=occupancyReport(0,0);
    for(const d of s.days)d.rooms.fill(0);
    const a=scorecard(s);
    expect(a.house).toBe(0);
    expect(a.areas.every(area=>area.score!==null&&area.score>=0)).toBe(true);
    for(const detail of [true,false]){
      const html=renderToStaticMarkup(<ScoreReport source={s} detail={detail} file={null}/>);
      expect(html).toContain('House occupancy · ');
      expect(html).toContain('−9.00 pts');
      expect(html).toContain('−90.00 pts');
      expect(html).toContain('Score stops at zero');
      expect(html).toContain('Verify turnovers by 14:00');
      expect(html).toContain('07:00 close');
      expect(html).not.toContain('Average the seven scores');
    }
  });
});

describe('Saved House deductions in the weekly report',()=>{
  it('uses the exact saved losses once, excluding business measures that have closed sources',()=>{
    const s=sample();
    s.days=[s.days[0]];
    s.to=s.from;
    s.days[0].dob!.captured=10;
    s.weeklyReviews![0].totalTenths=100;
    const day=fixedDay(first,{occupancy:0,sales:0,dob:0,preflight:0,execution:0,birthday:0,followUp:0,
      opening:14/15,closing:10/11,inspections:.7,walkthrough:.5,maintenance:0});
    s.dailyScores=[day];
    const a=scorecard(s);
    const losses=day.items.filter(i=>!['occupancy','sales','dob'].includes(i.key));
    const cost=losses.reduce((sum,i)=>sum+i.lost,0)/10;
    expect(a.partial).toBe(false);
    expect(a.house).toBeCloseTo(10-cost,10);
    expect(a.areas[0].lost).toBe(0);
    expect(a.areas[1].losses.find(l=>l.label==='opening')?.points).toBeCloseTo(.1,10);
    expect(a.areas[2].losses.find(l=>l.label==='Birthday care')?.points).toBeCloseTo(.25,10);
    for(const area of a.areas)expect(area.losses.reduce((sum,l)=>sum+l.points,0)).toBeCloseTo(area.lost!,10);
    for(const detail of [false,true]){
      const html=renderToStaticMarkup(<ScoreReport source={s} detail={detail} file={null}/>);
      expect(html).toContain('Birthday care −0.25');
      expect(html).toContain('inspections carry 1');
      expect(html).toContain('Daily deductions are out of 100');
    }
  });
  it('averages each fixed Operations loss across its own eligible days and keeps earlier weights',()=>{
    const s=sample();
    s.dailyScores=[fixedDay(first,{inspections:.7,maintenance:0}),fixedDay(s.to,{inspections:'NA',maintenance:1})];
    const a=scorecard(s);
    expect(a.areas[5].losses.find(l=>l.label==='maintenance')?.points).toBeCloseTo(.125,10);
    expect(a.areas[5].losses.find(l=>l.label==='inspections')?.points).toBeCloseTo(.3,10);
    expect(a.areas[5].lost).toBeCloseTo(.425,10);
    s.dailyScores[1]=close(s.to);
    const mixed=scorecard(s);
    expect(mixed.areas[5].lost).toBeCloseTo((.55+.5)/2,10);
    expect(mixed.areas[5].losses.filter(l=>l.label==='inspections')).toHaveLength(1);
  });
  it('withholds unconfirmed, missing and restricted checks and never credits an empty Operations group',()=>{
    for(const reason of ['missing','restricted','unconfirmed','all exempt']){
      const s=sample();
      s.dailyScores=s.days.map(({date})=>fixedDay(date));
      for(const row of s.dailyScores){
        if(reason==='missing')row.items=row.items.filter(i=>i.key!=='exceptions');
        if(reason==='restricted')row.items=row.items.filter(i=>i.area!=='Operations');
        if(reason==='unconfirmed')row.items.find(i=>i.key==='inspections')!.credit='UNCONFIRMED';
        if(reason==='all exempt')for(const i of row.items)if(i.area==='Operations')i.credit='NA';
      }
      expect(scorecard(s)).toMatchObject({house:null,partial:true,daily:{operations:null,opsLosses:[]}});
    }
  });
});

it('counts one normal repair once in the saved day and averages it with historical repair costs',()=>{
  const s=sample();
  const prior=fixedDay(first,{maintenance:0},4);
  prior.items.find(row=>row.key==='maintenance')!.label='Urgent and critical repairs';
  const base=fixedDay(s.to,{},4);
  const recent=houseDayScore(s.to,base.asOf,'CLOSED',base.items.map(item=>item.key==='maintenance'?
    {...item,label:'Overdue repairs',credit:0,units:{normal:1,missed:0}}:item),4);
  s.dailyScores=[prior,recent];
  const ops=scorecard(s).areas[5];
  expect(ops.losses).toHaveLength(1);
  expect(ops.losses[0].label).toBe('Overdue repairs');
  expect(ops.losses[0].points).toBeCloseTo((2.5+.5)/2/10,10);
  expect(recent.items.find(item=>item.key==='maintenance')?.lost).toBe(.5);
});
