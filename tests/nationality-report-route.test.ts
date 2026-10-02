import {beforeEach,describe,expect,it,vi} from "vitest";
const dependencies=vi.hoisted(()=>({user:vi.fn(),permission:vi.fn(),report:vi.fn()}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"existing-session"})})}));
vi.mock("@/server/house-store",()=>({sessionUser:dependencies.user}));
vi.mock("@/server/access-control",()=>({userHasPermissionResolved:dependencies.permission,permissionDenied:(permission:string)=>Response.json({ok:false,error:"Permission denied",permission},{status:403})}));
vi.mock("@/server/nationality-report",()=>({getNationalityReport:dependencies.report}));
import * as route from "@/app/api/reports/nationality/route";
import {nationalityDate} from "./helpers/nationality-report-fixture";
beforeEach(()=>{vi.clearAllMocks();dependencies.user.mockResolvedValue({role:"Owner"});dependencies.permission.mockResolvedValue(true);dependencies.report.mockResolvedValue({metadata:{reportType:"NATIONALITY",operatingDate:nationalityDate},summary:{totalGuests:7}})});
const request=(query="")=>new Request("https://houseosmx.vercel.app/api/reports/nationality"+query);
describe("Nationality Report read-only route",()=>{
  it("requires a real authenticated session",async()=>{dependencies.user.mockResolvedValue(null);expect((await route.GET(request())).status).toBe(401);expect(dependencies.report).not.toHaveBeenCalled()});
  it.each(["TOOLS_REPORTS","REPORT_GUEST_VIEW"])("uses the existing %s permission",async permission=>{dependencies.permission.mockImplementation(async(_user,key)=>key!==permission);expect((await route.GET(request())).status).toBe(403);expect(dependencies.report).not.toHaveBeenCalled()});
  it.each(["?startDate=2026-09-01&endDate=2026-09-30","?date=2026-09-01"])("rejects historical parameters %s",async query=>{const response=await route.GET(request(query));expect(response.status).toBe(400);expect(await response.json()).toMatchObject({error:expect.stringContaining("current in-house snapshot only")});expect(dependencies.report).not.toHaveBeenCalled()});
  it("returns the current aggregate with no-store and has no provider-write methods",async()=>{const response=await route.GET(request());expect(response.status).toBe(200);expect(response.headers.get("cache-control")).toBe("no-store");expect(await response.json()).toMatchObject({ok:true,report:{metadata:{reportType:"NATIONALITY"}}});for(const method of ["POST","PUT","PATCH","DELETE"])expect(route).not.toHaveProperty(method)});
  it("reports source failure without zero totals or private upstream error text",async()=>{dependencies.report.mockRejectedValue(new Error("private@example.test guest:123 raw payload"));const response=await route.GET(request());expect(response.status).toBe(502);const body=await response.json();expect(body).toEqual({ok:false,error:"NATIONALITY SOURCE UNAVAILABLE · Current canonical population could not be established."});expect(body).not.toHaveProperty("report");expect(JSON.stringify(body)).not.toMatch(/private@|guest:|totalGuests|knownNationality/)});
});
