import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";

const mocks=vi.hoisted(()=>({
  authenticate:vi.fn(),countSessions:vi.fn(),createSession:vi.fn(),createUser:vi.fn(),destroySessions:vi.fn(),listUsers:vi.fn(),resetPin:vi.fn(),updateUser:vi.fn(),getAssignment:vi.fn(),setAssignment:vi.fn(),setAtlasAccess:vi.fn(),atlasAllowed:vi.fn(),
}));
vi.mock("@/server/house-store",()=>({authenticateUserAnyState:mocks.authenticate,countUserSessions:mocks.countSessions,createSession:mocks.createSession,createUser:mocks.createUser,destroyUserSessions:mocks.destroySessions,listAllUsers:mocks.listUsers,resetUserPin:mocks.resetPin,updateUserProfile:mocks.updateUser}));
vi.mock("@/server/access-assignments",()=>({getUserAccessAssignment:mocks.getAssignment,setUserAccessAssignment:mocks.setAssignment}));
vi.mock("@/server/atlas-store",()=>({atlasAccessAllowed:mocks.atlasAllowed,setAtlasAccessEnabled:mocks.setAtlasAccess}));
import {ACCEPTANCE_OWNER_NAME,acceptanceFixtureStatus,acceptanceIsolationState,activateAcceptanceOwner,disableAcceptanceOwner,provisionAcceptanceOwner} from "@/server/acceptance-auth";

const fixture={id:"acceptance-owner",userCode:"91",displayName:ACCEPTANCE_OWNER_NAME,role:"Owner",active:false,createdAt:"2026-09-22T00:00:00.000Z"};
const isolate=()=>{process.env.VERCEL="1";process.env.VERCEL_ENV="preview";process.env.VERCEL_TARGET_ENV="houseos-isolated-preview";process.env.SUPABASE_URL="https://ibpervapzxpkpxhuownv.supabase.co";process.env.HOUSEOS_ACCEPTANCE_PROVISIONING_ENABLED="true"};

beforeEach(()=>{vi.clearAllMocks();isolate();mocks.listUsers.mockResolvedValue([]);mocks.destroySessions.mockResolvedValue(undefined);mocks.updateUser.mockImplementation(async(_id:string,input:Record<string,unknown>)=>({...fixture,...input}));mocks.setAssignment.mockResolvedValue({});mocks.setAtlasAccess.mockResolvedValue(undefined);mocks.atlasAllowed.mockResolvedValue(false);mocks.countSessions.mockResolvedValue(0)});
afterEach(()=>{for(const key of ["VERCEL","VERCEL_ENV","VERCEL_TARGET_ENV","SUPABASE_URL","NEXT_PUBLIC_SUPABASE_URL","HOUSEOS_ACCEPTANCE_PROVISIONING_ENABLED"])delete process.env[key]});

describe("isolated acceptance authentication",()=>{
  it("fails closed outside the exact custom environment and project",()=>{
    expect(acceptanceIsolationState().isolated).toBe(true);
    process.env.VERCEL_ENV="production";expect(acceptanceIsolationState().isolated).toBe(false);
    process.env.VERCEL_ENV="preview";process.env.SUPABASE_URL="https://production-project.supabase.co";expect(acceptanceIsolationState().isolated).toBe(false);
    process.env.SUPABASE_URL="https://ibpervapzxpkpxhuownv.supabase.co";process.env.VERCEL_TARGET_ENV="preview";expect(acceptanceIsolationState().isolated).toBe(false);
  });

  it("creates the one fixture disabled, assigns Owner defaults, and leaves zero sessions",async()=>{
    const pin=String(Math.floor(1000+Math.random()*9000));mocks.createUser.mockResolvedValue(fixture);
    await expect(provisionAcceptanceOwner(fixture.userCode,pin)).resolves.toEqual({created:true});
    expect(mocks.createUser).toHaveBeenCalledWith(ACCEPTANCE_OWNER_NAME,"Owner",pin,fixture.userCode,{active:false});
    expect(mocks.setAssignment).toHaveBeenCalledWith(fixture.id,{permissions:"ROLE_DEFAULT",properties:"ALL"},"ISOLATED ACCEPTANCE PROVISIONING");
    expect(mocks.setAtlasAccess).toHaveBeenCalledWith(fixture.id,false);expect(mocks.destroySessions).toHaveBeenCalledWith(fixture.id);expect(mocks.updateUser).toHaveBeenLastCalledWith(fixture.id,{active:false});
  });

  it("resets only the established identity while disabled",async()=>{
    const pin=String(Math.floor(1000+Math.random()*9000));mocks.listUsers.mockResolvedValue([fixture]);
    await expect(provisionAcceptanceOwner(fixture.userCode,pin)).resolves.toEqual({created:false});
    expect(mocks.resetPin).toHaveBeenCalledWith(fixture.id,pin);expect(mocks.createUser).not.toHaveBeenCalled();expect(mocks.destroySessions).toHaveBeenCalledWith(fixture.id);
  });

  it("enables the verified fixture, replaces sessions, and creates one fresh session",async()=>{
    const pin=String(Math.floor(1000+Math.random()*9000));mocks.authenticate.mockResolvedValue(fixture);mocks.listUsers.mockResolvedValue([fixture]);mocks.getAssignment.mockResolvedValue({permissions:"ROLE_DEFAULT",properties:"ALL"});mocks.createSession.mockResolvedValue({token:"synthetic-session",expiresAt:new Date("2026-09-29T00:00:00.000Z")});
    const result=await activateAcceptanceOwner(fixture.userCode,pin);
    expect(result?.user.active).toBe(true);expect(mocks.destroySessions).toHaveBeenCalledWith(fixture.id);expect(mocks.setAtlasAccess).toHaveBeenCalledWith(fixture.id,true);expect(mocks.createSession).toHaveBeenCalledWith(fixture.id);
  });

  it("rejects a fixture whose deterministic Owner assignment is missing",async()=>{
    mocks.authenticate.mockResolvedValue(fixture);mocks.listUsers.mockResolvedValue([fixture]);mocks.getAssignment.mockResolvedValue(null);
    await expect(activateAcceptanceOwner(fixture.userCode,"0000")).resolves.toBeNull();expect(mocks.updateUser).not.toHaveBeenCalled();expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("disables the fixture and revokes every session",async()=>{
    mocks.listUsers.mockResolvedValue([{...fixture,active:true}]);await expect(disableAcceptanceOwner({...fixture,active:true})).resolves.toBe(true);
    expect(mocks.updateUser).toHaveBeenCalledWith(fixture.id,{active:false});expect(mocks.setAtlasAccess).toHaveBeenCalledWith(fixture.id,false);expect(mocks.destroySessions).toHaveBeenCalledWith(fixture.id);
  });

  it("reports inactive and zero-session cleanup state without credential data",async()=>{
    mocks.listUsers.mockResolvedValue([fixture]);expect(await acceptanceFixtureStatus()).toEqual({exists:true,unambiguous:true,active:false,atlasEnabled:false,sessions:0});
  });
});
