vi.mock("@/server/access-control",()=>({resolvedAccessProfileForUser:async()=>({id:"synthetic",label:"Synthetic operational actor",mode:"USER",permissions:["FRONT_DESK_VIEW","HOUSEKEEPING_VIEW"],properties:["8335835769864192"]})}));
import {beforeEach,expect,it,vi} from "vitest";
const state=vi.hoisted(()=>({error:null as Error|null,authenticated:true,receipt:null as Record<string,unknown>|null,producer:vi.fn()}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"synthetic"})})}));
vi.mock("@/server/house-store",()=>({sessionUser:async()=>state.authenticated?{id:"synthetic-user"}:null}));
vi.mock("@/server/front-desk-automation",()=>({runFrontDeskAutomation:state.producer}));
vi.mock('@/server/scheduled-operational-status',()=>({readScheduledOperationalReceipt:async()=>{if(state.error)throw state.error;return state.receipt}}));
import {POST} from "@/app/api/front-desk/automation/route";
beforeEach(()=>{state.error=null;state.authenticated=true;state.receipt=null;vi.clearAllMocks()});
it("retains saved creation-time quarantine in HTTP feedback without recalculating it",async()=>{
 state.receipt={state:'CURRENT',confirmedAt:'2026-11-09T20:00:00Z',value:{ok:true,readiness:'INCOMPLETE',issues:[{code:'UNRESOLVED_CREATION_TIMESTAMP',sourceRef:'SYNTHETIC-UNDATED',rawCreation:'01:30 PM'}]}};
 const response=await POST();expect(response.status).toBe(200);
 expect(await response.json()).toMatchObject({ok:true,readiness:'INCOMPLETE',issues:[{code:'UNRESOLVED_CREATION_TIMESTAMP',sourceRef:'SYNTHETIC-UNDATED'}]});expect(state.producer).not.toHaveBeenCalled();
});
it("reports complete only from a confirmed saved producer result",async()=>{
 expect((await POST()).status).toBe(503);state.receipt={state:'CURRENT',confirmedAt:'2026-11-09T20:00:00Z',value:{ok:true,readiness:'COMPLETE',issues:[]}};
 expect(await(await POST()).json()).toMatchObject({ok:true,readiness:'COMPLETE'});expect(state.producer).not.toHaveBeenCalled();
});

it("keeps storage failure blocking without exposing private infrastructure details",async()=>{
 state.error=new Error("Synthetic private storage failure");const response=await POST();expect(response.status).toBe(503);expect(await response.json()).toMatchObject({ok:false,error:'Saved Front Desk controls are unavailable.'});expect(state.producer).not.toHaveBeenCalled();
});
it("does not fabricate success when the scheduled authoritative source has no receipt",async()=>{
 const response=await POST();expect(response.status).toBe(503);expect(await response.json()).toMatchObject({ok:false});expect(state.producer).not.toHaveBeenCalled();
});
it("does not turn unauthenticated requests into incomplete success",async()=>{
 state.authenticated=false;expect((await POST()).status).toBe(401);expect(state.producer).not.toHaveBeenCalled();
});
