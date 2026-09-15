import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import type {Position} from "@/config/access/permissions";
import {ProviderUnavailableError} from "@/server/provider-errors";
const s=vi.hoisted(()=>({user:null as null|{id:string;role:Position},sessionError:null as Error|null,assignment:null as unknown,revenue:vi.fn(),parrot:vi.fn(),fetch:vi.fn()}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"synthetic-session"})})}));
vi.mock("@/server/house-store",()=>({sessionUser:async()=>{if(s.sessionError)throw s.sessionError;return s.user}}));
vi.mock("@/server/access-assignments",()=>({getUserAccessAssignment:async()=>s.assignment}));
vi.mock("@/server/revenue-strategy",()=>({getRevenueStrategyReadModel:s.revenue}));
vi.mock("@/server/parrot",()=>({getParrotHealth:s.parrot}));
import {GET as cloudbeds} from "@/app/api/integrations/cloudbeds/health/route";
import {GET as parrot} from "@/app/api/integrations/parrot/health/route";
import {GET as revenue} from "@/app/api/revenue/opportunities/route";
beforeEach(()=>{vi.clearAllMocks();s.user=null;s.sessionError=null;s.assignment=null;vi.stubEnv("CLOUDBEDS_API_KEY","synthetic-provider-key");vi.stubGlobal("fetch",s.fetch);s.fetch.mockResolvedValue(Response.json({data:[]}));s.parrot.mockResolvedValue({stores:[]});s.revenue.mockResolvedValue({ok:true,inventory:[],upgradeOpportunities:[]});});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
const noProvider=()=>{expect(s.fetch).not.toHaveBeenCalled();expect(s.parrot).not.toHaveBeenCalled();expect(s.revenue).not.toHaveBeenCalled();};
describe("sensitive reads use existing resolved permissions before provider calls",()=>{
 it.each([cloudbeds,parrot,revenue])("denies anonymous access",async route=>{expect((await route()).status).toBe(401);noProvider();});
 it("fails authentication closed with a safe 503 during a provider outage",async()=>{s.sessionError=new ProviderUnavailableError({code:"SUPABASE_ORIGIN_UNAVAILABLE",status:522,message:"private synthetic response",requestId:"synthetic-request",durationMs:1});for(const route of [cloudbeds,parrot,revenue]){const r=await route();expect(r.status).toBe(503);const body=await r.text();expect(body).toContain("AUTH_PROVIDER_UNAVAILABLE");expect(body).not.toContain("private synthetic response");}noProvider();});
 it.each(["Owner","General Manager","Operations Manager","Front Desk Lead","Reception","Cleaning Lead","Cleaning","Bar Manager","Bar","Night Staff","Maintenance","Volunteer"] as Position[])("enforces %s role on the full guest-bearing revenue response",async role=>{
  s.user={id:"synthetic",role};const allowed=["Owner","General Manager","Operations Manager","Front Desk Lead","Reception"].includes(role);expect((await revenue()).status).toBe(allowed?200:403);expect(s.revenue).toHaveBeenCalledTimes(allowed?1:0);
 });
 it.each(["Owner","General Manager","Reception"] as Position[])("enforces %s integration-health permission",async role=>{s.user={id:"synthetic",role};const allowed=role==="Owner";expect((await cloudbeds()).status).toBe(allowed?200:403);expect((await parrot()).status).toBe(allowed?200:403);if(!allowed)noProvider();});
 it("denies even Owner when explicit property scope excludes this property",async()=>{s.user={id:"synthetic",role:"Owner"};s.assignment={permissions:"ALL",properties:["SYNTHETIC-OTHER"]};for(const route of [cloudbeds,parrot,revenue])expect((await route()).status).toBe(403);noProvider();});
 it("honors an explicit integration-health grant without granting reservation access",async()=>{s.user={id:"synthetic",role:"Reception"};s.assignment={permissions:["INTEGRATION_HEALTH_VIEW"],properties:["8335835769864192"]};expect((await parrot()).status).toBe(200);expect((await revenue()).status).toBe(403);expect(s.revenue).not.toHaveBeenCalled();});
});
