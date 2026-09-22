import {beforeEach,describe,expect,it,vi} from "vitest";
const mocks=vi.hoisted(()=>({authenticate:vi.fn(),createSession:vi.fn(),destroySession:vi.fn(),sessionUser:vi.fn(),activate:vi.fn(),disable:vi.fn(),isAcceptance:vi.fn()}));
vi.mock("@/server/house-store",()=>({authenticateUser:mocks.authenticate,createSession:mocks.createSession,destroySession:mocks.destroySession,sessionUser:mocks.sessionUser}));
vi.mock("@/server/acceptance-auth",()=>({activateAcceptanceOwner:mocks.activate,disableAcceptanceOwner:mocks.disable,isAcceptanceOwner:mocks.isAcceptance}));
vi.mock("@/server/provider-errors",()=>({providerUnavailableResponse:()=>Response.json({error:"Unavailable"},{status:503})}));
import {POST as login} from "@/app/api/auth/login/route";
import {POST as logout} from "@/app/api/auth/logout/route";

const ordinary={id:"ordinary",userCode:"11",displayName:"Ordinary Owner",role:"Owner",active:true};
const acceptance={id:"acceptance",userCode:"91",displayName:"Atlas Isolated Acceptance Owner",role:"Owner",active:true};
const session={token:"synthetic-token",expiresAt:new Date("2026-09-29T00:00:00.000Z")};
beforeEach(()=>{vi.clearAllMocks();mocks.authenticate.mockResolvedValue(null);mocks.createSession.mockResolvedValue(session);mocks.activate.mockResolvedValue(null);mocks.disable.mockResolvedValue(false);mocks.isAcceptance.mockImplementation((user:{id:string}|null)=>user?.id==="acceptance")});
describe("normal login acceptance fixture lifecycle",()=>{
  it("preserves ordinary user authentication",async()=>{mocks.authenticate.mockResolvedValue(ordinary);const response=await login(new Request("https://isolated.example/api/auth/login",{method:"POST",body:JSON.stringify({userCode:"11",pin:"0000"})}));expect(response.status).toBe(200);expect(mocks.createSession).toHaveBeenCalledWith(ordinary.id);expect(mocks.activate).not.toHaveBeenCalled()});
  it("routes even an already-active acceptance fixture through single-session activation",async()=>{mocks.authenticate.mockResolvedValue(acceptance);mocks.activate.mockResolvedValue({user:acceptance,session});const response=await login(new Request("https://isolated.example/api/auth/login",{method:"POST",body:JSON.stringify({userCode:"91",pin:"0000"})}));expect(response.status).toBe(200);expect(mocks.activate).toHaveBeenCalled();expect(mocks.createSession).not.toHaveBeenCalled()});
  it("keeps invalid credentials denied",async()=>{const response=await login(new Request("https://isolated.example/api/auth/login",{method:"POST",body:JSON.stringify({userCode:"91",pin:"0000"})}));expect(response.status).toBe(401);expect(response.headers.get("set-cookie")).toBeNull()});
  it("disables and revokes the acceptance fixture on logout",async()=>{mocks.sessionUser.mockResolvedValue(acceptance);mocks.disable.mockResolvedValue(true);const response=await logout(new Request("https://isolated.example/api/auth/logout",{method:"POST",headers:{cookie:"houseos_session=synthetic-token"}}));expect(response.status).toBe(200);expect(mocks.disable).toHaveBeenCalledWith(acceptance);expect(mocks.destroySession).not.toHaveBeenCalled();expect(response.headers.get("set-cookie")).toContain("Max-Age=0")});
  it("preserves ordinary logout behavior",async()=>{mocks.sessionUser.mockResolvedValue(ordinary);const response=await logout(new Request("https://isolated.example/api/auth/logout",{method:"POST",headers:{cookie:"houseos_session=synthetic-token"}}));expect(response.status).toBe(200);expect(mocks.destroySession).toHaveBeenCalledWith("synthetic-token")});
});
