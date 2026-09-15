import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";

const mocks=vi.hoisted(()=>({due:vi.fn(),sync:vi.fn()}));
vi.mock("@/server/hostelworld-reputation-sync",()=>({isHostelworldWeeklyObservationDay:mocks.due,syncHostelworldReputation:mocks.sync}));
import {GET} from "@/app/api/cron/hostelworld-reputation/route";

const request=(schedule?:string)=>new Request("http://localhost/api/cron/hostelworld-reputation",{headers:schedule?{authorization:"Bearer test-secret","x-vercel-cron-schedule":schedule}:{}});

describe("Hostelworld reputation cron",()=>{
  const originalSecret=process.env.CRON_SECRET;
  beforeEach(()=>{process.env.CRON_SECRET="test-secret";vi.clearAllMocks();mocks.due.mockReturnValue(true);mocks.sync.mockResolvedValue({ok:true,status:"CREATED"})});
  afterEach(()=>{if(originalSecret===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=originalSecret});
  it("rejects requests outside the configured Vercel schedule",async()=>{expect((await GET(request())).status).toBe(404);expect(mocks.sync).not.toHaveBeenCalled()});
  it("does not accept a schedule header as authentication",async()=>{expect((await GET(new Request("http://localhost/api/cron/hostelworld-reputation",{headers:{"x-vercel-cron-schedule":"0 14 * * 1"}}))).status).toBe(404);expect(mocks.sync).not.toHaveBeenCalled()});
  it("does not fetch outside the weekly Mexico City observation day",async()=>{mocks.due.mockReturnValue(false);const response=await GET(request("0 14 * * 1"));expect(await response.json()).toMatchObject({ok:true,status:"NOT_DUE"});expect(mocks.sync).not.toHaveBeenCalled()});
  it("runs the due observation and exposes failure without false success",async()=>{expect((await GET(request("0 14 * * 1"))).status).toBe(200);mocks.sync.mockResolvedValue({ok:false,status:"FAILED",error:"blocked"});expect((await GET(request("0 14 * * 1"))).status).toBe(503)});
});
