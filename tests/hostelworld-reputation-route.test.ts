import {beforeEach,describe,expect,it,vi} from "vitest";

const mocks=vi.hoisted(()=>({session:vi.fn(),permission:vi.fn(),read:vi.fn(),append:vi.fn()}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"synthetic"})})}));
vi.mock("@/server/access-control",()=>({
  userHasPermissionResolved:mocks.permission,
  permissionDenied:(permission:string)=>Response.json({ok:false,error:`Permission required: ${permission}.`},{status:403}),
}));
vi.mock("@/server/house-store",()=>({sessionUser:mocks.session}));
vi.mock("@/server/hostelworld-reputation",()=>({readHostelworldReputation:mocks.read,appendHostelworldSnapshot:mocks.append}));
import {GET,POST} from "@/app/api/operations/reputation/hostelworld/route";

const record={revision:1,updatedAt:"2026-09-14T14:00:00Z",latest:null,previous:null,freshness:"UNAVAILABLE",state:{snapshots:[]}};
const post=()=>POST(new Request("http://localhost/api/operations/reputation/hostelworld",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({propertyId:"8335835769864192",rating:9.4,reviewCount:1244,observedDate:"2026-09-14",sourceUrl:"https://www.hostelworld.com/hostels/p/323772/apapacho/"})}));

describe("Hostelworld reputation authorization",()=>{
  beforeEach(()=>{vi.clearAllMocks();mocks.session.mockResolvedValue({id:"owner",displayName:"Owner"});mocks.read.mockResolvedValue(record);mocks.permission.mockImplementation(async(_:unknown,permission:string)=>permission==="HOUSE_OVERVIEW_VIEW"||permission==="REPUTATION_SNAPSHOT_CREATE")});
  it("lets an Overview viewer read but reports their write capability separately",async()=>{mocks.permission.mockImplementation(async(_:unknown,permission:string)=>permission==="HOUSE_OVERVIEW_VIEW");const response=await GET();expect(response.status).toBe(200);expect(await response.json()).toMatchObject({ok:true,canCreate:false,freshness:"UNAVAILABLE"})});
  it("denies ordinary Front Desk writes before persistence",async()=>{mocks.permission.mockImplementation(async(_:unknown,permission:string)=>permission==="HOUSE_OVERVIEW_VIEW");expect((await post()).status).toBe(403);expect(mocks.append).not.toHaveBeenCalled()});
  it("allows reputation snapshot authority to append with the server session actor",async()=>{mocks.append.mockResolvedValue({ok:true,snapshot:{id:"HW-1"}});const response=await post();expect(response.status).toBe(201);expect(mocks.append).toHaveBeenCalledWith(expect.anything(),{id:"owner",name:"Owner"})});
  it("makes an exact duplicate a visible 409 without false success",async()=>{mocks.append.mockResolvedValue({ok:false,code:"DUPLICATE",message:"That exact Hostelworld observation is already retained."});const response=await post();expect(response.status).toBe(409);expect(await response.json()).toMatchObject({ok:false,code:"DUPLICATE"})});
  it("requires authentication for reads and writes",async()=>{mocks.session.mockResolvedValue(null);expect((await GET()).status).toBe(401);expect((await post()).status).toBe(401)});
});
