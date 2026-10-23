import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";

const getSharedDocument=vi.fn(),getSharedDocumentsRaw=vi.fn(),saveSharedDocument=vi.fn();
vi.mock("@/server/house-store",()=>({getSharedDocument,getSharedDocumentsRaw,saveSharedDocument}));
const privateDetail="guest-private reservation-private api-key-private database-secret-private";
const doc=(ageMs=60_000,revision=4)=>({revision,state:{schemaVersion:1,domain:"pms-today",source:"CLOUDBEDS_PMS",propertyId:"synthetic",syncedAt:new Date(Date.now()-ageMs).toISOString(),serviceDate:"2026-10-22",data:{value:3,privateDetail},attempts:1}});
const options={domain:"pms-today",source:"CLOUDBEDS_PMS",propertyId:"synthetic",ttlMs:30_000,staleIfErrorMs:900_000};
let logs:ReturnType<typeof vi.spyOn>;
const events=()=>logs.mock.calls.map(([line])=>JSON.parse(String(line)));

beforeEach(()=>{vi.resetModules();getSharedDocument.mockReset();getSharedDocumentsRaw.mockReset();saveSharedDocument.mockReset();logs=vi.spyOn(console,"info").mockImplementation(()=>{});getSharedDocument.mockResolvedValue(doc());saveSharedDocument.mockImplementation(async(_scope,state)=>({ok:true,document:{revision:5,state}}));});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});

