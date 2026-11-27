import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {overviewOperationalFixture} from './helpers/overview-operational-fixture';
import {measureActionPhase,withOverviewReadTiming} from '@/server/action-timing';

const mocks=vi.hoisted(()=>({authorize:vi.fn(),load:vi.fn()}));
vi.mock('@/server/data-access',()=>({authorizeDataAccess:mocks.authorize}));
vi.mock('@/server/staff-overview',()=>({loadStaffOverview:mocks.load}));
import {GET} from '@/app/api/operations/staff-overview/route';

const privateMarker='PRIVATE_NAME_DOB_PIN_TOKEN_ERROR';
const access=()=>({user:{id:privateMarker,role:'Owner',displayName:privateMarker},profile:{permissions:'ALL',properties:'ALL'}});
const fixture=()=>overviewOperationalFixture({date:'2026-11-09',asOf:'2026-11-09T18:00:00Z'});
const request=(progressive=false)=>new Request('https://isolated.invalid/api/operations/staff-overview?surface=house',{headers:progressive?{accept:'application/x-ndjson'}:{}});
const logs=()=>vi.mocked(console.info).mock.calls.map(call=>JSON.parse(String(call[0])));
const rows=(text:string)=>text.trim().split('\n').map(line=>JSON.parse(line));
beforeEach(()=>{vi.spyOn(console,'info').mockImplementation(()=>{});mocks.authorize.mockReset().mockResolvedValue(access());mocks.load.mockReset().mockResolvedValue(fixture());});
afterEach(()=>vi.restoreAllMocks());

