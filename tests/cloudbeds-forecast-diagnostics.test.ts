import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({read:vi.fn()}));
vi.mock('@/server/cloudbeds-request',()=>({cloudbedsProducerReadFetch:m.read,cloudbedsBudgetActive:()=>false,cloudbedsCollectionScope:()=>null}));
import {getCloudbedsRevenueReporting} from '@/server/cloudbeds-reporting-revenue';

const date='2026-11-19',privateText='PRIVATE_PROVIDER_DETAIL_DO_NOT_LOG';
let forecast:unknown,forecastError:unknown,forecastStatus:number,rawBody:string|undefined;
let info:ReturnType<typeof vi.spyOn>;
const diagnosticKeys=['date','requestOutcome','httpStatus','errorCategory','errorReason','attemptCount','admission','jsonParsed','providerSuccess','providerErrorPresent','resultsArray','rowCount','exactDateMatchCount','selectedRowMatchesDate','matchedRowHasRoomRevenue','matchedRowValueFinite','mappedValueFinite'].sort();
const log=()=>JSON.parse(info.mock.calls[0][1] as string);
beforeEach(()=>{
 vi.stubEnv('CLOUDBEDS_ACCOUNTING_TOKEN','synthetic-forecast-token');
 vi.clearAllMocks();forecast={results:[{date,room_revenue:'12,345.67',adr:400,revpar:200,occupancy:0.5,privateDetail:privateText}]};forecastError=null;forecastStatus=200;rawBody=undefined;
 info=vi.spyOn(console,'info').mockImplementation(()=>{});
 m.read.mockImplementation(async(input:URL)=>{
  if(input.pathname.endsWith('/room_revenue_14_days_forecast')){if(forecastError)throw forecastError;return new Response(rawBody??JSON.stringify(forecast),{status:forecastStatus});}
  if(input.pathname.endsWith('/room_revenue'))return Response.json({today:{room_revenue:100,adr:200,revpar:50},month_to_date:{room_revenue:1000,adr:250,revpar:60}});
  if(input.pathname.endsWith('/daily_statistics'))return Response.json({today:{total_revenue:120,items_and_services_revenue:20,adjustments:-5},month_to_date:{total_revenue:1200}});
  return Response.json({today:{occupancy_percentage:0.25},month_to_date:{occupancy_percentage:0.3}});
 });
});
afterEach(()=>{info.mockRestore();vi.unstubAllEnvs();vi.useRealTimers();});

