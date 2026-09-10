import {beforeEach,describe,expect,it,vi} from "vitest";

const getSharedDocument=vi.fn();
const saveSharedDocument=vi.fn();
vi.mock("@/server/house-store",()=>({getSharedDocument,saveSharedDocument}));

const deferred=<T>()=>{let resolve!:(value:T)=>void;let reject!:(reason?:unknown)=>void;const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no});return{promise,resolve,reject}};

beforeEach(()=>{vi.resetModules();getSharedDocument.mockReset();saveSharedDocument.mockReset();});

describe("canonical Cloudbeds refresh coalescing",()=>{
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
});

