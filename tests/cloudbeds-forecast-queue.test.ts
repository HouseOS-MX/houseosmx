import {afterEach,beforeEach,expect,it,vi} from 'vitest';

const date='2026-11-19';
beforeEach(()=>{
 vi.resetModules();vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-19T19:00:00Z'));
 vi.stubEnv('CLOUDBEDS_ACCOUNTING_TOKEN','synthetic-forecast-queue');
 vi.spyOn(console,'info').mockImplementation(()=>{});
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();vi.restoreAllMocks()});

function reports(delay:number,forecastDelay=delay){
 const starts:Array<{path:string;at:number}>=[],aborts:Array<{path:string;at:number}>=[];
 const transport=vi.fn(async(input:URL,init:RequestInit)=>{
  const path=input.pathname;starts.push({path,at:Date.now()});
  return new Promise<Response>((resolve,reject)=>{
   const abort=()=>{clearTimeout(timer);aborts.push({path,at:Date.now()});reject(new DOMException('Synthetic cancellation','AbortError'))};
   const timer=setTimeout(()=>{
    init.signal?.removeEventListener('abort',abort);
    resolve(Response.json(path.endsWith('room_revenue_14_days_forecast')?{results:[{date,room_revenue:12345.67}]}:{today:{room_revenue:100,total_revenue:120},month_to_date:{room_revenue:1000,total_revenue:1200}}));
   },path.endsWith('room_revenue_14_days_forecast')?forecastDelay:delay);
   if(init.signal?.aborted)abort();else init.signal?.addEventListener('abort',abort,{once:true});
  });
 });
 vi.stubGlobal('fetch',transport);return{starts,aborts,transport};
}

it('lets a healthy forecast finish after queue wait without an early caller cancellation or extra requests',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request');
 const {getCloudbedsRevenueReporting}=await import('@/server/cloudbeds-reporting-revenue');
 const {starts,aborts,transport}=reports(4000),start=Date.now();
 const pending=withCloudbedsRequestBudget(()=>getCloudbedsRevenueReporting(date));
 await vi.advanceTimersByTimeAsync(16001);const result=await pending;
 expect(starts.map(x=>x.at-start)).toEqual([0,4000,8000,12000]);
 expect(aborts).toEqual([]);expect(transport).toHaveBeenCalledTimes(4);
 expect(result.forecastToday.roomRevenue).toBe(12345.67);
 expect(result.forecastDiagnostics).toMatchObject({requestOutcome:'FULFILLED',httpStatus:200,jsonParsed:true,exactDateMatchCount:1,mappedValueFinite:true});
 expect(result.status).toBe('LIVE');expect(result.today.roomRevenue).toBe(100);
 expect(vi.getTimerCount()).toBe(0);
});

it('still aborts a stalled admitted forecast at the existing 12-second attempt limit without retrying',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request');
 const {getCloudbedsRevenueReporting}=await import('@/server/cloudbeds-reporting-revenue');
 const {starts,aborts,transport}=reports(4000,13000),start=Date.now();
 const pending=withCloudbedsRequestBudget(()=>getCloudbedsRevenueReporting(date));
 await vi.advanceTimersByTimeAsync(24001);const result=await pending;
 expect(aborts).toEqual([{path:starts[3].path,at:start+24000}]);
 expect(transport).toHaveBeenCalledTimes(4);expect(result.forecastToday.roomRevenue).toBeNull();
 expect(result.forecastDiagnostics).toMatchObject({requestOutcome:'TIMEOUT',errorReason:'TIMEOUT',attemptCount:1});
 expect(result.today.roomRevenue).toBe(100);expect(vi.getTimerCount()).toBe(0);
});

it('preserves the producer deadline and never starts a report after it expires',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request');
 const {getCloudbedsRevenueReporting}=await import('@/server/cloudbeds-reporting-revenue');
 const {starts,aborts,transport}=reports(4000),start=Date.now();
 const pending=withCloudbedsRequestBudget(()=>getCloudbedsRevenueReporting(date),{runtimeMs:13000});
 await vi.advanceTimersByTimeAsync(13001);const result=await pending;
 expect(starts).toHaveLength(4);expect(aborts).toEqual([{path:starts[3].path,at:start+13000}]);
 expect(transport).toHaveBeenCalledTimes(4);expect(result.forecastToday.roomRevenue).toBeNull();
 expect(result.forecastDiagnostics).toMatchObject({errorReason:'DEADLINE_EXCEEDED',attemptCount:1});
 expect(vi.getTimerCount()).toBe(0);
});

