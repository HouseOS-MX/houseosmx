import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
const jobs=vi.hoisted(()=>({morning:vi.fn(),approval:vi.fn(),reputation:vi.fn()}));
vi.mock("@/server/morning-cycle",()=>({runMorningCycle:jobs.morning}));
vi.mock("@/server/approval-timeouts",()=>({processApprovalTimeouts:jobs.approval}));
vi.mock("@/server/hostelworld-reputation-sync",()=>({isHostelworldWeeklyObservationDay:()=>true,syncHostelworldReputation:jobs.reputation}));
import {GET as morning} from "@/app/api/cron/daily-house-brief/route";
import {GET as approval} from "@/app/api/cron/approval-timeouts/route";
import {GET as reputation} from "@/app/api/cron/hostelworld-reputation/route";
const cases=[{name:"morning",route:morning,job:jobs.morning},{name:"approval",route:approval,job:jobs.approval},{name:"reputation",route:reputation,job:jobs.reputation}];
beforeEach(()=>{vi.clearAllMocks();vi.stubEnv("CRON_SECRET","synthetic-cron-secret");for(const item of cases)item.job.mockResolvedValue({ok:true});});
afterEach(()=>vi.unstubAllEnvs());
describe.each(cases)("$name actual cron route",({route,job})=>{
 it("rejects forged schedule, missing and incorrect bearer without executing work",async()=>{
  for(const headers of [{},{"x-vercel-cron-schedule":"*/1 * * * *"},{authorization:"Bearer incorrect"},{authorization:"Basic synthetic-cron-secret"}]){
   expect((await route(new Request("https://synthetic.invalid/cron",{headers} as RequestInit))).status).toBe(404);
  }expect(job).not.toHaveBeenCalled();
 });
 it("fails closed without a configured secret even with the correct schedule",async()=>{
  vi.stubEnv("CRON_SECRET","");expect((await route(new Request("https://synthetic.invalid/cron",{headers:{authorization:"Bearer synthetic-cron-secret","x-vercel-cron-schedule":"0 14 * * 1"}}))).status).toBe(404);expect(job).not.toHaveBeenCalled();
 });
 it("runs only authenticated work and preserves failure status",async()=>{
  const request=()=>new Request("https://synthetic.invalid/cron",{headers:{authorization:"Bearer synthetic-cron-secret"}});
  expect((await route(request())).status).toBe(200);expect(job).toHaveBeenCalledOnce();job.mockResolvedValue({ok:false});expect((await route(request())).status).toBe(503);
 });
});
