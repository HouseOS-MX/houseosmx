import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {briefingKey} from '@/domain/event-board';
import {programmingScope} from '@/domain/frontdesk-programming';
import type {ArchivedParrotDay} from '@/server/parrot-history-read';

const deps=vi.hoisted(()=>({
 session:vi.fn(),profile:vi.fn(),tools:vi.fn(),briefs:vi.fn(),archive:vi.fn(),write:vi.fn(),
}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'private-session'})})}));
vi.mock('@/server/house-store',()=>({
 sessionUser:deps.session,readSharedDocumentFields:deps.tools,readSharedDocumentFieldsMany:deps.briefs,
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