describe("bounded pms-today refresh diagnostics",()=>{
 it.each([
  ["CLOUDBEDS_RATE_LIMITED","RATE_LIMITED"],
  ["CLOUDBEDS_TIMEOUT","TIMEOUT"],
  ["CLOUDBEDS_MALFORMED_RESPONSE","MALFORMED_RESPONSE"],
  ["CLOUDBEDS_UPSTREAM_UNAVAILABLE","UPSTREAM_UNAVAILABLE"],
 ] as const)("correlates %s at the loader and preserves STALE fallback",async(code,category)=>{
  vi.useFakeTimers();const {getCanonicalData}=await import("@/server/canonical-data"),{CloudbedsSourceError}=await import("@/server/cloudbeds-request"),{withCanonicalSourceRequest}=await import("@/server/canonical-refresh-diagnostics");
  let result:Awaited<ReturnType<typeof getCanonicalData>>|undefined;
  const run=withCanonicalSourceRequest(async()=>{result=await getCanonicalData({...options,loader:async()=>{throw new CloudbedsSourceError(code,category,privateDetail)}});return Response.json({ok:true})});await vi.runAllTimersAsync();const response=await run;
  expect(result?.sync.freshness).toBe("STALE");expect(result?.data).toEqual({value:3,privateDetail});expect(saveSharedDocument).not.toHaveBeenCalled();expect(getSharedDocument).toHaveBeenCalledOnce();
  expect(events()).toEqual([expect.objectContaining({requestId:response.headers.get("x-houseos-source-request-id"),domain:"pms-today",stage:"LOADER",errorCode:code,sourceFreshness:"STALE",loaderAttempts:3,retryOutcome:"EXHAUSTED",newerConfirmedSnapshot:"UNKNOWN"})]);
  expect(JSON.stringify(events())).not.toContain(privateDetail);
 });

 it("identifies a Supabase cache-write timeout without changing the returned last-known value",async()=>{
  const {ProviderUnavailableError}=await import("@/server/provider-errors"),{getCanonicalData}=await import("@/server/canonical-data");saveSharedDocument.mockRejectedValue(new ProviderUnavailableError({code:"SUPABASE_TIMEOUT",requestId:privateDetail,durationMs:8000,message:privateDetail}));
  const result=await getCanonicalData({...options,loader:async()=>({value:9})});expect(result.sync.freshness).toBe("STALE");expect(events()[0]).toMatchObject({stage:"CACHE_WRITE",errorCategory:"STORAGE_TIMEOUT",errorCode:"SUPABASE_TIMEOUT",loaderAttempts:1});expect(JSON.stringify(events())).not.toContain(privateDetail);
 });

 it("records initial cache-read failure without inventing a stale result",async()=>{
  const {ProviderUnavailableError}=await import("@/server/provider-errors"),{getCanonicalData}=await import("@/server/canonical-data");const error=new ProviderUnavailableError({code:"SUPABASE_NETWORK_FAILURE",requestId:privateDetail,durationMs:3,message:privateDetail});getSharedDocument.mockRejectedValue(error);const loader=vi.fn();
  await expect(getCanonicalData({...options,loader})).rejects.toBe(error);expect(loader).not.toHaveBeenCalled();expect(events()[0]).toMatchObject({stage:"CACHE_READ",sourceFreshness:"UNAVAILABLE",errorCategory:"STORAGE_UNAVAILABLE"});expect(JSON.stringify(events())).not.toContain(privateDetail);
 });

 it("distinguishes reconciliation failure from a successful upstream load",async()=>{
  const {getCanonicalData}=await import("@/server/canonical-data");const result=await getCanonicalData({...options,loader:async()=>({value:9}),reconcile:()=>{throw new Error(privateDetail)}});
  expect(result.sync.freshness).toBe("STALE");expect(saveSharedDocument).not.toHaveBeenCalled();expect(events()[0]).toMatchObject({stage:"RECONCILE",errorCategory:"APPLICATION_EXCEPTION",loaderAttempts:1,retryOutcome:"NOT_NEEDED"});expect(JSON.stringify(events())).not.toContain(privateDetail);
 });

 it("correlates both CAS conflicts and an already-confirmed newer cache without promoting the fallback to LIVE",async()=>{
  const {getCanonicalData}=await import("@/server/canonical-data");getSharedDocument.mockResolvedValueOnce(doc(60_000)).mockResolvedValueOnce(doc(30_000,5));saveSharedDocument.mockResolvedValueOnce({ok:false,current:doc(30_000,5)}).mockResolvedValueOnce({ok:false,current:doc(0,6)});
  const result=await getCanonicalData({...options,loader:async()=>({value:9})});expect(result.sync.freshness).toBe("STALE");expect(result.data).toEqual({value:3,privateDetail});expect(getSharedDocument).toHaveBeenCalledTimes(2);expect(saveSharedDocument).toHaveBeenCalledTimes(2);expect(events()[0]).toMatchObject({stage:"CAS_RETRY",casOutcome:"RETRY_CONFLICT",errorCategory:"CAS_CONFLICT",newerConfirmedSnapshot:"YES"});
 });

 it("records the existing successful CAS retry and latest-winner reuse paths",async()=>{
  const {getCanonicalData}=await import("@/server/canonical-data");getSharedDocument.mockResolvedValueOnce(doc(60_000)).mockResolvedValueOnce(doc(30_000,5));saveSharedDocument.mockResolvedValueOnce({ok:false}).mockResolvedValueOnce({ok:true,document:{revision:6}});
  expect((await getCanonicalData({...options,loader:async()=>({value:9})})).sync.freshness).toBe("LIVE");expect(events()[0]).toMatchObject({stage:"CAS_RETRY",casOutcome:"RETRY_ACCEPTED"});
  getSharedDocument.mockResolvedValueOnce(doc(60_000)).mockResolvedValueOnce(doc(-1000,7));saveSharedDocument.mockResolvedValueOnce({ok:false});expect((await getCanonicalData({...options,loader:async()=>({value:10})})).sync.revision).toBe(7);expect(events()[1]).toMatchObject({stage:"CONFLICT_READ",casOutcome:"LATEST_REUSED",newerConfirmedSnapshot:"YES"});
 });

 it("links coalesced waiters to the actual refresh while preserving single-load behavior",async()=>{
  const {getCanonicalData}=await import("@/server/canonical-data"),{withCanonicalSourceRequest}=await import("@/server/canonical-refresh-diagnostics");let finish!:(value:{value:number})=>void;const loader=vi.fn(()=>new Promise<{value:number}>(resolve=>{finish=resolve}));
  const reads=[1,2].map(()=>withCanonicalSourceRequest(async()=>Response.json(await getCanonicalData({...options,loader}))));await vi.waitFor(()=>expect(loader).toHaveBeenCalledOnce());finish({value:9});const responses=await Promise.all(reads);
  const recorded=events();expect(recorded).toHaveLength(2);expect(new Set(recorded.map(e=>e.refreshId)).size).toBe(1);expect(new Set(recorded.map(e=>e.requestId))).toEqual(new Set(responses.map(r=>r.headers.get("x-houseos-source-request-id"))));expect(recorded.some(e=>e.stage==="COALESCED")).toBe(true);expect(saveSharedDocument).toHaveBeenCalledOnce();
 });

 it("reproduces separate-instance STALE/LIVE responses and recovery without claiming a Production cause",async()=>{
  vi.useFakeTimers();const first=await import("@/server/canonical-data");vi.resetModules();const second=await import("@/server/canonical-data");
  const failure=first.getCanonicalData({...options,loader:async()=>{throw new Error(privateDetail)}}),success=second.getCanonicalData({...options,loader:async()=>({value:9})});await vi.runAllTimersAsync();const results=await Promise.all([failure,success]);expect(results.map(r=>r.sync.freshness)).toEqual(["STALE","LIVE"]);expect(events().find(e=>e.sourceFreshness==="STALE")).toMatchObject({stage:"LOADER",errorCategory:"UNRESOLVED",errorCode:"UNKNOWN"});
  const recovery=await first.getCanonicalData({...options,loader:async()=>({value:10})});expect(recovery.sync.freshness).toBe("LIVE");expect(recovery.data.value).toBe(10);
 });

 it("keeps expired-source failure closed and records only bounded diagnostics",async()=>{
  vi.useFakeTimers();getSharedDocument.mockResolvedValue(doc(100_000_000));const {getCanonicalData}=await import("@/server/canonical-data");const failure=getCanonicalData({...options,loader:async()=>{throw new Error(privateDetail)}});const check=expect(failure).rejects.toThrow(privateDetail);await vi.runAllTimersAsync();await check;expect(events()[0]).toMatchObject({sourceFreshness:"UNAVAILABLE",cacheAgeMs:86_400_000});expect(JSON.stringify(events())).not.toContain(privateDetail);
 });

 it("does not log other canonical domains or allow diagnostics to fail a good read",async()=>{
  const {getCanonicalData}=await import("@/server/canonical-data");await getCanonicalData({...options,domain:"unrelated",loader:async()=>({value:9})});expect(logs).not.toHaveBeenCalled();logs.mockImplementation(()=>{throw new Error("diagnostic sink unavailable")});getSharedDocument.mockResolvedValue(doc(0));expect((await getCanonicalData({...options,loader:async()=>({value:9})})).sync.freshness).toBe("LIVE");
 });

 it("allowlists database codes and refuses arbitrary error metadata",async()=>{
  const {refreshFailure}=await import("@/server/canonical-refresh-diagnostics"),{CloudbedsSourceError}=await import("@/server/cloudbeds-request");
  expect(refreshFailure({data:{code:"40001",detail:privateDetail}},"CACHE_WRITE","CONFLICT")).toEqual({errorCategory:"STORAGE_CONCURRENCY",errorCode:"40001"});
  expect(refreshFailure({data:{code:privateDetail}},"CACHE_WRITE","NOT_ATTEMPTED")).toEqual({errorCategory:"UNRESOLVED",errorCode:"UNKNOWN"});
  const upstream=new CloudbedsSourceError("CLOUDBEDS_TIMEOUT","TIMEOUT",privateDetail);Object.assign(upstream,{category:privateDetail});expect(refreshFailure(upstream,"LOADER","NOT_ATTEMPTED")).toEqual({errorCategory:"CLOUDBEDS_TIMEOUT",errorCode:"CLOUDBEDS_TIMEOUT"});
 });

 it("emits only the approved diagnostic fields, never source data, scope or actor identity",async()=>{
  const {getCanonicalData}=await import("@/server/canonical-data");await getCanonicalData({...options,loader:async()=>({value:9,privateDetail})});
  expect(Object.keys(events()[0]).sort()).toEqual(["event","requestId","refreshId","domain","stage","sourceFreshness","cacheAgeMs","loaderAttempts","retryOutcome","casOutcome","newerConfirmedSnapshot"].sort());
  for(const marker of privateDetail.split(" "))expect(JSON.stringify(events())).not.toContain(marker);
 });
});
