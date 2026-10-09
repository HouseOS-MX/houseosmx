vi.mock("@/server/access-control",()=>({resolvedAccessProfileForUser:async()=>({id:"synthetic",label:"Synthetic operational actor",mode:"USER",permissions:["FRONT_DESK_VIEW","HOUSEKEEPING_VIEW"],properties:["8335835769864192"]})}));
import {expect,it,vi} from "vitest";
import {RequirementCreationTimeError} from "@/domain/requirement-readiness";
const state=vi.hoisted(()=>({error:null as Error|null,authenticated:true}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"synthetic"})})}));
vi.mock("@/server/house-store",()=>({sessionUser:async()=>state.authenticated?{id:"synthetic-user"}:null}));
vi.mock("@/server/front-desk-automation",()=>({runFrontDeskAutomation:async()=>{if(state.error)throw state.error;return{ok:true};}}));
import {POST} from "@/app/api/front-desk/automation/route";
import {CloudbedsUnavailableError} from "@/server/cloudbeds-request";
it("distinguishes missing original creation time in HTTP feedback",async()=>{
 state.error=new RequirementCreationTimeError("SYNTHETIC-UNDATED","01:30 PM");
 const response=await POST();expect(response.status).toBe(409);
 expect(await response.json()).toMatchObject({ok:false,code:"INVALID_CREATION_TIMESTAMP",sourceRef:"SYNTHETIC-UNDATED"});
});
it("reports complete only when reconciliation actually completes",async()=>{
 state.error=null;expect(await (await POST()).json()).toEqual({ok:true});
});

it("keeps unexpected infrastructure failure blocking",async()=>{
 state.error=new Error("Synthetic storage unavailable");const response=await POST();expect(response.status).toBe(503);expect(await response.json()).toMatchObject({ok:false,error:"Front Desk automation unavailable."});
});
it("retains unavailable authoritative Cloudbeds semantics",async()=>{
 state.error=new CloudbedsUnavailableError(30,true);const response=await POST();expect(response.status).toBe(503);expect(response.headers.get("retry-after")).toBe("30");expect(await response.json()).toMatchObject({ok:false,code:"CLOUDBEDS_RATE_LIMITED"});
});
it("does not turn unauthenticated requests into incomplete success",async()=>{
 state.authenticated=false;const response=await POST();expect(response.status).toBe(401);state.authenticated=true;
});
