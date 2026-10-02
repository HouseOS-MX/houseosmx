import {beforeEach,describe,expect,it,vi} from "vitest";
const deps=vi.hoisted(()=>({user:vi.fn(),permission:vi.fn(),detail:vi.fn()}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"existing-test-session"})})}));
vi.mock("@/server/house-store",()=>({sessionUser:deps.user}));
vi.mock("@/server/access-control",()=>({userHasPermissionResolved:deps.permission,permissionDenied:()=>Response.json({ok:false,error:"Permission denied"},{status:403})}));
vi.mock("@/server/country-context-gaps",()=>({getCountryContextGaps:deps.detail}));
import * as route from "@/app/api/integrations/cloudbeds/nationality-missing/route";
beforeEach(()=>{vi.clearAllMocks();deps.user.mockResolvedValue({id:"authorized-existing-user"});deps.permission.mockResolvedValue(true);deps.detail.mockResolvedValue({ok:true,context:{unknownGuests:22},detailStatus:"UNAVAILABLE",identifiableUnresolved:null})});
describe("Country context gaps read-only route",()=>{
 it("requires authenticated access",async()=>{deps.user.mockResolvedValue(null);expect((await route.GET()).status).toBe(401);expect(deps.detail).not.toHaveBeenCalled()});
 it("keeps the existing GUEST_VIEW permission boundary",async()=>{deps.permission.mockResolvedValue(false);expect((await route.GET()).status).toBe(403);expect(deps.permission).toHaveBeenCalledWith({id:"authorized-existing-user"},"GUEST_VIEW");expect(deps.detail).not.toHaveBeenCalled()});
 it("keeps known aggregate truth when identities are unavailable",async()=>{const response=await route.GET();expect(response.status).toBe(200);expect(response.headers.get("cache-control")).toBe("no-store");expect(await response.json()).toMatchObject({context:{unknownGuests:22},identifiableUnresolved:null});for(const method of ["POST","PUT","PATCH","DELETE"])expect(route).not.toHaveProperty(method)});
 it("fails without exposing private upstream text or zero counts",async()=>{deps.detail.mockRejectedValue(new Error("private@example.test passport=123"));const response=await route.GET();expect(response.status).toBe(502);const body=await response.json();expect(body.error).toMatch(/^COUNTRY CONTEXT DETAIL UNAVAILABLE/);expect(JSON.stringify(body)).not.toMatch(/private@|passport|unknownGuests|totalGuests/)});
});
