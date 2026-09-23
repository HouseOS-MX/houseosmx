import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";

const mocks=vi.hoisted(()=>({
  authenticate:vi.fn(),countSessions:vi.fn(),createSession:vi.fn(),createUser:vi.fn(),destroySessions:vi.fn(),getDocument:vi.fn(),listUsers:vi.fn(),resetPin:vi.fn(),updateUser:vi.fn(),getAssignment:vi.fn(),setAssignment:vi.fn(),setAtlasAccess:vi.fn(),atlasAllowed:vi.fn(),
}));
vi.mock("@/server/house-store",()=>({authenticateUserAnyState:mocks.authenticate,countUserSessions:mocks.countSessions,createSession:mocks.createSession,createUser:mocks.createUser,destroyUserSessions:mocks.destroySessions,getSharedDocument:mocks.getDocument,listAllUsers:mocks.listUsers,resetUserPin:mocks.resetPin,updateUserProfile:mocks.updateUser}));
vi.mock("@/server/access-assignments",()=>({getUserAccessAssignment:mocks.getAssignment,setUserAccessAssignment:mocks.setAssignment}));
vi.mock("@/server/atlas-store",()=>({atlasAccessAllowed:mocks.atlasAllowed,setAtlasAccessEnabled:mocks.setAtlasAccess}));
import {ACCEPTANCE_FIXTURES,acceptanceFixtureStatus,acceptanceIsolationState,acceptanceProvisioningAvailable,activateAcceptanceFixture,disableAcceptanceFixture,provisionAcceptanceFixtureSet,provisionAndActivateAcceptanceFixture,type AcceptanceFixtureKey} from "@/server/acceptance-auth";

const base={createdAt:"2026-09-22T00:00:00.000Z"};
const row=(key:AcceptanceFixtureKey,active=false)=>({id:`fixture-${key.toLowerCase()}`,userCode:String(91+Object.keys(ACCEPTANCE_FIXTURES).indexOf(key)),displayName:ACCEPTANCE_FIXTURES[key].name,role:ACCEPTANCE_FIXTURES[key].role,active,...base});
const isolate=()=>{process.env.VERCEL="1";process.env.VERCEL_ENV="preview";process.env.VERCEL_TARGET_ENV="houseos-isolated-preview";process.env.SUPABASE_URL="https://ibpervapzxpkpxhuownv.supabase.co";process.env.HOUSEOS_ACCEPTANCE_PROVISIONING_ENABLED="true"};

beforeEach(()=>{
  vi.clearAllMocks();isolate();
  mocks.getDocument.mockResolvedValue({state:{enabled:true}});mocks.listUsers.mockResolvedValue([]);mocks.destroySessions.mockResolvedValue(undefined);
  mocks.createUser.mockImplementation(async(name:string,role:string,_pin:string)=>({id:`new-${name}`,userCode:"99",displayName:name,role,active:false,...base}));
  mocks.updateUser.mockImplementation(async(id:string,input:Record<string,unknown>)=>({id,userCode:"99",displayName:"fixture",role:"Owner",active:false,...base,...input}));
  mocks.setAssignment.mockResolvedValue({});mocks.setAtlasAccess.mockResolvedValue(undefined);mocks.atlasAllowed.mockResolvedValue(false);mocks.countSessions.mockResolvedValue(0);
});
afterEach(()=>{for(const key of ["VERCEL","VERCEL_ENV","VERCEL_TARGET_ENV","SUPABASE_URL","NEXT_PUBLIC_SUPABASE_URL","HOUSEOS_ACCEPTANCE_PROVISIONING_ENABLED"])delete process.env[key]});

