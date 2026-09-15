import {beforeEach,describe,expect,it,vi} from "vitest";
const s=vi.hoisted(()=>({get:vi.fn(),save:vi.fn()}));
vi.mock("@/server/house-store",()=>({getSharedDocument:s.get,saveSharedDocument:s.save}));
import {getCanonicalData,readCanonicalData} from "@/server/canonical-data";
const cached=()=>({schemaVersion:1,domain:"today",source:"cloudbeds",propertyId:"a",syncedAt:new Date(Date.now()-1000).toISOString(),serviceDate:"2026-09-15",data:{value:3},attempts:1});
beforeEach(()=>{vi.clearAllMocks();s.get.mockResolvedValue({revision:1,state:cached()});s.save.mockImplementation(async(_:string,state:unknown)=>({ok:true,document:{revision:2,state}}));});
describe("canonical cached evidence integrity",()=>{
 it.each([{propertyId:"other"},{domain:"other"},{source:"other"},{syncedAt:"invalid"},{syncedAt:"2099-01-01T00:00:00Z"}])("refreshes instead of trusting mismatched or impossible cached evidence %j",async patch=>{
  s.get.mockResolvedValue({revision:1,state:{...cached(),...patch}});const loader=vi.fn(async()=>({value:9}));const r=await getCanonicalData({domain:"today",source:"cloudbeds",propertyId:"a",ttlMs:30000,loader});expect(r.data.value).toBe(9);expect(loader).toHaveBeenCalledOnce();
 });
 it("does not claim LIVE from a reader that never checks a source or TTL",async()=>{const r=await readCanonicalData<{value:number}>("today","a");expect(r?.data.value).toBe(3);expect(r?.sync.freshness).toBe("STALE");expect(r?.sync.staleReason).toContain("not been assessed");expect(s.save).not.toHaveBeenCalled();});
 it.each([{propertyId:"other"},{domain:"other"}])("does not expose a different identity through the retained reader %j",async patch=>{s.get.mockResolvedValue({revision:1,state:{...cached(),...patch}});expect(await readCanonicalData("today","a")).toBeNull();});
 it("retains existing valid TTL behavior",async()=>{const loader=vi.fn();const r=await getCanonicalData({domain:"today",source:"cloudbeds",propertyId:"a",ttlMs:30000,loader});expect(r.sync.freshness).toBe("LIVE");expect(r.data).toEqual({value:3});expect(loader).not.toHaveBeenCalled();});
});
