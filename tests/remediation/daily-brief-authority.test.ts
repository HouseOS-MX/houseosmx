import {beforeEach,describe,expect,it,vi} from "vitest";
const mocks=vi.hoisted(()=>({session:vi.fn(),permission:vi.fn(),read:vi.fn(),seed:vi.fn(),save:vi.fn()}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"session"})})}));
vi.mock("@/server/house-store",()=>({sessionUser:mocks.session}));
vi.mock("@/server/access-control",()=>({userHasPermissionResolved:mocks.permission,permissionDenied:()=>Response.json({error:"Denied"},{status:403})}));
vi.mock("@/server/daily-house-brief-snapshot",()=>({readDailyBriefSnapshot:mocks.read,seedDailyBriefSnapshot:mocks.seed,saveDailyBriefSnapshot:mocks.save}));
import {GET,PUT} from "@/app/api/operations/daily-brief/route";
beforeEach(()=>{vi.clearAllMocks();mocks.session.mockResolvedValue({id:"owner",role:"Owner"});mocks.permission.mockResolvedValue(true);mocks.read.mockResolvedValue({date:"2026-09-05",data:{today:null}});});
describe("Daily Brief source authority",()=>{
 it("refuses forged snapshots even from an authorized Owner",async()=>{
  const response=await PUT(new Request("http://localhost/api/operations/daily-brief",{method:"PUT",body:JSON.stringify({date:"2026-09-05",data:{today:{counts:{arrivals:9999}}}})}));
  expect(response.status).toBe(409);expect(mocks.save).not.toHaveBeenCalled();expect(mocks.seed).not.toHaveBeenCalled();
 });
 it("does not consume a client body as a source",async()=>{
  const request=new Request("http://localhost",{method:"PUT",body:"not-json"});
  expect((await PUT(request)).status).toBe(409);expect(request.bodyUsed).toBe(false);
 });
 it("denies anonymous snapshot access",async()=>{mocks.session.mockResolvedValue(null);expect((await PUT(new Request("http://localhost"))).status).toBe(401);expect(mocks.save).not.toHaveBeenCalled();});
 it("retains server snapshot reads",async()=>{const result=await GET(new Request("http://localhost/api/operations/daily-brief?date=2026-09-05"));expect(result.status).toBe(200);expect(mocks.read).toHaveBeenCalledWith("2026-09-05");expect(mocks.save).not.toHaveBeenCalled();});
});
