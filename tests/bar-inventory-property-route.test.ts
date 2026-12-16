import {beforeEach,describe,expect,it,vi} from "vitest";
const mocks=vi.hoisted(()=>({session:vi.fn(),profile:vi.fn(),read:vi.fn(),change:vi.fn()}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"existing-session"})})}));
vi.mock("@/server/house-store",()=>({sessionUser:mocks.session}));
vi.mock("@/server/access-control",()=>({resolvedAccessProfileForUser:mocks.profile}));
vi.mock("@/server/bar-inventory-standard",async()=>{const actual=await vi.importActual<typeof import("@/server/bar-inventory-standard")>("@/server/bar-inventory-standard");return {...actual,readBarInventoryStandard:mocks.read,changeBarInventoryStandard:mocks.change};});
import {GET,POST} from "@/app/api/bar/inventory-standard/route";
beforeEach(()=>{vi.clearAllMocks();mocks.session.mockResolvedValue({id:"B",displayName:"B",role:"Bar",active:true});mocks.profile.mockResolvedValue({permissions:["BAR_STOCK_VIEW"],properties:["8335835769864192"]});mocks.read.mockResolvedValue({revision:3,state:{published:{thresholds:[{minimum:4,ideal:12}]}}});mocks.change.mockResolvedValue({status:403,error:"Edit permission required"});});
const request=(property="8335835769864192")=>new Request(`https://houseos.test/api/bar/inventory-standard?propertyId=${property}`);
describe("authenticated inventory endpoint",()=>{
  it("returns the canonical saved thresholds to another view-only user without any initialization write",async()=>{const response=await GET(request()),body=await response.json();expect(response.status).toBe(200);expect(body.permissions).toEqual({read:true,edit:false,publish:false,thresholdEdit:false});expect(body.state.published.thresholds[0]).toEqual({minimum:4,ideal:12});expect(mocks.read).toHaveBeenCalledWith("8335835769864192");expect(mocks.change).not.toHaveBeenCalled();});
  it("denies another property before reading a document",async()=>{expect((await GET(request("ExampleB"))).status).toBe(403);expect(mocks.read).not.toHaveBeenCalled();});
  it("expired session returns 401 rather than cached thresholds",async()=>{mocks.session.mockResolvedValue(null);expect((await GET(request())).status).toBe(401);expect(mocks.read).not.toHaveBeenCalled();});
  it("authenticated user without inventory permission returns 403",async()=>{mocks.profile.mockResolvedValue({permissions:[],properties:"ALL"});expect((await GET(request())).status).toBe(403);});
  it("passes a command with the resolved property and server actor, never a creator predicate",async()=>{const r=await POST(new Request(request(),{method:"POST",body:JSON.stringify({action:"SAVE",expectedRevision:3,supplyUuid:"x",minimum:5,ideal:14})}));expect(r.status).toBe(403);expect(mocks.change).toHaveBeenCalledWith("8335835769864192",expect.any(Object),"B",expect.objectContaining({action:"SAVE"}),expect.objectContaining({id:"B",role:"Bar",active:true}));});
});

it('exposes threshold authority only for the actual active Owner with existing property edit grants',async()=>{
 mocks.profile.mockResolvedValue({permissions:['BAR_STOCK_VIEW','BAR_STANDARDS_EDIT'],properties:['8335835769864192']});
 expect((await (await GET(request())).json()).permissions).toMatchObject({edit:true,thresholdEdit:false});
 mocks.session.mockResolvedValue({id:'A',role:'Owner',active:true,displayName:'A'});expect((await (await GET(request())).json()).permissions.thresholdEdit).toBe(true);
 mocks.session.mockResolvedValue({id:'A',role:'Owner',active:false,displayName:'A'});expect((await (await GET(request())).json()).permissions.thresholdEdit).toBe(false);
});
