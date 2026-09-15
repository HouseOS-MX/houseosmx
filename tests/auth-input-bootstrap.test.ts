import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
const store=vi.hoisted(()=>({auth:vi.fn(),session:vi.fn(),list:vi.fn(),create:vi.fn()}));
vi.mock("@/server/house-store",()=>({consumeLoginAttempt:vi.fn(async()=>({allowed:true,retryAfterSeconds:0})),authenticateSession:store.auth,createSession:store.session,listAllUsers:store.list,createUser:store.create}));
import {POST as login} from "@/app/api/auth/login/route";
import {POST as bootstrap} from "@/app/api/auth/bootstrap/route";
const request=(body:string)=>new Request("https://synthetic.invalid/auth",{method:"POST",body});
beforeEach(()=>{vi.clearAllMocks();vi.stubEnv("VERCEL","");store.list.mockResolvedValue([]);store.auth.mockResolvedValue(null);});
afterEach(()=>vi.unstubAllEnvs());
describe("public authentication input boundaries",()=>{
 it.each(["{","null","[]","123","\"text\""])("rejects malformed/non-object %s before storage",async body=>{expect((await login(request(body))).status).toBe(400);expect(store.auth).not.toHaveBeenCalled();expect(store.session).not.toHaveBeenCalled();});
 it.each([{userCode:1,pin:"1234"},{userCode:"01",pin:1234},{userCode:"01",pin:"x".repeat(10000)},{userCode:"01",pin:"12x4"}])("rejects invalid credential shape without storage",async body=>{expect((await login(request(JSON.stringify(body)))).status).toBe(401);expect(store.auth).not.toHaveBeenCalled();});
 it("does not disclose whether a correctly shaped user exists",async()=>{const r=await login(request(JSON.stringify({userCode:"01",pin:"1234"})));expect(r.status).toBe(401);expect(await r.json()).toEqual({error:"User code or PIN is incorrect."});expect(store.session).not.toHaveBeenCalled();});
 it("preserves a valid login and HttpOnly session",async()=>{store.auth.mockResolvedValue({user:{id:"synthetic",role:"Reception"},session:{token:"synthetic-session",expiresAt:new Date("2099-01-01")}});const r=await login(request(JSON.stringify({userCode:"01",pin:"1234"})));expect(r.status).toBe(200);expect(r.headers.get("set-cookie")).toContain("HttpOnly");expect(store.auth).toHaveBeenCalledWith("01","1234");expect(store.session).not.toHaveBeenCalled();});
});
describe("first-owner bootstrap",()=>{
 it("is disabled on hosted Vercel even with no active users",async()=>{vi.stubEnv("VERCEL","1");expect((await bootstrap(request("{}"))).status).toBe(404);expect(store.list).not.toHaveBeenCalled();expect(store.create).not.toHaveBeenCalled();});
 it("does not reopen bootstrap when all existing users are inactive",async()=>{store.list.mockResolvedValue([{id:"existing",active:false}]);expect((await bootstrap(request("{}"))).status).toBe(409);expect(store.create).not.toHaveBeenCalled();});
});