it('keeps an exhausted budget a no-attempt deferral instead of inventing forecast data',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request');
 const {getCloudbedsRevenueReporting}=await import('@/server/cloudbeds-reporting-revenue');
 const {transport}=reports(1000);
 const pending=withCloudbedsRequestBudget(()=>getCloudbedsRevenueReporting(date),{maxAttempts:3});
 await vi.advanceTimersByTimeAsync(3001);const result=await pending;
 expect(transport).toHaveBeenCalledTimes(3);expect(result.forecastToday.roomRevenue).toBeNull();
 expect(result.forecastDiagnostics).toMatchObject({requestOutcome:'DEFERRED',errorReason:'BUDGET_EXHAUSTED',attemptCount:0,admission:'NO_ATTEMPT_REPORTED'});
 expect(vi.getTimerCount()).toBe(0);
});

it('retains the original 15-second caller timeout outside a producer budget',async()=>{
 const {getCloudbedsRevenueReporting}=await import('@/server/cloudbeds-reporting-revenue');
 const {aborts,transport}=reports(16000),start=Date.now();
 const pending=getCloudbedsRevenueReporting(date);
 await vi.advanceTimersByTimeAsync(15001);const result=await pending;
 expect(transport).toHaveBeenCalledTimes(4);expect(aborts).toHaveLength(4);
 expect(aborts.every(x=>x.at===start+15000)).toBe(true);
 expect(result.forecastDiagnostics).toMatchObject({requestOutcome:'TIMEOUT',httpStatus:null});
 expect(result.forecastToday.roomRevenue).toBeNull();expect(vi.getTimerCount()).toBe(0);
});

it('does not launch queued reports when the producer closes early',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request');
 const {getCloudbedsRevenueReporting}=await import('@/server/cloudbeds-reporting-revenue');
 const {transport}=reports(4000);let pending!:ReturnType<typeof getCloudbedsRevenueReporting>;
 const owner=withCloudbedsRequestBudget(async()=>{pending=getCloudbedsRevenueReporting(date)});
 await vi.advanceTimersByTimeAsync(1);await owner;const result=await pending;
 expect(transport.mock.calls.length).toBeLessThanOrEqual(1);
 expect(result.forecastToday.roomRevenue).toBeNull();
 expect(result.forecastDiagnostics).toMatchObject({errorReason:'CANCELLED',attemptCount:0});
 expect(vi.getTimerCount()).toBe(0);
});

it('coalesces the same active reporting read and keeps dates and queries unchanged',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request');
 const {getCloudbedsRevenueReporting}=await import('@/server/cloudbeds-reporting-revenue');
 const {transport}=reports(4000);
 const pending=withCloudbedsRequestBudget(()=>Promise.all([getCloudbedsRevenueReporting(date),getCloudbedsRevenueReporting(date)]));
 await vi.advanceTimersByTimeAsync(16001);const [first,second]=await pending;
 expect(second).toBe(first);expect(first.forecastToday.roomRevenue).toBe(12345.67);
 expect(transport).toHaveBeenCalledTimes(4);
 for(const [url,init]of transport.mock.calls){expect(url.searchParams.get('date')).toBe(date);expect(init.method).toBe('GET');expect(init.cache).toBe('no-store')}
 expect(vi.getTimerCount()).toBe(0);
});

it('retains the existing caller limits for historical reports in the producer budget',async()=>{
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request');
 const {getCloudbedsRevenueReporting}=await import('@/server/cloudbeds-reporting-revenue');
 const {aborts,transport}=reports(4000),start=Date.now();
 const pending=withCloudbedsRequestBudget(()=>getCloudbedsRevenueReporting('2026-11-18'));
 await vi.advanceTimersByTimeAsync(16001);const result=await pending;
 expect(transport).toHaveBeenCalledTimes(4);
 expect(aborts).toEqual([{path:'/datainsights/v1.1/classic_reports/daily_financial_report/room_revenue_14_days_forecast',at:start+15000}]);
 expect(result.forecastDiagnostics).toMatchObject({errorReason:'CANCELLED',attemptCount:1});
 expect(result.forecastToday.roomRevenue).toBeNull();expect(vi.getTimerCount()).toBe(0);
});

it('uses the existing CDMX operating date rather than the UTC date for the current forecast boundary',async()=>{
 vi.setSystemTime(new Date('2026-11-20T02:00:00Z'));
 const {withCloudbedsRequestBudget}=await import('@/server/cloudbeds-request');
 const {getCloudbedsRevenueReporting}=await import('@/server/cloudbeds-reporting-revenue');
 const {aborts}=reports(4000);
 const pending=withCloudbedsRequestBudget(()=>getCloudbedsRevenueReporting(date));
 await vi.advanceTimersByTimeAsync(16001);const result=await pending;
 expect(aborts).toEqual([]);expect(result.date).toBe(date);expect(result.forecastToday.roomRevenue).toBe(12345.67);
 expect(vi.getTimerCount()).toBe(0);
});
