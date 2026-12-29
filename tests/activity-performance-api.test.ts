import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {briefingKey} from '@/domain/event-board';
import {programmingCheckKeys,programmingScope} from '@/domain/frontdesk-programming';
import type {ArchivedParrotDay} from '@/server/parrot-history-read';

const deps=vi.hoisted(()=>({
 session:vi.fn(),profile:vi.fn(),tools:vi.fn(),briefs:vi.fn(),archive:vi.fn(),write:vi.fn(),
}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'private-session'})})}));
vi.mock('@/server/house-store',()=>({
 sessionUser:deps.session,readSharedDocumentFields:deps.tools,readSharedDocumentFieldsMany:deps.briefs,getSharedDocumentsRaw:deps.briefs,
 saveSharedDocument:deps.write,commitEventBoard:deps.write,
}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:deps.profile}));
vi.mock('@/server/parrot-history-read',()=>({getArchivedParrotDays:deps.archive}));
import {GET} from '@/app/api/reports/activity-performance/route';

const property='8335835769864192',date='2026-12-03',scope=programmingScope(date);
const rights=['TOOLS_REPORTS','REPORT_EVENT_VIEW','REPORT_FINANCE_VIEW'];
const profile={id:'private-profile',mode:'USER',label:'Synthetic role',properties:[property],permissions:rights};
const store='fff7b098-dea1-435b-9e98-0fbe4ca677df';
const get=(query='range=month&date=2026-12-01')=>GET(new Request('https://houseos.invalid/api/reports/activity-performance?'+query));
const activity={
 id:'private-event',title:'Karaoke',type:'ACTIVITY',status:'PUBLISHED',date,start:'19:30',end:'21:00',
 location:'private-room',owner:'private-owner',guestFacing:true,
 recurrenceSeriesId:'private-series',recurrenceDate:'2026-12-04',recurrenceOverride:true,
};
const noGo={...activity,id:'private-no-go',title:'Trivia',type:'EVENT',start:'21:00',end:'22:00',recurrenceSeriesId:undefined};
function archive(currencyCode='MXN',storeUuid=store):ArchivedParrotDay{
 const order=(uuid:string,time:string,total:number,status='FINISHED')=>({
  uuid,storeUuid,status,createdAt:date+'T'+time+'-06:00',finishedAt:date+'T21:40:00-06:00',total,totalPrice:total+5,totalDiscounts:5,
 });
 const orders=[
  order('private-before','19:29:59',300),order('private-first','19:30:00',42.5),
  order('private-cancelled','20:00:00',700,'CANCELLED'),order('private-last','20:59:59',77.5),
  order('private-end','21:00:00',500),
 ];
 const items=orders.filter(o=>o.status==='FINISHED').map(o=>({
  uuid:o.uuid+'-item',orderUuid:o.uuid,itemStatus:'ACTIVE',quantity:1,currencyCode,total:o.total,
 }));
 return {date,revenue:920,grossSales:940,discounts:20,orders:4,itemsSold:4,averageOrder:230,
  customers:4,orderRows:4,itemRows:4,lastSyncAt:'2026-12-04T07:00:00Z',hourlyRevenue:[],revenueThrough:()=>920,
  itemDetail:{orders,items}};
}
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2027-01-03T18:00:00Z'));
 vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);
 vi.resetAllMocks();
 deps.session.mockResolvedValue({id:'private-user'});
 deps.profile.mockResolvedValue(profile);
 deps.tools.mockResolvedValue({scope:'tools',revision:4,state:{calendarEvents:[activity,noGo]}});
 deps.briefs.mockResolvedValue(new Map([[scope,{scope,revision:1,state:{[briefingKey]:{
  [noGo.id]:{decision:{value:'NO GO',by:'private-lead',at:'2026-12-04T02:00:00Z',note:'private-reason'}},
 }}}]]));
 deps.archive.mockResolvedValue(new Map([[date,archive()]]));
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();expect(deps.write).not.toHaveBeenCalled()});
function expectNoReads(){
 expect(deps.tools).not.toHaveBeenCalled();expect(deps.briefs).not.toHaveBeenCalled();expect(deps.archive).not.toHaveBeenCalled();
}
describe('Activity Performance report',()=>{
 it('requires a current session before reading activity or financial data',async()=>{
  deps.session.mockResolvedValue(null);
  expect((await get()).status).toBe(401);expectNoReads();
 });
 it.each(rights)('requires %s before reading either source',async right=>{
  deps.profile.mockResolvedValue({...profile,permissions:rights.filter(p=>p!==right)});
  expect((await get()).status).toBe(403);expectNoReads();
 });
 it('requires access to this property',async()=>{
  deps.profile.mockResolvedValue({...profile,properties:['elsewhere']});
  expect((await get()).status).toBe(403);expectNoReads();
 });
 it.each(['range=year&date=2026-12-01','range=month&date=2026-02-30','range=week&date=bad','range=month&date=2026-12-01&range=week','range=week&date=2026-12-01&propertyId=other'])('rejects invalid input %s',async query=>{
  expect((await get(query)).status).toBe(400);expectNoReads();
 });
 it('uses the moved date and exact net opening-time window, excludes NO GO and returns only report data',async()=>{
  const response=await get();
  expect(response.status).toBe(200);expect(response.headers.get('cache-control')).toContain('no-store');
  const body=await response.json();
  expect(body).toMatchObject({ok:true,range:'month',start:'2026-12-01',end:'2026-12-31',rankings:[
   {kind:'ACTIVITY',name:'Karaoke',average:120,count:1,total:120,perHour:80,weekdays:[{day:'Thu',count:1,average:120}],events:[{date,start:'19:30',end:'21:00',sales:120}]},
  ],excluded:[{name:'Trivia',date,reason:'No go'}]});
  expect(deps.tools).toHaveBeenCalledWith('tools',['calendarEvents']);
  expect(deps.briefs).toHaveBeenCalled();
  expect(JSON.stringify(body)).not.toContain('private-');
  expect(JSON.stringify(body)).not.toContain(store);
 });
 it.each([['USD',store],['MXN','unknown-store']])('withholds unverified %s sales in %s rather than ranking them at zero',async(currency,source)=>{
  deps.archive.mockResolvedValue(new Map([[date,archive(currency,source)]]));
  const response=await get('range=week&date=2026-12-03');
  expect(response.status).toBe(200);
  const body=await response.json();
  expect(body).toMatchObject({range:'week',start:'2026-11-30',end:'2026-12-06',rankings:[]});
  expect(body.excluded).toContainEqual(expect.objectContaining({name:'Karaoke',date,reason:'Missing Bar sales'}));
 });
 it('does not present an unavailable archive as zero sales or expose internal source errors',async()=>{
  deps.archive.mockRejectedValue(new Error('private-source-failure'));
  const response=await get();
  expect(response.status).toBe(503);expect(await response.text()).not.toContain('private-source-failure');
 });
});

