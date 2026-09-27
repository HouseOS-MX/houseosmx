import {beforeEach,describe,expect,it,vi} from "vitest";
import {rolePermissions,type AccessProfile} from "@/config/access/permissions";

const mocks=vi.hoisted(()=>({user:vi.fn(),profile:vi.fn(),list:vi.fn(),get:vi.fn(),propose:vi.fn(),proposeVersion:vi.fn(),publish:vi.fn(),retire:vi.fn(),classify:vi.fn()}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"synthetic-session"})}),headers:async()=>new Headers({host:"house.test"})}));
vi.mock("@/server/house-store",()=>({sessionUser:mocks.user}));
vi.mock("@/server/access-control",()=>({resolvedAccessProfileForUser:mocks.profile,permissionDenied:(permission:string)=>Response.json({ok:false,error:`Permission required: ${permission}.`},{status:403})}));
vi.mock("@/server/house-physics-store",()=>({listPhysicsRegistry:mocks.list,getPhysicsEntry:mocks.get,proposePhysics:mocks.propose,proposePhysicsVersion:mocks.proposeVersion,publishPhysics:mocks.publish,retirePhysics:mocks.retire,classifyPhysicsEvidence:mocks.classify}));
import {GET,POST} from "@/app/api/physics/registry/route";
const profile=(permissions:AccessProfile["permissions"]):AccessProfile=>({id:"test",label:"Test",mode:"USER",properties:["8335835769864192"],permissions});
const post=(body:unknown)=>POST(new Request("https://house.test/api/physics/registry",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}));

describe("House Physics server authorization",()=>{
 beforeEach(()=>{vi.clearAllMocks();mocks.user.mockResolvedValue({id:"u1",displayName:"Test Owner",role:"Owner"});mocks.profile.mockResolvedValue(profile(rolePermissions.Owner));mocks.list.mockResolvedValue([]);mocks.propose.mockResolvedValue({id:"v1"});mocks.publish.mockResolvedValue({id:"v1",governanceState:"PUBLISHED"});});
 it("requires authentication for registry reads",async()=>{mocks.user.mockResolvedValue(null);expect((await GET(new Request("https://house.test/api/physics/registry"))).status).toBe(401);expect(mocks.list).not.toHaveBeenCalled()});
 it("denies Reception at the route and performs no registry read",async()=>{mocks.profile.mockResolvedValue(profile(rolePermissions.Reception));expect((await GET(new Request("https://house.test/api/physics/registry"))).status).toBe(403);expect(mocks.list).not.toHaveBeenCalled()});
 it("allows GM reads without causing any write",async()=>{mocks.profile.mockResolvedValue(profile(rolePermissions["General Manager"]));const response=await GET(new Request("https://house.test/api/physics/registry")),body=await response.json();expect(response.status).toBe(200);expect(body.authority).toMatchObject({canView:true,canPropose:true,canClassify:true,canGovern:false,canRetire:false});expect(mocks.list).toHaveBeenCalledTimes(1);expect(mocks.propose).not.toHaveBeenCalled();expect(mocks.publish).not.toHaveBeenCalled()});
 it("allows Owner to create a draft proposal",async()=>{const response=await post({action:"PROPOSE",propositionKey:"PHYS-001",domain:"Bar",title:"Social pace",statement:"Statement",sourceType:"HUMAN_PROPOSAL"});expect(response.status).toBe(201);expect(mocks.propose).toHaveBeenCalledWith("8335835769864192",expect.objectContaining({propositionKey:"PHYS-001",actor:{id:"u1",name:"Test Owner",role:"Owner"}}))});
 it("denies GM publication before invoking persistence",async()=>{mocks.profile.mockResolvedValue(profile(rolePermissions["General Manager"]));expect((await post({action:"PUBLISH",propositionId:"p1",version:1})).status).toBe(403);expect(mocks.publish).not.toHaveBeenCalled()});
 it("denies Reception mutation before invoking persistence",async()=>{mocks.profile.mockResolvedValue(profile(rolePermissions.Reception));expect((await post({action:"PROPOSE",propositionKey:"PHYS-001"})).status).toBe(403);expect(mocks.propose).not.toHaveBeenCalled()});
});
