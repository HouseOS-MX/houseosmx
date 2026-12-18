import {describe,it,expect} from 'vitest';
import {BAR_REPORT_PROPERTY as propertyId,emptyBarDay} from '@/domain/bar-performance-report';
import {closedDates,readIndependent,reviewWeek,scorecard,scanRank,bandPoints,target,type ScoreSource,type ScoreDay} from '@/domain/house-scorecard';
import {activitiesOn,paidDrinks,roomValues} from '@/server/house-scorecard';

const from='2026-03-06',to='2026-03-12',today='2026-03-13',now=new Date('2026-03-13T16:00:00Z');
const independent={journey:{from:'2026-02-01',through:'2026-02-28',guests:40,reached:2},social:[
  {date:'2026-01-02',house:50,peers:[50,40,30,20,10,null,null,null,null]},
  {date:'2026-01-03',house:40,peers:[60,40,30,20,10,5,5,5,5]}
]};
function fixture():ScoreSource{
  const days:ScoreDay[]=closedDates(from,to,now).map((date,i)=>({
    date,rooms:[91,91,301,301,91,1501,1401],net:i<3?target:target-1,entries:i%2?90:89,drinks:100,
    dob:{captured:8,guests:10,partial:false},unlinkedShifts:null,closing:null,
    activities:[{title:'Sample',filed:true,done:2,required:4,revenue:null,participants:null}]
  }));
  return {propertyId,from,to,today,created:now.toISOString(),rating:null,complaints:null,days,independent};
}
describe('House Scorecard',()=>{
  it('uses the most recent Thursday and the CDMX 07:00 service boundary',()=>{
    expect(reviewWeek(to)).toEqual({from,to});expect(reviewWeek(today)).toEqual({from,to});
    expect(reviewWeek('2027-01-01')).toEqual({from:'2026-12-25',to:'2026-12-31'});
    expect(closedDates(from,to,new Date('2026-03-13T12:59:59Z'))).toHaveLength(6);
    expect(closedDates(from,to,new Date('2026-03-13T13:00:00Z'))).toHaveLength(7);
    expect(()=>closedDates(to,from,now)).toThrow();
    expect(()=>closedDates('2026-01-01',to,now)).toThrow();
    expect(()=>closedDates(from,'2026-03-14',now)).toThrow();
  });
  it('gives each area 20% without rounding intermediate marks or counting complaints and rating',()=>{
    const s=fixture(),a=scorecard(s);
    expect(a.game).toBe(5);expect(a.sales).toBeCloseTo(30/7);
    expect(a.areas.map(x=>x.score)).toEqual([10,(30/7+5)/2,6.5,7.5,5]);
    expect(a.house).toBeCloseTo((10+(30/7+5)/2+6.5+7.5+5)/5,9);
    expect(scorecard({...s,complaints:{count:11,open:11,unplaced:0},rating:{date:from,rating:1,freshness:'AGING'}}).house).toBe(a.house);
    expect(scorecard(s,{journey:{...independent.journey,reached:5},social:null}).journeys).toBe(10);
    expect(scorecard(s,{journey:null,social:null}).house).toBeNull();
  });
  it('scores per missed night by quantity only, including 90%, without capping raw entries',()=>{
    const s=fixture();
    Object.assign(s.days[3],{entries:1100,drinks:1000,net:1});
    expect(scorecard(s).game).toBe(5);
    s.days[3].entries=0;expect(scorecard(s).game).toBe(2.5);
    s.days[3].drinks=0;expect(scorecard(s)).toMatchObject({game:null,covered:3,partial:true});
    s.days[3].drinks=100;s.days[3].entries=null;expect(scorecard(s).game).toBeNull();
    s.days[3].entries=90;s.days[1].net=null;expect(scorecard(s).game).toBeNull();
    s.days.forEach(d=>{d.net=target;d.entries=null;d.drinks=null});
    expect(scorecard(s)).toMatchObject({game:10,sales:10,misses:0});
    s.days[0].net=null;expect(scorecard(s).game).toBeNull();
    s.days=[];expect(scorecard(s)).toMatchObject({game:null,house:null,partial:true});
  });
  it('marks incomplete DOB and omitted days and never assumes activity from missing evidence',()=>{
    const s=fixture();s.days.pop();s.days[0].dob!.partial=true;
    s.days.forEach(d=>d.activities=[]);
    const a=scorecard(s);expect(a.open).toEqual([to]);expect(a.areas[2].partial).toBe(true);
    expect(a.debrief).toBeNull();expect(a.house).toBeNull();
    expect([79,80,90,91,null].map(v=>bandPoints(v,0))).toEqual([0,5,5,10,null]);
  });
  it('binds both independent windows, includes tied leads and rejects malformed or cross-property inputs',()=>{
    const v={version:1,propertyId,...independent};
    expect(readIndependent(v,today)).toEqual(independent);
    expect(scanRank(v.social[0])).toMatchObject({rank:1,tie:true,reported:6});
    expect(scanRank({...v.social[0],peers:Array(9).fill(null)}).rank).toBeNull();
    for(const delta of [{propertyId:'other'},{journey:{...v.journey,uniqueCdmx:50}},{journey:{...v.journey,reached:42}},
      {journey:{...v.journey,through:today}},{social:[v.social[1],v.social[1]]},{social:[{...v.social[0],peers:[50]}]}])
      expect(()=>readIndependent({...v,...delta},today)).toThrow();
  });
  it('only counts paid drink products, excludes free products and food, and requires complete item evidence',()=>{
    const d=emptyBarDay(from);d.net=12;
    d.hours.forEach(h=>{h.net=0;h.products=[]});
    const p={name:'Sample',category:'Beer-wine',units:3,net:10,zeroUnits:1};
    Object.assign(d.hours[0],{net:12,products:[p,{...p,category:'Soft drinks'},{...p,category:'Food'}]});
    expect(paidDrinks(d)).toBe(4);
    d.hours[23].products=null;expect(paidDrinks(d)).toBeNull();
  });
  it('uses published occurrences, preserves roster exceptions and counts only required promotion work',()=>{
    const e={id:'a',title:'Published event',type:'EVENT',date:from,status:'PUBLISHED'};
    const w={id:'1',task:'Promote event',status:'DONE'};
    const t={calendarEvents:[e,{...e,id:'b',status:'DRAFT'},{...e,id:'c',recurrenceArchived:true}],
      scheduleAssignments:[{date:from,function:'Activities',activityId:'other',status:'PUBLISHED'}],
      eventPlans:[{eventId:'a',departmentWork:[w,{...w,id:'2',executionRequired:false},{...w,id:'3',task:'Set up'}],debrief:{worked:'Yes'}}]};
    expect(activitiesOn(from,t)).toMatchObject({activities:[{title:e.title,done:1,required:1,filed:true}],unlinkedShifts:1});
    expect(activitiesOn(to,t).activities).toEqual([]);
    expect(activitiesOn(from,null).activities).toBeNull();
  });
  it('checks original date, closed evidence, currency, scope and both source clocks',()=>{
    const key='accommodation-report-v2-'+from+'-'+from;
    const sync={domain:key,scope:'canonical:'+propertyId+':'+key,source:'CLOUDBEDS_FILTERED_REPORT_110',serviceDate:from,syncedAt:now.toISOString()};
    const data={propertyId,startDate:from,endDate:from,reportId:110,schemaVersion:2,currency:'MXN',serviceState:'CLOSED',completeness:'COMPLETE',freshness:'CURRENT',
      asOf:now.toISOString(),dorm:{occupancyPct:89,abr:520,sourceCapacity:10,revenue:4500},private:{occupancyPct:90,adr:2000,revenue:4000,sourceCapacity:2}};
    const values=()=>roomValues(from,new Map([[key,{sync,data}]]) as never,now);
    expect(values()).toEqual([null,89,520,450,90,2000,2000]);
    for(const change of [{propertyId:'other'},{currency:'USD'},{serviceState:'OPEN'},{asOf:from},{startDate:to}]){
      const original={...data};Object.assign(data,change);expect(values().every(v=>v===null)).toBe(true);Object.assign(data,original);
    }
    sync.syncedAt=from;expect(values()[1]).toBeNull();
  });
});