describe("isolated acceptance authentication",()=>{
  it("fails closed outside the exact custom environment and project",()=>{
    expect(acceptanceIsolationState().isolated).toBe(true);
    process.env.VERCEL_ENV="production";expect(acceptanceIsolationState().isolated).toBe(false);
    process.env.VERCEL_ENV="preview";process.env.SUPABASE_URL="https://production-project.supabase.co";expect(acceptanceIsolationState().isolated).toBe(false);
    process.env.SUPABASE_URL="https://ibpervapzxpkpxhuownv.supabase.co";process.env.VERCEL_TARGET_ENV="preview";expect(acceptanceIsolationState().isolated).toBe(false);
  });

  it("requires both the build-time capability and the runtime control switch",async()=>{
    await expect(acceptanceProvisioningAvailable()).resolves.toBe(true);
    process.env.HOUSEOS_ACCEPTANCE_PROVISIONING_ENABLED="false";await expect(acceptanceProvisioningAvailable()).resolves.toBe(false);
    process.env.HOUSEOS_ACCEPTANCE_PROVISIONING_ENABLED="true";mocks.getDocument.mockResolvedValue({state:{enabled:false}});await expect(acceptanceProvisioningAvailable()).resolves.toBe(false);
  });

  it("creates exactly the stable five-fixture set disabled with deterministic roles",async()=>{
    const credentials=await provisionAcceptanceFixtureSet();
    expect(credentials.size).toBe(5);expect(mocks.createUser).toHaveBeenCalledTimes(5);
    for(const [key,definition] of Object.entries(ACCEPTANCE_FIXTURES) as Array<[AcceptanceFixtureKey,(typeof ACCEPTANCE_FIXTURES)[AcceptanceFixtureKey]]>){
      expect(mocks.createUser).toHaveBeenCalledWith(definition.name,definition.role,expect.stringMatching(/^\d{4}$/),undefined,{active:false});
      const credential=credentials.get(key);expect(credential?.pin).toMatch(/^\d{4}$/);expect(credential?.userCode).toBe("99");
    }
    expect(mocks.setAssignment).toHaveBeenCalledTimes(5);expect(mocks.setAtlasAccess).toHaveBeenCalledTimes(5);expect(mocks.destroySessions).toHaveBeenCalledTimes(5);
  });

  it("resets only the selected fixture after the permanent set exists so other sessions survive",async()=>{
    const fixtures=(Object.keys(ACCEPTANCE_FIXTURES) as AcceptanceFixtureKey[]).map(key=>row(key)),gm=fixtures.find(user=>user.displayName===ACCEPTANCE_FIXTURES.GM.name)!;
    mocks.listUsers.mockResolvedValue(fixtures);mocks.authenticate.mockResolvedValue(gm);mocks.getAssignment.mockResolvedValue({permissions:"ROLE_DEFAULT",properties:"ALL"});mocks.updateUser.mockImplementation(async(id:string,input:Record<string,unknown>)=>({...fixtures.find(user=>user.id===id)!,...input}));mocks.createSession.mockResolvedValue({token:"synthetic-session",expiresAt:new Date("2026-09-29T00:00:00.000Z")});
    await expect(provisionAndActivateAcceptanceFixture("GM")).resolves.toMatchObject({user:{id:gm.id,active:true}});
    expect(mocks.createUser).not.toHaveBeenCalled();expect(mocks.resetPin).toHaveBeenCalledTimes(1);expect(mocks.resetPin).toHaveBeenCalledWith(gm.id,expect.stringMatching(/^\d{4}$/));
    expect(mocks.destroySessions).toHaveBeenCalledTimes(3);expect(mocks.destroySessions).toHaveBeenCalledWith(gm.id);expect(mocks.destroySessions).not.toHaveBeenCalledWith(fixtures.find(user=>user.displayName===ACCEPTANCE_FIXTURES.OWNER.name)!.id);
  });

  it.each(["OWNER","GM"] as AcceptanceFixtureKey[])("enables Atlas for the %s fixture only during its session",async key=>{
    const fixture=row(key);mocks.authenticate.mockResolvedValue(fixture);mocks.listUsers.mockResolvedValue([fixture]);mocks.getAssignment.mockResolvedValue({permissions:"ROLE_DEFAULT",properties:"ALL"});mocks.updateUser.mockResolvedValue({...fixture,active:true});mocks.createSession.mockResolvedValue({token:"synthetic-session",expiresAt:new Date("2026-09-29T00:00:00.000Z")});
    const result=await activateAcceptanceFixture(fixture.userCode,"0000");
    expect(result?.user.active).toBe(true);expect(mocks.destroySessions).toHaveBeenCalledWith(fixture.id);expect(mocks.setAtlasAccess).toHaveBeenCalledWith(fixture.id,true);expect(mocks.createSession).toHaveBeenCalledWith(fixture.id);
  });

  it.each(["RECEPTION","DISABLED_OWNER","ORDINARY"] as AcceptanceFixtureKey[])("keeps Atlas disabled for the %s fixture",async key=>{
    const fixture=row(key);mocks.authenticate.mockResolvedValue(fixture);mocks.listUsers.mockResolvedValue([fixture]);mocks.getAssignment.mockResolvedValue({permissions:"ROLE_DEFAULT",properties:"ALL"});mocks.updateUser.mockResolvedValue({...fixture,active:true});mocks.createSession.mockResolvedValue({token:"synthetic-session",expiresAt:new Date("2026-09-29T00:00:00.000Z")});
    await activateAcceptanceFixture(fixture.userCode,"0000");expect(mocks.setAtlasAccess).toHaveBeenCalledWith(fixture.id,false);
  });

  it("rejects a fixture whose deterministic assignment is missing",async()=>{
    const fixture=row("OWNER");mocks.authenticate.mockResolvedValue(fixture);mocks.listUsers.mockResolvedValue([fixture]);mocks.getAssignment.mockResolvedValue(null);
    await expect(activateAcceptanceFixture(fixture.userCode,"0000")).resolves.toBeNull();expect(mocks.updateUser).not.toHaveBeenCalled();expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("disables any fixed fixture and revokes every session",async()=>{
    const fixture=row("GM",true);mocks.listUsers.mockResolvedValue([fixture]);await expect(disableAcceptanceFixture(fixture)).resolves.toBe(true);
    expect(mocks.updateUser).toHaveBeenCalledWith(fixture.id,{active:false});expect(mocks.setAtlasAccess).toHaveBeenCalledWith(fixture.id,false);expect(mocks.destroySessions).toHaveBeenCalledWith(fixture.id);
  });

  it("reports complete zero-session cleanup without credential data",async()=>{
    mocks.listUsers.mockResolvedValue((Object.keys(ACCEPTANCE_FIXTURES) as AcceptanceFixtureKey[]).map(key=>row(key)));
    const status=await acceptanceFixtureStatus();expect(status.complete).toBe(true);expect(status.fixtures).toHaveLength(5);expect(status.totalSessions).toBe(0);
    expect(JSON.stringify(status)).not.toMatch(/pin|token|userCode/i);
  });
});
