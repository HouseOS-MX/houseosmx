import {expect,it,vi} from "vitest";
import {RequirementReadinessError,RequirementCreationTimeError} from "@/domain/requirement-readiness";
const state=vi.hoisted(()=>({error:null as Error|null}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"synthetic"})})}));
vi.mock("@/server/house-store",()=>({sessionUser:async()=>({id:"synthetic-user"})}));
vi.mock("@/server/front-desk-automation",()=>({runFrontDeskAutomation:async()=>{if(state.error)throw state.error;return{ok:true};}}));
import {POST} from "@/app/api/front-desk/automation/route";
it("returns incomplete feedback with the exact source and unchanged raw deadline",async()=>{
 state.error=new RequirementReadinessError([{code:"AMBIGUOUS_HISTORICAL_DEADLINE",status:"UNRESOLVED",sourceRef:"SYNTHETIC-SOURCE",rawDeadline:"Today"}]);
 const response=await POST();expect(response.status).toBe(409);
 expect(await response.json()).toMatchObject({ok:false,readiness:"INCOMPLETE",code:"REQUIREMENT_DEADLINE_UNRESOLVED",issues:[{sourceRef:"SYNTHETIC-SOURCE",rawDeadline:"Today"}]});
});
it("distinguishes missing original creation time in HTTP feedback",async()=>{
 state.error=new RequirementCreationTimeError("SYNTHETIC-UNDATED","01:30 PM");
 const response=await POST();expect(response.status).toBe(409);
 expect(await response.json()).toMatchObject({ok:false,code:"INVALID_CREATION_TIMESTAMP",sourceRef:"SYNTHETIC-UNDATED"});
});
it("reports complete only when reconciliation actually completes",async()=>{
 state.error=null;expect(await (await POST()).json()).toEqual({ok:true});
});
