import {vi,it,expect,beforeEach} from 'vitest';
import {GUEST_JOURNEYS_DOMAIN,GUEST_JOURNEYS_SOURCE} from '@/domain/guest-journeys';
import {BAR_REPORT_PROPERTY as propertyId} from '@/domain/bar-performance-access';
const f=vi.hoisted(()=>({doc:vi.fn(),fields:vi.fn(),batch:vi.fn(),rooms:vi.fn(),archive:vi.fn(),dob:vi.fn(),games:vi.fn(),reputation:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocumentRaw:f.doc,readSharedDocumentFields:f.fields,readSharedDocumentFieldsMany:f.batch}));
vi.mock('@/server/canonical-data',()=>({readCanonicalDataMany:f.rooms}));
vi.mock('@/server/parrot-history-read',()=>({getArchivedParrotDays:f.archive}));
vi.mock('@/server/bar-performance-game',()=>({savedBarGame:f.games}));
vi.mock('@/server/daily-dob',()=>({readDailyDob:f.dob}));
vi.mock('@/server/hostelworld-reputation',()=>({readHostelworldReputation:f.reputation}));
vi.mock('@/server/three-s-read',()=>({readStaffGuestSignals:async()=>({sourceStatus:'CURRENT',attention:0,items:[]})}));
vi.mock('@/server/parrot-live-population',()=>({parrotLiveScope:(d:string)=>d,readParrotLivePopulation:vi.fn()}));
const rights={manager:true,notes:false,schedule:false,inspections:false,briefs:false};
import {readScorecard,scoreReferenceScope,scoreReviewsScope,roomValues} from '@/server/house-scorecard';
import {shiftSummary} from '@/server/house-scorecard-operations';
import {compareRooms} from '@/app/tools/reports/house-scorecard/analysis';
import {scorecard,readIndependent} from '@/domain/house-scorecard';
const date='2026-03-06',next='2026-03-07',now=new Date('2026-03-07T16:00:00Z');
const at=now.toISOString(),closing='house-manager-day:'+propertyId+':'+date;
const dailyKey='financial-daily-'+date;
const retained={
  sync:{domain:dailyKey,serviceDate:date,scope:'canonical:'+propertyId+':'+dailyKey,source:'CLOUDBEDS_DAILY_FINANCIAL+PARROT_POS',syncedAt:at},
  data:{date,property:{id:propertyId},asOf:at,schemaVersion:1,currency:'MXN',completeness:'COMPLETE',sources:{cloudbeds:{status:'LIVE'}},rooms:{occupancyPct:85}}
};
it('only recovers closed same-property occupancy and prefers a confirmed primary reading including zero',()=>{
  const pct=(data={},sync={})=>roomValues(date,new Map([[dailyKey,{data:{...retained.data,...data},sync:{...retained.sync,...sync}}]]) as never,now)[0];
  expect(pct()).toBe(85);
  for(const data of [{date:next},{property:{id:'other'}},{schemaVersion:2},{currency:'USD'},{completeness:'PARTIAL'},{sources:{cloudbeds:{status:'UNAVAILABLE'}}},
    {asOf:date},{asOf:'2027-01-01'},{rooms:{occupancyPct:101}},{rooms:{occupancyPct:-1}},{rooms:{occupancyPct:null}}])expect(pct(data)).toBeNull();
  for(const sync of [{syncedAt:date},{syncedAt:'2027-01-01'},{serviceDate:next},{scope:'other'},{domain:'other'},{source:'other'}])expect(pct({},sync)).toBeNull();
  const key='reporting-'+date;
  const primary={sync:{...retained.sync,domain:key,scope:'canonical:'+propertyId+':'+key,source:'CLOUDBEDS_REPORTING'},
    data:{date,source:'CLOUDBEDS_DAILY_FINANCIAL',status:'LIVE',today:{occupancyPct:0}}};
  expect(roomValues(date,new Map<string,unknown>([[key,primary],[dailyKey,retained]]) as never,now)[0]).toBe(0);
});
it('requests missing dates in separate bounded batches and never sends financial details to the browser',async()=>{
  f.rooms.mockImplementation(async(keys:string[])=>keys.includes(dailyKey)?new Map([[dailyKey,retained]]):new Map());
  const result=await readScorecard(date,date,rights,now);
  expect(result.days[0].rooms[0]).toBe(85);
  expect(JSON.stringify(result)).not.toContain('CLOUDBEDS_DAILY_FINANCIAL+PARROT_POS');
  expect(f.rooms).toHaveBeenCalledWith([dailyKey],propertyId);
  f.rooms.mockClear();
  await readScorecard('2026-02-04',date,rights,now);
  expect(f.rooms.mock.calls.map(([keys])=>keys.length).sort()).toEqual([1,31,31,62,62]);
});
const archive=(d:string,hour:string)=>({date:d,revenue:5000,orders:1,lastSyncAt:at,itemDetail:{
  orders:[{uuid:d,createdAt:d+'T'+hour+':00:00-06:00',storeUuid:'fff7b098-dea1-435b-9e98-0fbe4ca677df',status:'FINISHED',total:5000}],
  items:[{itemStatus:'ACTIVE',itemName:'Sample',categoryName:'Shots',quantity:50,total:5000,currencyCode:'MXN',orderUuid:d}]
}});
beforeEach(()=>{
  vi.resetAllMocks();
  f.archive.mockResolvedValue(new Map([[date,archive(date,'22')],[next,archive(next,'02')]]));
  f.games.mockResolvedValue([{date,taps:90}]);
  f.rooms.mockImplementation(async(keys:string[])=>keys.includes(GUEST_JOURNEYS_DOMAIN)?new Map([[GUEST_JOURNEYS_DOMAIN,{
    sync:{source:GUEST_JOURNEYS_SOURCE},data:{from:'2026-02-05',through:date,uniqueCdmx:916,reachedPuebla:22,privateNotes:'private'}
  }]]):new Map());
  f.dob.mockResolvedValue([{date,observedAt:at,guests:10,captured:9,partial:true,privateNotes:'private'}]);
  f.fields.mockImplementation(async(scope:string)=>({scope,state:scope==='tools'?{calendarEvents:[],eventPlans:[],scheduleAssignments:[]}:{
    guestCases:['Complaint','Request','Staff interaction'].map(category=>({id:category,category,time:next+'T02:00:00Z',guest:'private',status:'OPEN',detail:'private'}))
  }}));
  f.batch.mockResolvedValue(new Map([[closing,{state:{closing:'private'}}]]));
  f.reputation.mockResolvedValue({latest:{propertyId,rating:9,observedDate:date,actorName:'private'},freshness:'CURRENT'});
  f.doc.mockImplementation(async(scope:string)=>scope===scoreReviewsScope?
    {scope,state:{version:1,propertyId,through:date,days:[{date,count:2,totalTenths:171}]}}:
    {scope:scoreReferenceScope,state:{version:1,propertyId,journey:{from:date,through:date,guests:20,reached:1},social:null}});
});
it('assembles the two overnight halves once, limits operational reads, and projects counts without private notes',async()=>{
  const s=await readScorecard(date,date,rights,now);
  expect(f.archive).toHaveBeenCalledWith(date,next,true);expect(f.archive).toHaveBeenCalledTimes(2);
  expect(f.archive).toHaveBeenCalledWith('2026-02-27','2026-02-28',true);expect(s.previous?.[0].date).toBe('2026-02-27');
  expect(s.days[0]).toMatchObject({net:10000,drinks:100,entries:90,closing:true,dob:{captured:9,guests:10,partial:true}});
  expect(s.complaints).toEqual({count:1,open:1,unplaced:0,otherOpen:1,openDates:[date]});expect(s.rating?.rating).toBe(9);
  expect(s.weeklyReviews).toEqual([{date,count:2,totalTenths:171}]);
  expect(f.rooms).toHaveBeenCalledWith([GUEST_JOURNEYS_DOMAIN],propertyId);
  expect(s.independent.journey).toEqual({from:'2026-02-05',through:date,guests:916,reached:22});
  expect(scorecard(s)).toMatchObject({game:10,sales:0,partial:true,house:null});
  expect(scorecard(s).journeys?.toFixed(1)).toBe('4.8');
  expect(JSON.stringify(s)).not.toContain('private');
  expect(f.fields).toHaveBeenCalledWith('house',['guestCases']);
  expect(f.batch).toHaveBeenCalledWith([closing],expect.arrayContaining(['closing','afternoon-huddle-1','handover-1','bar-activity-1']));
});
it('keeps the rolling cohort independent of the Social Rank file',async()=>{
  f.doc.mockRejectedValue(Error('unavailable'));
  const s=await readScorecard(date,date,rights,now);
  expect(s.independent).toMatchObject({social:null,journey:{guests:916,reached:22}});
});
it('does not silently substitute the old reference cohort for missing or invalid journey data',async()=>{
  const data={from:'2026-02-05',through:date,uniqueCdmx:916,reachedPuebla:22};
  const sync={source:GUEST_JOURNEYS_SOURCE};
  for(const entry of [null,{sync:{source:'other'},data},{sync,data:{...data,reachedPuebla:999}},{sync,data:{...data,through:next}}]){
    f.rooms.mockResolvedValue(entry?new Map([[GUEST_JOURNEYS_DOMAIN,entry]]):new Map());
    const s=await readScorecard(date,date,rights,now);
    expect(s.independent.journey).toBeNull();
    expect(scorecard(s).journeys).toBeNull();
  }
});
it('isolates unavailable sources and never reads the manager field without permission',async()=>{
  f.archive.mockRejectedValue(Error('private'));f.doc.mockRejectedValue(Error('private'));f.rooms.mockRejectedValue(Error('private'));
  const s=await readScorecard(date,date,{...rights,manager:false},now);
  expect(f.batch).not.toHaveBeenCalled();expect(s.days[0].net).toBeNull();expect(s.days[0].entries).toBe(90);
  expect(s.days[0].closing).toBeNull();expect(s.independent.journey).toBeNull();expect(s.rating?.rating).toBe(9);
});
it('requires both note and manager access to include closing text',async()=>{
  const s=await readScorecard(date,date,{...rights,notes:true},now);
  expect(s.operations?.[0].checks?.note).toBe('private');
  expect(s.operations?.[0].staff).toBeNull();
  expect(f.fields).toHaveBeenCalledWith('tools',['calendarEvents','eventPlans']);
  const denied=await readScorecard(date,date,{...rights,notes:true,manager:false},now);
  expect(JSON.stringify(denied)).not.toContain('private');
});
it('keeps open day context apart from closed scores and prior results',async()=>{
  const s=await readScorecard(next,next,rights,now);
  expect(s.days).toEqual([]);expect(s.complaints?.count).toBe(0);
  expect(s.pending?.[0].date).toBe(next);expect(scorecard(s).house).toBeNull();
  expect(f.dob).toHaveBeenCalledWith([next],propertyId,next);
  expect(f.fields).toHaveBeenCalledWith('house',['guestCases']);
  expect(f.rooms.mock.calls).toEqual([[[GUEST_JOURNEYS_DOMAIN],propertyId]]);
  for(const fn of [f.games,f.archive])expect(fn).not.toHaveBeenCalled();
});
it('separates the published activity and the roster, and includes only the named published management and closing roles',async()=>{
  const base={date,status:'PUBLISHED',person:'Avery',function:'Management',position:'House responsible · Sunday'};
  const tools={calendarEvents:[{type:'ACTIVITY',status:'PUBLISHED',date,id:'event',title:'Published activity'}],eventPlans:[],
    scheduleAssignments:[base,{...base,status:'DRAFT',person:'Draft'},{...base,date:next,person:'Later'},
      {...base,function:'Activities',position:'Karaoke',activityId:'different'},
      {...base,function:'Bar',person:'Jo',position:'Bar Closing'},
      {...base,function:'Bar',person:'Other',position:'Bar late support'}]};
  expect(shiftSummary(date,tools)).toMatchObject({managers:['Avery'],closers:['Jo'],shifts:4,unlinked:1,activityLabels:['Karaoke']});
  f.fields.mockImplementation(async(scope:string)=>({scope,state:scope==='tools'?tools:{guestCases:[]}}));
  const result=await readScorecard(date,date,{...rights,schedule:true},now);
  expect(result.operations?.[0].staff?.managers).toEqual(['Avery']);
  expect(result.days[0].activities?.map(e=>e.title)).toEqual(['Published activity']);
  expect(result.days[0].unlinkedShifts).toBe(1);
  expect((await readScorecard(date,date,rights,now)).operations?.[0].staff).toBeNull();
});
it('uses weighted capacity, sold units and matched guests in each comparison period',()=>{
  const day=(sold:number,capacity:number,revenue:number,captured:number)=>({
    date,rooms:[80],net:1,privateStay:{sold,cents:revenue*100},mix:[{sold,capacity,revenue},{sold,capacity,revenue}],dob:{guests:capacity,captured,partial:false}
  });
  const a=compareRooms([day(1,2,300,1),day(7,8,1400,6)]);
  expect(a.values).toEqual([80,80,8,212.5,170,80,8,212.5,170,170]);expect(a.dob).toBe(70);
  expect(compareRooms([day(1,2,300,1),{...day(7,8,1400,6),mix:undefined}]).dorm.rate).toBeNull();
});
it('keeps an open social badge informational and drops it on reopening the file tomorrow',()=>{
  const row={date,house:40,peers:Array(9).fill(60)};
  const value={version:1,propertyId,journey:null,social:[row],openBadge:{...row,date:next,house:80}};
  expect(readIndependent(value,next).openBadge?.house).toBe(80);
  expect(readIndependent(value,'2026-03-08')).toEqual({journey:null,social:[row]});
  expect(()=>readIndependent({...value,openBadge:{...row,date:'2099-12-01'}},next)).toThrow();
});
