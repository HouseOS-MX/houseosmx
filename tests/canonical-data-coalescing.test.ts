import {beforeEach,describe,expect,it,vi} from "vitest";

const getSharedDocument=vi.fn();
const getSharedDocumentsRaw=vi.fn();
const saveSharedDocument=vi.fn();
vi.mock("@/server/house-store",()=>({getSharedDocument,getSharedDocumentsRaw,saveSharedDocument}));

const deferred=<T>()=>{let resolve!:(value:T)=>void;let reject!:(reason?:unknown)=>void;const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no});return{promise,resolve,reject}};

beforeEach(()=>{vi.resetModules();getSharedDocument.mockReset();getSharedDocumentsRaw.mockReset();saveSharedDocument.mockReset();});

describe("canonical Cloudbeds refresh coalescing",()=>{
 it("preserves an established historical value independently of TTL and force",async()=>{
  const state={schemaVersion:1,domain:"day",source:"cloudbeds",propertyId:"a",syncedAt:"2020-01-01T00:00:00Z",serviceDate:"2020-01-01",data:{complete:true,value:7},attempts:1};getSharedDocument.mockResolvedValue({revision:8,state});
  const loader=vi.fn(async()=>({complete:true,value:9})),{getCanonicalData}=await import("@/server/canonical-data");
  const result=await getCanonicalData({domain:"day",source:"cloudbeds",propertyId:"a",ttlMs:1,force:true,preserve:value=>value.complete,loader});
  expect(result.data.value).toBe(7);expect(result.sync.revision).toBe(8);expect(loader).not.toHaveBeenCalled();expect(saveSharedDocument).not.toHaveBeenCalled();
 });
 it("does not overwrite a concurrently established historical fact after a CAS conflict",async()=>{
  const winner={schemaVersion:1,domain:"day",source:"cloudbeds",propertyId:"a",syncedAt:"2020-01-01T00:00:00Z",serviceDate:"2020-01-01",data:{complete:true,value:7},attempts:1};getSharedDocument.mockResolvedValueOnce(null).mockResolvedValueOnce({revision:8,state:winner});saveSharedDocument.mockResolvedValue({ok:false});
  const {getCanonicalData}=await import("@/server/canonical-data"),result=await getCanonicalData({domain:"day",source:"cloudbeds",propertyId:"a",ttlMs:1,force:true,preserve:value=>value.complete,loader:async()=>({complete:true,value:9})});
  expect(result.data.value).toBe(7);expect(result.sync.revision).toBe(8);expect(saveSharedDocument).toHaveBeenCalledOnce();
 });
 it("reconciles against the latest partial history after a CAS conflict, preserving other source fields",async()=>{
  const partial=(bar:number)=>({schemaVersion:1,domain:"day",source:"cloudbeds",propertyId:"a",syncedAt:"2020-01-01T00:00:00Z",serviceDate:"2020-01-01",data:{complete:false,room:0,bar},attempts:1});getSharedDocument.mockResolvedValueOnce({revision:1,state:partial(5)}).mockResolvedValueOnce({revision:2,state:partial(8)});
  saveSharedDocument.mockResolvedValueOnce({ok:false}).mockResolvedValueOnce({ok:true,document:{revision:3}});
  const {getCanonicalData}=await import("@/server/canonical-data"),result=await getCanonicalData({domain:"day",source:"cloudbeds",propertyId:"a",ttlMs:1,force:true,preserve:value=>value.complete,reconcile:(previous,next)=>({...next,bar:previous?.bar??next.bar}),loader:async()=>({complete:true,room:100,bar:0})});
  expect(result.data).toEqual({complete:true,room:100,bar:8});expect(saveSharedDocument).toHaveBeenCalledTimes(2);
 });
 it("turns concurrent reads for one property/domain into one refresh and one canonical result",async()=>{
  getSharedDocument.mockResolvedValue(null);saveSharedDocument.mockImplementation(async(_:string,state:unknown)=>({ok:true,document:{revision:1,state}}));
  const gate=deferred<{value:number}>();const loader=vi.fn(()=>gate.promise);const {getCanonicalData}=await import("@/server/canonical-data");
  const options={domain:"cloudbeds-today",source:"cloudbeds",propertyId:"property-a",ttlMs:30000,loader};
  const reads=Promise.all([getCanonicalData(options),getCanonicalData(options),getCanonicalData(options)]);await vi.waitFor(()=>expect(loader).toHaveBeenCalledTimes(1));gate.resolve({value:7});
  const results=await reads;expect(results.map(row=>row.data)).toEqual([{value:7},{value:7},{value:7}]);expect(saveSharedDocument).toHaveBeenCalledTimes(1);
 });
 it("keeps different properties and domains isolated",async()=>{
  getSharedDocument.mockResolvedValue(null);saveSharedDocument.mockImplementation(async(_:string,state:unknown)=>({ok:true,document:{revision:1,state}}));
  const loader=vi.fn(async()=>({ok:true}));const {getCanonicalData}=await import("@/server/canonical-data");
  await Promise.all([
   getCanonicalData({domain:"today",source:"cloudbeds",propertyId:"a",ttlMs:1,loader}),
   getCanonicalData({domain:"guests",source:"cloudbeds",propertyId:"a",ttlMs:1,loader}),
   getCanonicalData({domain:"today",source:"cloudbeds",propertyId:"b",ttlMs:1,loader}),
  ]);expect(loader).toHaveBeenCalledTimes(3);
 });
 it("returns the same last-known stale truth to waiters and writes no partial refresh",async()=>{
  const now=Date.now();getSharedDocument.mockResolvedValue({revision:4,state:{schemaVersion:1,domain:"today",source:"cloudbeds",propertyId:"a",syncedAt:new Date(now-60000).toISOString(),serviceDate:"2026-09-10",data:{value:3},attempts:1}});
  const loader=vi.fn(async()=>{throw new Error("temporary outage")});const {getCanonicalData}=await import("@/server/canonical-data");const options={domain:"today",source:"cloudbeds",propertyId:"a",ttlMs:30000,staleIfErrorMs:900000,loader};
  const results=await Promise.all([getCanonicalData(options),getCanonicalData(options)]);expect(loader).toHaveBeenCalledTimes(3);expect(results.map(row=>row.sync.freshness)).toEqual(["STALE","STALE"]);expect(results.map(row=>row.data)).toEqual([{value:3},{value:3}]);expect(saveSharedDocument).not.toHaveBeenCalled();
 });
 it("fails closed after stale allowance and recovers to LIVE on the next refresh",async()=>{
  const old={revision:2,state:{schemaVersion:1,domain:"today",source:"cloudbeds",propertyId:"a",syncedAt:new Date(Date.now()-901000).toISOString(),serviceDate:"2026-09-10",data:{value:1},attempts:1}};getSharedDocument.mockResolvedValue(old);saveSharedDocument.mockImplementation(async(_:string,state:unknown)=>({ok:true,document:{revision:3,state}}));
  const {getCanonicalData}=await import("@/server/canonical-data");const base={domain:"today",source:"cloudbeds",propertyId:"a",ttlMs:30000,staleIfErrorMs:900000};
  await expect(getCanonicalData({...base,loader:async()=>{throw new Error("outage")}})).rejects.toThrow("outage");
  expect((await getCanonicalData({...base,loader:async()=>({value:9})})).sync.freshness).toBe("LIVE");
 });
 it("reads a deduplicated retained-data set in one bounded shared-document batch",async()=>{
  getSharedDocumentsRaw.mockResolvedValue(new Map([["canonical:a:day-1",{scope:"canonical:a:day-1",revision:2,state:{schemaVersion:1,domain:"day-1",source:"test",propertyId:"a",syncedAt:"2026-09-24T18:00:00.000Z",serviceDate:"2026-09-24",data:{value:7},attempts:1}}]]));
  const {readCanonicalDataMany}=await import("@/server/canonical-data"),rows=await readCanonicalDataMany<{value:number}>(["day-1","day-1","day-2"],"a");
  expect(getSharedDocumentsRaw).toHaveBeenCalledOnce();expect(getSharedDocumentsRaw).toHaveBeenCalledWith(["canonical:a:day-1","canonical:a:day-2"]);expect(rows.get("day-1")?.data.value).toBe(7);expect(rows.has("day-2")).toBe(false);
 });
 it("rejects an unbounded retained-data batch before reading storage",async()=>{
  const {readCanonicalDataMany}=await import("@/server/canonical-data");await expect(readCanonicalDataMany(Array.from({length:81},(_,index)=>`day-${index}`),"a")).rejects.toThrow("80-domain");expect(getSharedDocumentsRaw).not.toHaveBeenCalled();
 });
});
