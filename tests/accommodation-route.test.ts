import {beforeEach,describe,expect,it,vi} from "vitest";
const mocks=vi.hoisted(()=>({session:vi.fn(),permission:vi.fn(),load:vi.fn()}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"synthetic"})})}));
vi.mock("@/server/house-store",()=>({sessionUser:mocks.session}));
vi.mock("@/server/access-control",()=>({userHasPermissionResolved:mocks.permission,permissionDenied:()=>Response.json({ok:false,error:"Permission denied"},{status:403})}));
vi.mock("@/server/accommodation-performance",()=>({getOverviewAccommodationPerformance:mocks.load}));
import {GET} from "@/app/api/reports/accommodation-performance/route";
beforeEach(()=>{vi.clearAllMocks();mocks.session.mockResolvedValue({id:"synthetic"});mocks.permission.mockResolvedValue(true);mocks.load.mockResolvedValue({ok:true,today:{completeness:"PARTIAL"},yesterday:{completeness:"PARTIAL"}});});
describe("category read endpoint authorization and explicit failure",()=>{
 it("requires login before fetching or canonical loading",async()=>{mocks.session.mockResolvedValue(null);expect((await GET()).status).toBe(401);expect(mocks.load).not.toHaveBeenCalled();});
 it("requires the existing owner financial permission before source access",async()=>{mocks.permission.mockResolvedValue(false);expect((await GET()).status).toBe(403);expect(mocks.permission).toHaveBeenCalledWith({id:"synthetic"},"OWNER_FINANCIAL_PULSE");expect(mocks.load).not.toHaveBeenCalled();});
 it("returns honest partial truth without HTTP cache reuse",async()=>{const result=await GET();expect(result.status).toBe(200);expect(result.headers.get("cache-control")).toBe("no-store");expect(await result.json()).toMatchObject({ok:true,today:{completeness:"PARTIAL"}});});
 it("does not disguise a required source failure as success",async()=>{mocks.load.mockRejectedValue(new Error("Category evidence unavailable"));const result=await GET();expect(result.status).toBe(502);expect(await result.json()).toMatchObject({ok:false});});
});