const details='range=week&date=2026-12-03&details=1';
const operations=['TOOLS_REPORTS','REPORT_EVENT_VIEW','EVENTS_VIEW'];
const full=[...rights,'EVENTS_VIEW'];

function detailedSource(permissions=full){
 deps.profile.mockResolvedValue({...profile,permissions});
 const plan={
  id:'private-plan',status:'PUBLISHED',eventId:activity.id,notes:'private-plan-note',
  performance:{participants:24,guestsInHouse:60,eventRevenue:9123.45,commissionAmount:77,notes:'private-finance'},
  departmentWork:[{id:'private-task',task:'private-instructions',status:'DONE'}],
  debrief:{worked:'Trivia cards',improve:'Volume',nextChange:'Lower the music',surprised:'Turnout',
   improvementOwner:'Event lead',improvementOwnerId:'private-person',notes:'private-debrief'},
 };
 deps.tools.mockResolvedValue({scope:'tools',revision:4,state:{calendarEvents:[activity,noGo],eventPlans:[plan]}});
 const decisions={
  [activity.id]:{decision:{value:'GO',by:'private-lead',at:'2026-12-04T01:15:00Z',note:'private-text'}},
  [noGo.id]:{decision:{value:'NO GO',by:'private-lead',at:'2026-12-04T02:00:00Z',note:'private-reason'}},
 };
 // The old series date deliberately disagrees with the moved calendar date.
 const oldScope=programmingScope(activity.recurrenceDate);
 const checks=Object.fromEntries(programmingCheckKeys.map(key=>[activity.id+':'+key,true]));
 // A timely lead decision does not make the five separate Desk checks timely.
 const state={...checks,[briefingKey]:decisions,__housePreflightTimesV1:{
   [activity.id]:{start:date+'T19:30:00-06:00',at:'2026-12-04T01:30:00Z'},
 }};
 deps.briefs.mockResolvedValue(new Map<string,unknown>([
  [scope,{scope,revision:1,state}],
  [oldScope,{scope:oldScope,revision:1,state:{[briefingKey]:{[activity.id]:decisions[noGo.id]}}}],
 ]));
}
function expectOnlyPublicFields(body:unknown){
 const text=JSON.stringify(body).replaceAll(activity.id,'').replaceAll(noGo.id,'');
 expect(text).not.toContain('private-');
 expect(text).not.toContain(store);
}
describe('Activity Performance opt-in event details',()=>{
 it('leaves the default report unchanged even for an Event Command reader',async()=>{
  detailedSource();
  const response=await get();
  expect(response.status).toBe(200);
  const body=await response.json();
  expect(body).not.toHaveProperty('results');
  expect(JSON.stringify(body)).not.toMatch(/private-|Lower the music|9123/);
  expect(deps.tools).toHaveBeenCalledWith('tools',['calendarEvents']);
 });
 it('keeps financial rankings anonymous when Event Command access is absent',async()=>{
  const response=await get(details);
  expect(response.status).toBe(200);
  const body=await response.json();
  expect(body.rankings[0].total).toBe(120);
  expect(body).not.toHaveProperty('results');
  expect(JSON.stringify(body)).not.toContain('private-');
  expect(deps.tools).toHaveBeenCalledWith('tools',['calendarEvents']);
 });
 it('gives operations dated outcomes without querying sales or disclosing money',async()=>{
  detailedSource(operations);
  expect((await get()).status).toBe(403);
  expectNoReads();
  const response=await get(details);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const body=await response.json();
  expect(body).toMatchObject({financial:false,rankings:[],excluded:[]});
  expect(body.results).toHaveLength(2);
  expect(body.results).toEqual(expect.arrayContaining([
   expect.objectContaining({eventId:activity.id,kind:'ACTIVITY',date,title:'Karaoke',outcomes:expect.objectContaining({
    participants:24,participationRatePct:40,decision:'GO',beforeStart:true,
    execution:{done:1,total:1,blocked:0},debrief:expect.objectContaining({nextChange:'Lower the music',complete:true})
   })}),
   expect.objectContaining({eventId:noGo.id,kind:'EVENT',date,title:'Trivia',outcomes:expect.objectContaining({
    decision:'NO GO',participants:null,debrief:null
   })})
  ]));
  for(const row of body.results)expect(row).not.toHaveProperty('money');
  expect(JSON.stringify(body)).not.toMatch(/9123|commissionAmount|eventRevenue|eventBarRevenue|ticketPrice/);
  expectOnlyPublicFields(body);
  expect(deps.archive).not.toHaveBeenCalled();
 });
 it('keeps exact occurrence links on ranked and excluded rows and joins only the dated receipt',async()=>{
  detailedSource();
  const response=await get(details);
  expect(response.status).toBe(200);
  const body=await response.json();
  expect(body).toMatchObject({financial:true,
   rankings:[{name:'Karaoke',total:120,events:[{eventId:activity.id,date,sales:120}]}],
   excluded:[{name:'Trivia',eventId:noGo.id,reason:'No go'}],
  });
  expect(body.results).toHaveLength(2);
  expect(body.results).toContainEqual(expect.objectContaining({
   eventId:activity.id,kind:'ACTIVITY',date,title:'Karaoke',
   desk:{checked:5,total:5,beforeStart:false},
   money:expect.objectContaining({eventRevenue:9123.45,commissionAmount:77,netAfterCommission:9046.45}),
   outcomes:expect.objectContaining({decision:'GO',decisionAt:'2026-12-04T01:15:00.000Z',beforeStart:true,participants:24}),
  }));
  expectOnlyPublicFields(body);
 });
 it('retains the saved dated results when an authorized Bar archive read fails',async()=>{
  detailedSource();
  deps.archive.mockRejectedValue(Error('private-outage'));
  const response=await get(details);
  expect(response.status).toBe(200);
  const body=await response.json();
  expect(body).toMatchObject({barUnavailable:true,financial:true,rankings:[]});
  expect(body.results).toContainEqual(expect.objectContaining({
   eventId:activity.id,date,outcomes:expect.objectContaining({participants:24}),
  }));
  expectOnlyPublicFields(body);
 });
 it.each(operations)('requires %s for the nonfinancial detail view',async right=>{
  detailedSource(operations.filter(p=>p!==right));
  expect((await get(details)).status).toBe(403);expectNoReads();
 });
 it('denies a revoked session, a different property and Front Desk only even with stale grants',async()=>{
  detailedSource();
  deps.session.mockResolvedValueOnce(null);
  expect((await get(details)).status).toBe(401);
  deps.profile.mockResolvedValueOnce({...profile,permissions:full,properties:['elsewhere']});
  expect((await get(details)).status).toBe(403);
  deps.profile.mockResolvedValue({...profile,permissions:full,frontDeskOnly:true});
  expect((await get(details)).status).toBe(403);
  expect((await get()).status).toBe(403);
  expectNoReads();
 });
 it.each(['details=0','details=','details=true','details=1&details=1','details=1&financial=true','details=1&eventId=other'])
 ('rejects malformed or ambiguous details query %s before reading',async param=>{
  detailedSource();
  expect((await get('range=week&date=2026-12-03&'+param)).status).toBe(400);
  expectNoReads();
 });
});
