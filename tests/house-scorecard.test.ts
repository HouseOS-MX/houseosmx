import {describe,it,expect} from 'vitest';
import {BAR_REPORT_PROPERTY as propertyId,emptyBarDay} from '@/domain/bar-performance-report';
import {closedDates,readWeeklyReviews,readIndependent,reviewWeek,scorecard,scanRank,bandPoints,type ScoreSource,type ScoreDay} from '@/domain/house-scorecard';
import {activitiesOn,paidDrinks,roomValues} from '@/server/house-scorecard';
import {overnightSales,readOvernightSales} from '@/server/bar-overnight-sales';
import {archivedBarReportDay} from '@/server/bar-performance-report';
import type {ArchivedParrotDay} from '@/server/parrot-history-read';

const target=17_000; // Historical March fixture.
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
  return {propertyId,from,to,today,created:now.toISOString(),rating:null,complaints:null,days,independent,weeklyReviews:days.map(({date},i)=>({date,count:[2,1][i]??0,totalTenths:[140,100][i]??0}))};
}
describe('House Scorecard',()=>{
  it('withholds private, Rooms and House scores instead of grading only one priced night',()=>{
    const s=fixture();
    for(const d of s.days.slice(1)){d.rooms[5]=null;d.rooms[6]=null;}
    const a=scorecard(s);
    expect(a.roomScores.slice(5)).toEqual([null,null]);
    expect(a.areas[0]).toMatchObject({score:null,partial:true});
    expect(a.house).toBeNull();
    expect(a.areas[1].score).not.toBeNull();
  });
  it('excludes confirmed zero sales from ADR while counting zero RevPAR',()=>{
    const s=fixture(),d=s.days[0];
    d.rooms[5]=null;d.rooms[6]=0;
    d.privateStay={sold:0,cents:0};
    d.mix=[{sold:108,capacity:108,revenue:30000},{sold:0,capacity:6,revenue:0}];
    const a=scorecard(s);
    expect(a.roomScores[5]).toBe(10);
    expect(a.roomScores[6]).toBeCloseTo(10*(s.days.length-1)/s.days.length);
    expect(a.areas[0].partial).toBe(false);
  });
  it('uses the goal of each service night across a Friday–Thursday policy change',async()=>{
    const {review}=await import('@/app/tools/reports/house-scorecard/analysis');
    const s=fixture();
    s.from='2026-12-18';s.to='2026-12-24';s.today='2026-12-25';
    const dates=closedDates(s.from,s.to,new Date('2026-12-25T18:00:00Z'));
    s.days.forEach((d,i)=>{d.date=dates[i];d.net=[17000,17000,17000,15000,15000,17999,24000][i]});
    const result=review(s,null);
    expect(result.goal).toBe(123000);
    expect(result.misses.map(d=>d.date)).toEqual(['2026-12-23']);
    expect(result.a.met).toBe(6);
    s.days.pop();
    expect(review(s,null).goal).toBe(123000);
  });
  it('keeps reporting, service evidence and missing service sources outside all five scores',()=>{
    const s=fixture(),before=scorecard(s);
    expect(before.house).not.toBeNull();
    s.complaints={count:42,open:42,unplaced:0};
    s.experience={inspections:{met:0,total:10,dates:[from]},cases:{reopened:9,recovery:{met:0,total:20},followUp:null},birthdays:null};
    expect(scorecard(s)).toEqual(before);
  });
  it('scores paid overnight products once before and after archive, excluding free drinks and food',()=>{
    const order=(uuid:string,date:string,time:string,total:number)=>({uuid,status:'FINISHED',storeUuid:'fff7b098-dea1-435b-9e98-0fbe4ca677df',createdAt:date+'T'+time+'-06:00',total});
    const line=(orderUuid:string,quantity:number,total:number,categoryName='Beer-wine')=>({orderUuid,itemStatus:'ACTIVE',currencyCode:'MXN',itemName:'Sample',categoryName,quantity,total});
    const early={orders:[order('free',today,'00:00:00',0),order('night',today,'06:59:59',12),order('other',today,'07:00:00',21)],
      items:[line('free',2,0),line('night',1,5),line('night',1,0),line('night',1,7,'Food'),line('other',3,21),{...line('night',3,0),itemStatus:'VOIDED'}]};
    const day={orders:[order('evening',to,'20:30:00',45)],items:[line('evening',9,45)]};
    const archive=(itemDetail:typeof day):ArchivedParrotDay=>({
      date:itemDetail.orders[0].createdAt.slice(0,10),itemDetail,orders:itemDetail.orders.length,lastSyncAt:now.toISOString(),
      revenue:itemDetail.orders.reduce((sum,o)=>sum+o.total,0),grossSales:0,discounts:0,itemsSold:0,averageOrder:0,
      customers:0,orderRows:itemDetail.orders.length,itemRows:itemDetail.items.length,hourlyRevenue:[],revenueThrough:()=>0
    });
    const saved=overnightSales(today,now.toISOString(),early,true)!;
    expect(JSON.stringify(saved)).not.toContain('orderUuid');
    const read=(receipt:unknown)=>archivedBarReportDay(to,new Map([[to,archive(day)]]),undefined,undefined,readOvernightSales(receipt,today));
    const report=read(JSON.parse(JSON.stringify(saved)));
    expect(report.hours[17]).toMatchObject({hour:0,units:2,zeroUnits:2});
    expect(report.hours[18]).toMatchObject({hour:1,units:0,products:[]});
    expect(report.hours[23]).toMatchObject({hour:6,units:3,zeroUnits:1});
    expect(paidDrinks(report)).toBe(10);
    const s=fixture(),last=s.days.at(-1)!;
    Object.assign(last,{net:report.net,drinks:paidDrinks(report),entries:9});
    expect(scorecard(s).house).not.toBeNull();
    expect(scorecard(s).areas[1].score).not.toBeNull();
    const final=archivedBarReportDay(to,new Map([[to,archive(day)],[today,archive(early)]]));
    expect(paidDrinks(final)).toBe(paidDrinks(report));
    const invalid=structuredClone(saved);invalid.hours[6].products![0].zeroUnits=99;
    expect(paidDrinks(read(invalid))).toBeNull();
    early.items[1].total=NaN;
    expect(paidDrinks(read(overnightSales(today,now.toISOString(),early,true)))).toBeNull();
    early.items=early.items.filter(i=>i.orderUuid==='free');
    early.orders=early.orders.slice(0,1);
    expect(paidDrinks(read(overnightSales(today,now.toISOString(),early,true)))).toBe(9);
  });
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
    expect(a.areas.map(x=>x.score)).toEqual([10,(30/7+5)/2,9,7.5,6.5]);
    expect(a.house).toBeCloseTo((10+(30/7+5)/2+9+7.5+6.5)/5,9);
    expect(scorecard({...s,complaints:{count:11,open:11,unplaced:0},rating:{date:from,rating:1,freshness:'AGING'}}).house).toBe(a.house);
    expect(scorecard(s,{journey:{...independent.journey,reached:5},social:null}).journeys).toBe(10);
    expect(scorecard(s,{journey:null,social:null}).house).toBeNull();
  });
  it('uses the 5% goal and equally weights density and the review-level mean for the selected closed dates',()=>{
    const s=fixture();
    s.weeklyReviews!.push({date:'2026-01-02',count:5,totalTenths:500});
    expect(scorecard(s)).toMatchObject({journeys:10,rank:5,reviewCount:3,reviewAverage:8,socialScore:6.5});
    expect(scorecard(s,{...independent,journey:{...independent.journey,reached:1}}).journeys).toBe(5);
    expect(scorecard({...s,weeklyReviews:s.weeklyReviews!.slice(1)})).toMatchObject({reviewCount:null,socialScore:null,house:null});
    expect(scorecard({...s,weeklyReviews:s.weeklyReviews!.map(d=>({...d,count:0,totalTenths:0}))}))
      .toMatchObject({reviewCount:0,reviewAverage:null,socialScore:null,house:null});
  });
  it('rejects invalid totals, nonconsecutive dates, extra data, open days and other properties',()=>{
    const days=fixture().weeklyReviews!.slice(0,2),v={version:1,propertyId,through:days[1].date,days};
    const ratings={...days[0],scoresTenths:[70,70]};
    expect(readWeeklyReviews({...v,days:[ratings,days[1]]},today)?.[0]).toEqual(ratings);
    for(const scoresTenths of [[70],[101,39],[70,71],[70.5,69.5],['70',70],null])
      expect(readWeeklyReviews({...v,days:[{...ratings,scoresTenths},days[1]]},today)).toBeNull();
    expect(readWeeklyReviews({...v,days:[{...ratings,name:'no'},days[1]]},today)).toBeNull();
    expect(readWeeklyReviews(v,today)).toEqual(days);
    for(const delta of [{propertyId:'other'},{through:today},{days:[days[1],days[1]]},{days:[{...days[1],name:'hidden'}]},
      {days:[{...days[1],count:0}]},{days:[{...days[1],totalTenths:1.5}]}])
      expect(readWeeklyReviews({...v,...delta},today)).toBeNull();
  });
  it('keeps selected reviews independent of badge windows, open dates and local previews',()=>{
    const s=fixture();
    const single={...s,from:s.days[1].date,to:s.days[1].date,days:s.days.slice(1,2)};
    expect(scorecard(single)).toMatchObject({reviewCount:1,reviewAverage:10,socialScore:7.5});
    expect(scorecard(single,{journey:null,social:null})).toMatchObject({reviewCount:1,reviewAverage:10,socialScore:null});
    expect(scorecard({...s,days:s.days.slice(0,1)})).toMatchObject({reviewCount:2,reviewAverage:7});
    const rows=scorecard({...s,weeklyReviews:s.weeklyReviews!.slice(1)}).reviewDays;
    expect(rows[0]).toEqual({date:from,count:null,average:null});
    expect(rows[2]).toEqual({date:s.days[2].date,count:0,average:null});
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
    expect([79,80,90,91,null].map(v=>bandPoints(v,0,from))).toEqual([0,5,5,10,null]);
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
    expect(values()).toEqual([null,89,520,450,90,null,null]);
    expect(roomValues(from,new Map([[key,{sync,data}]]) as never,now,{sold:2,cents:360000})).toEqual([null,89,520,450,90,1800,1800]);
    for(const change of [{propertyId:'other'},{currency:'USD'},{serviceState:'OPEN'},{asOf:from},{startDate:to}]){
      const original={...data};Object.assign(data,change);expect(values().every(v=>v===null)).toBe(true);Object.assign(data,original);
    }
    sync.syncedAt=from;expect(values()[1]).toBeNull();
  });
});