describe('existing scheduled forecast phase diagnostics',()=>{
 it('observes the existing four requests without altering amounts, actual status, dates or confirmation clocks',async()=>{
  vi.useFakeTimers();vi.setSystemTime('2026-11-19T18:00:00Z');
  const result=await getCloudbedsRevenueReporting(date);
  expect(m.read).toHaveBeenCalledTimes(4);
  expect(m.read.mock.calls.filter(([url])=>url.pathname.endsWith('/room_revenue_14_days_forecast'))).toHaveLength(1);
  for(const [url,options]of m.read.mock.calls){expect(url.searchParams.get('date')).toBe(date);expect(options.method).toBe('GET');expect(options.cache).toBe('no-store');expect(options.signal.aborted).toBe(false);}
  expect(result).toMatchObject({date,status:'LIVE',today:{roomRevenue:100,totalRevenue:120,adjustments:-5},monthToDate:{roomRevenue:1000,totalRevenue:1200},forecastToday:{roomRevenue:12345.67,adr:400,revpar:200,occupancyPct:50}});
  expect(result.forecastDiagnostics).toEqual({requestOutcome:'FULFILLED',httpStatus:200,errorCategory:null,errorReason:null,attemptCount:null,admission:'NOT_REPORTED',jsonParsed:true,providerSuccess:null,providerErrorPresent:false,resultsArray:true,rowCount:1,exactDateMatchCount:1,selectedRowMatchesDate:true,matchedRowHasRoomRevenue:true,matchedRowValueFinite:true,mappedValueFinite:true});
  expect(Object.keys(result)).not.toContain('asOf');expect(Object.keys(result.forecastDiagnostics!)).not.toContain('confirmedAt');expect(vi.getTimerCount()).toBe(0);
 });
 it('emits only fixed bounded metadata, never payloads, values, credentials, headers, URLs or private errors',async()=>{
  await getCloudbedsRevenueReporting(date);expect(info).toHaveBeenCalledTimes(1);expect(info.mock.calls[0][0]).toBe('[houseos-cloudbeds-forecast]');expect(Object.keys(log()).sort()).toEqual(diagnosticKeys);
  expect(JSON.stringify(info.mock.calls)).not.toMatch(/PRIVATE_PROVIDER|synthetic-forecast-token|12345|12,345|Authorization|api\.cloudbeds/);
 });
 it.each([401,403,429,503])('separates provider rejection HTTP %s without changing available actuals or inventing a forecast',async status=>{
  forecastStatus=status;forecast={message:privateText};const result=await getCloudbedsRevenueReporting(date);
  expect(result.status).toBe('LIVE');expect(result.today.roomRevenue).toBe(100);expect(result.forecastToday.roomRevenue).toBeNull();
  expect(result.forecastDiagnostics).toMatchObject({requestOutcome:status===401||status===403?'AUTH_REQUIRED':'PROVIDER_REJECTED',httpStatus:status,rowCount:0,mappedValueFinite:false});expect(JSON.stringify(info.mock.calls)).not.toContain(privateText);expect(m.read).toHaveBeenCalledTimes(4);
 });
 it('recognizes a failed transport and an existing budget deferral without labelling either an empty successful forecast',async()=>{
  forecastError=new Error(privateText);expect((await getCloudbedsRevenueReporting(date)).forecastDiagnostics).toMatchObject({requestOutcome:'TRANSPORT_ERROR',httpStatus:null,jsonParsed:null});
  forecastError=Object.assign(new Error(privateText),{deferred:true,reason:'DEADLINE_EXCEEDED',httpStatus:null,attemptCount:0});
  expect((await getCloudbedsRevenueReporting(date)).forecastDiagnostics).toMatchObject({requestOutcome:'DEFERRED',httpStatus:null,jsonParsed:null,errorCategory:null,errorReason:'DEADLINE_EXCEEDED',attemptCount:0,admission:'NO_ATTEMPT_REPORTED'});expect(JSON.stringify(info.mock.calls)).not.toContain(privateText);
 });
 it.each(['NETWORK','CANCELLED','DEADLINE_EXCEEDED'])('preserves the original bounded %s reason behind the unchanged broad transport label',async reason=>{
  forecastError=Object.assign(new Error(privateText),{category:'UPSTREAM_UNAVAILABLE',reason,httpStatus:null,attemptCount:1,diagnosticReported:true});
  const result=await getCloudbedsRevenueReporting(date);expect(result.forecastDiagnostics).toMatchObject({requestOutcome:'TRANSPORT_ERROR',errorCategory:'UPSTREAM_UNAVAILABLE',errorReason:reason,attemptCount:1,admission:'ATTEMPT_REPORTED'});
  expect(result.status).toBe('LIVE');expect(result.forecastToday.roomRevenue).toBeNull();expect(m.read).toHaveBeenCalledTimes(4);expect(JSON.stringify(info.mock.calls)).not.toContain(privateText);
 });
 it.each(['BUDGET_EXHAUSTED','COORDINATION_FAILED'])('separates original %s no-attempt deferral without inventing a provider error',async reason=>{
  forecastError=Object.assign(new Error(privateText),{category:'UNKNOWN',reason,deferred:true,attemptCount:0});
  expect((await getCloudbedsRevenueReporting(date)).forecastDiagnostics).toMatchObject({requestOutcome:'DEFERRED',errorCategory:'UNKNOWN',errorReason:reason,attemptCount:0,admission:'NO_ATTEMPT_REPORTED'});expect(m.read).toHaveBeenCalledTimes(4);
 });
 it.each([-1,4,Infinity,NaN,1.5,'1',null])('does not infer an admission or log an invalid attempt count %s',attemptCount=>{
  forecastError=Object.assign(new Error(privateText),{category:privateText,reason:privateText,attemptCount});
  return getCloudbedsRevenueReporting(date).then(result=>{expect(result.forecastDiagnostics).toMatchObject({errorCategory:null,errorReason:null,attemptCount:null,admission:'NOT_REPORTED'});expect(JSON.stringify(info.mock.calls)).not.toContain(privateText)});
 });
 it('preserves the existing 15-second deadline and timeout outcome without retrying the phase',async()=>{
  vi.useFakeTimers();m.read.mockImplementation(async(input:URL,options:RequestInit)=>input.pathname.endsWith('/room_revenue_14_days_forecast')?new Promise((_resolve,reject)=>options.signal!.addEventListener('abort',()=>reject(Object.assign(new Error(privateText),{name:'AbortError'})),{once:true})):Response.json({today:{room_revenue:100,total_revenue:120}}));
  const pending=getCloudbedsRevenueReporting(date);await vi.advanceTimersByTimeAsync(14999);expect(info).not.toHaveBeenCalled();await vi.advanceTimersByTimeAsync(1);
  const result=await pending;expect(result.forecastDiagnostics).toMatchObject({requestOutcome:'TIMEOUT',httpStatus:null,jsonParsed:null});expect(result.forecastToday.roomRevenue).toBeNull();expect(m.read).toHaveBeenCalledTimes(4);expect(vi.getTimerCount()).toBe(0);
 });
 it.each([{results:[]},{data:[{date,room_revenue:500}]},null])('distinguishes missing results shape/rows from transport failure for %j',async payload=>{
  forecast=payload;const result=await getCloudbedsRevenueReporting(date);expect(result.forecastToday.roomRevenue).toBeNull();expect(result.forecastDiagnostics).toMatchObject({requestOutcome:'FULFILLED',httpStatus:200,jsonParsed:true,resultsArray:payload!==null&&'results' in payload&&Array.isArray(payload.results),rowCount:0,exactDateMatchCount:0,mappedValueFinite:false});
 });
 it('records provider-declared failure at HTTP 200 without logging its private error or changing the original result',async()=>{
  forecast={success:false,error:{message:privateText}};const result=await getCloudbedsRevenueReporting(date);expect(result.forecastToday.roomRevenue).toBeNull();expect(result.status).toBe('LIVE');expect(result.forecastDiagnostics).toMatchObject({requestOutcome:'FULFILLED',httpStatus:200,providerSuccess:false,providerErrorPresent:true});expect(JSON.stringify(info.mock.calls)).not.toContain(privateText);
 });
 it('identifies malformed JSON without changing its existing unavailable result',async()=>{
  rawBody=privateText;const result=await getCloudbedsRevenueReporting(date);expect(result.forecastToday.roomRevenue).toBeNull();expect(result.forecastDiagnostics).toMatchObject({requestOutcome:'FULFILLED',httpStatus:200,jsonParsed:false,resultsArray:false,rowCount:0});expect(JSON.stringify(info.mock.calls)).not.toContain(privateText);
 });
 it('exposes no exact-date row and the existing first-row fallback without changing that calculation',async()=>{
  forecast={results:[{date:'2026-11-20',room_revenue:800}]};const result=await getCloudbedsRevenueReporting(date);
  expect(result.forecastToday.roomRevenue).toBe(800);expect(result.forecastDiagnostics).toMatchObject({rowCount:1,exactDateMatchCount:0,selectedRowMatchesDate:false,matchedRowHasRoomRevenue:false,matchedRowValueFinite:false,mappedValueFinite:true});
 });
 it.each([{}, {room_revenue:null},{room_revenue:'not a number'}])('identifies an exact dated row without a usable mapped value: %j',async row=>{
  forecast={results:[{date,...row}]};const result=await getCloudbedsRevenueReporting(date);expect(result.forecastToday.roomRevenue).toBeNull();expect(result.forecastDiagnostics).toMatchObject({rowCount:1,exactDateMatchCount:1,selectedRowMatchesDate:true,matchedRowHasRoomRevenue:Object.hasOwn(row,'room_revenue'),matchedRowValueFinite:false,mappedValueFinite:false});
 });
 it('preserves authoritative zero and exact-date selection rather than substituting the first amount',async()=>{
  forecast={results:[{date:'2026-11-20',room_revenue:800},{date,room_revenue:0}]};const result=await getCloudbedsRevenueReporting(date);expect(result.forecastToday.roomRevenue).toBe(0);expect(result.forecastDiagnostics).toMatchObject({rowCount:2,exactDateMatchCount:1,matchedRowValueFinite:true,mappedValueFinite:true});
 });
 it('keeps coalescing and original outcomes even if the diagnostic logger fails',async()=>{
  info.mockImplementation(()=>{throw new Error('Synthetic logger failure')});const [first,second]=await Promise.all([getCloudbedsRevenueReporting(date),getCloudbedsRevenueReporting(date)]);expect(second).toBe(first);expect(first.forecastToday.roomRevenue).toBe(12345.67);expect(m.read).toHaveBeenCalledTimes(4);expect(info).toHaveBeenCalledTimes(1);
 });
});
