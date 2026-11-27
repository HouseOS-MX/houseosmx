vi.mock("@/server/access-control",()=>({resolvedAccessProfileForUser:async()=>({id:"synthetic",label:"Synthetic operational actor",mode:"USER",permissions:["FRONT_DESK_VIEW","HOUSEKEEPING_VIEW"],properties:["8335835769864192"]})}));
import {beforeEach,describe,expect,it,vi} from "vitest";
import {CloudbedsSourceError} from "@/server/cloudbeds-request";

const state=vi.hoisted(()=>({error:null as Error|null}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"synthetic"})})}));
vi.mock("@/server/house-store",()=>({sessionUser:async()=>({id:"synthetic-user"})}));
vi.mock("@/server/cloudbeds-operations",()=>({getCloudbedsOperationsQueue:async()=>{if(state.error)throw state.error;return{ok:true,date:"2026-09-10",turnover:[]}}}));
vi.mock("@/server/room-move-work-state",()=>({persistRoomMoveWorkInvalidations:async()=>undefined}));
import {GET} from "@/app/api/integrations/cloudbeds/operations/route";

describe("Cloudbeds route failure transport",()=>{
 beforeEach(()=>{state.error=null;});
 it("preserves an identifiable upstream failure category",async()=>{state.error=new CloudbedsSourceError("CLOUDBEDS_TIMEOUT","TIMEOUT","Cloudbeds timed out.",504);const response=await GET(new Request('https://isolated.invalid/api/integrations/cloudbeds/operations'));expect(response.status).toBe(503);expect(await response.json()).toMatchObject({ok:false,source:"cloudbeds",sourceStatus:"TIMEOUT",code:"CLOUDBEDS_TIMEOUT"});});
 it("keeps an unclassified failure explicitly unknown",async()=>{state.error=new Error("unexpected");const response=await GET(new Request('https://isolated.invalid/api/integrations/cloudbeds/operations'));expect(response.status).toBe(503);expect(await response.json()).toMatchObject({ok:false,source:"cloudbeds",sourceStatus:"UNKNOWN",code:"CLOUDBEDS_UNKNOWN_FAILURE"});});
});