describe('request-local Overview timing without data or authorization changes',()=>{
 it('keeps an oversized compact aggregate complete in the final response without another frame or auth read',async()=>{
  const value=fixture();value.countries={...value.countries,data:{countries:Array.from({length:200},(_,i)=>({code:'SYN'+i,name:'Synthetic country '+i,count:1})),representedGuests:200,totalGuests:200,unknownGuests:0,uniqueCountries:200}};
  const first={...fixture(),pendingSections:['countries']};
  mocks.load.mockImplementation(async(_profile,_user,options)=>{await options.onCore(first);await options.onSection({ok:true,propertyId:value.propertyId,operatingDate:value.operatingDate,operatingDateConfirmed:value.operatingDateConfirmed,calendarDate:value.calendarDate,asOf:value.asOf,key:'countries',section:value.countries});await new Promise(resolve=>setTimeout(resolve,70));return value});
  const response=await GET(new Request('https://isolated.invalid/api/operations/staff-overview?sections=1',{headers:{accept:'application/x-ndjson'}})),result=rows(await response.text());
  expect(result.map(r=>r.type)).toEqual(['sections','complete']);expect(result[1].value).toEqual(value);expect(mocks.authorize).toHaveBeenCalledTimes(3);expect(JSON.stringify(value.countries).length).toBeGreaterThan(4096);
 });
 it('preserves the exact JSON evidence and final authorization, with no new reads',async()=>{
  const value=fixture();value.context.state='INCOMPLETE';value.today.state='LAST_CONFIRMED';mocks.load.mockResolvedValue(value);
  const response=await GET(request());expect(response.status).toBe(200);expect(await response.json()).toEqual(value);
  expect(response.headers.get('cache-control')).toBe('no-store');expect(response.headers.has('server-timing')).toBe(false);
  expect(mocks.load).toHaveBeenCalledTimes(1);expect(mocks.authorize).toHaveBeenCalledTimes(2);
  expect(logs()).toHaveLength(1);expect(logs()[0]).toMatchObject({event:'overview_read_timing',status:200,httpStatus:200,phases:{overview_auth_initial:{calls:1},overview_auth_final:{calls:1}}});
 });
 it('preserves both progressive frames and complete evidence byte-for-byte',async()=>{
  const value=fixture(),first={...value,pendingSections:['condition']},second={...value,pendingSections:['context']};
  mocks.load.mockImplementation(async(_profile,_user,options)=>{expect(options.externalExperience).toBe(true);await options.onCore(first);await options.onCore(second);return value;});
  const response=await GET(request(true));expect(await response.text()).toBe([{type:'sections',value:first},{type:'sections',value:second},{type:'complete',value}].map(row=>JSON.stringify(row)+'\n').join(''));
  expect(mocks.load).toHaveBeenCalledTimes(1);expect(mocks.authorize).toHaveBeenCalledTimes(4);
  expect(logs()).toHaveLength(1);expect(logs()[0]).toMatchObject({status:200,httpStatus:200,frames:{sections:{calls:2},complete:{calls:1}},phases:{overview_auth_initial:{calls:1},overview_auth_frame:{calls:2},overview_auth_final:{calls:1}}});
 });
 it('does not buffer the existing early frame or finish timing before the stream completes',async()=>{
  const value=fixture(),first={...value,pendingSections:['condition']};let release!:()=>void;const pending=new Promise<void>(resolve=>{release=resolve});
  mocks.load.mockImplementation(async(_profile,_user,options)=>{await options.onCore(first);await pending;return value;});
  const response=await GET(request(true)),reader=response.body!.getReader(),chunk=await reader.read();
  expect(rows(new TextDecoder().decode(chunk.value))).toEqual([{type:'sections',value:first}]);expect(logs()).toEqual([]);
  release();let rest='';while(true){const next=await reader.read();if(next.done)break;rest+=new TextDecoder().decode(next.value)}
  expect(rows(rest)).toEqual([{type:'complete',value}]);expect(logs()).toHaveLength(1);
 });
 it.each([401,403,503])('keeps initial authorization status %s and never starts source reads',async status=>{
  const denied=Response.json({ok:false,error:'Existing authorization error'},{status});mocks.authorize.mockResolvedValue({response:denied});
  expect(await GET(request(true))).toBe(denied);expect(mocks.load).not.toHaveBeenCalled();expect(mocks.authorize).toHaveBeenCalledTimes(1);
  expect(logs()[0]).toMatchObject({status,httpStatus:status,frames:{}});
 });
 it('does not publish a frame after identity changes and records the denied stream as a failure',async()=>{
  mocks.authorize.mockResolvedValueOnce(access()).mockResolvedValue({...access(),user:{...access().user,id:'another-private-identity'}});
  mocks.load.mockImplementation(async(_profile,_user,options)=>{await options.onCore(fixture());return fixture()});
  const response=await GET(request(true)),result=rows(await response.text());expect(response.status).toBe(200);
  expect(result).toEqual([{type:'error',status:403,error:'Operational sources unavailable or access changed. Retry after checking your session.'}]);
  expect(logs()[0]).toMatchObject({status:403,httpStatus:200,frames:{error:{calls:1}}});expect(logs()[0].frames.complete).toBeUndefined();
 });
 it('preserves a final authorization denial on the JSON path',async()=>{
  const denied=Response.json({ok:false,error:'Existing session expiry'},{status:401});mocks.authorize.mockResolvedValueOnce(access()).mockResolvedValue({response:denied});
  expect(await GET(request())).toBe(denied);expect(mocks.load).toHaveBeenCalledTimes(1);expect(logs()[0]).toMatchObject({status:401,httpStatus:401});
 });
 it('retains an earlier frame and the existing error contract when a later source fails',async()=>{
  const first={...fixture(),pendingSections:['condition']};mocks.load.mockImplementation(async(_profile,_user,options)=>{await options.onCore(first);throw Error(privateMarker)});
  const response=await GET(request(true));expect(rows(await response.text())).toEqual([{type:'sections',value:first},{type:'error',status:503,error:'Operational sources unavailable or access changed. Retry after checking your session.'}]);
  expect(logs()[0]).toMatchObject({status:503,httpStatus:200,frames:{sections:{calls:1},error:{calls:1}}});expect(JSON.stringify(logs())).not.toContain(privateMarker);
 });
 it.each([false,true])('a failed timing logger cannot replace the response (progressive=%s)',async progressive=>{
  vi.mocked(console.info).mockImplementation(()=>{throw Error(privateMarker)});const value=fixture(),response=await GET(request(progressive));
  expect(response.status).toBe(200);expect(progressive?rows(await response.text()):await response.json()).toEqual(progressive?[{type:'complete',value}]:value);
  expect(mocks.load).toHaveBeenCalledTimes(1);expect(mocks.authorize).toHaveBeenCalledTimes(2);
 });
 it('clock failure cannot stop, repeat or replace the original read',async()=>{
  vi.spyOn(performance,'now').mockImplementation(()=>{throw Error(privateMarker)});let reads=0;
  const response=await withOverviewReadTiming(async timing=>{const result=await measureActionPhase('overview_house',async()=>{reads++;return Response.json({ok:true})});timing.finish(200);return result});
  expect(reads).toBe(1);expect(await response.json()).toEqual({ok:true});expect(logs()[0].elapsedMs).toBeNull();
 });
 it('isolates concurrent traces, counts failures and excludes private values and unapproved phase names',async()=>{
  await Promise.all(['overview_house','overview_tools'].map(name=>withOverviewReadTiming(async timing=>{
   await measureActionPhase(name,async()=>({guestName:privateMarker,birthDate:privateMarker,pin:privateMarker,sessionToken:privateMarker}));
   await measureActionPhase(privateMarker,async()=>{});try{await measureActionPhase('overview_dob',async()=>{throw Error(privateMarker)})}catch{/* Original caller handles its own failure. */}
   timing.frame('complete');timing.finish(200);timing.finish(503);return Response.json({ok:true});
  })));
  const captured=logs();expect(captured).toHaveLength(2);expect(captured.filter(log=>log.phases.overview_house)).toHaveLength(1);expect(captured.filter(log=>log.phases.overview_tools)).toHaveLength(1);
  for(const log of captured){expect(log.phases.overview_dob).toMatchObject({calls:1,failures:1});expect(Object.keys(log).sort()).toEqual(['elapsedMs','event','frames','httpStatus','phases','status']);for(const phase of Object.values(log.phases))expect(Object.keys(phase as object).sort()).toEqual(['calls','failures','ms']);}
  expect(JSON.stringify(captured)).not.toMatch(/PRIVATE_NAME|guestName|birthDate|sessionToken|pin|another-private-identity/);
 });
 it('does not disguise a thrown operation as a successful request',async()=>{
  const failure=Error(privateMarker);await expect(withOverviewReadTiming(async()=>{throw failure})).rejects.toBe(failure);
  expect(logs()[0]).toMatchObject({status:500,httpStatus:500});expect(JSON.stringify(logs())).not.toContain(privateMarker);
 });
});
