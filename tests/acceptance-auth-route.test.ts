import {beforeEach,describe,expect,it,vi} from "vitest";
const mocks=vi.hoisted(()=>({available:vi.fn(),activate:vi.fn()}));
vi.mock("@/server/acceptance-auth",()=>({
  ACCEPTANCE_FIXTURES:{OWNER:{name:"Atlas Isolated Acceptance Owner",role:"Owner"},GM:{name:"Atlas Isolated Acceptance GM",role:"General Manager"},RECEPTION:{name:"Atlas Isolated Acceptance Reception",role:"Reception"},DISABLED_OWNER:{name:"Atlas Isolated Acceptance Disabled Owner",role:"Owner"},ORDINARY:{name:"Atlas Isolated Acceptance Ordinary User",role:"Volunteer"}},
  ACCEPTANCE_SUPABASE_PROJECT:"ibpervapzxpkpxhuownv",acceptanceProvisioningAvailable:mocks.available,provisionAndActivateAcceptanceFixture:mocks.activate,
}));
import {GET,POST} from "@/app/acceptance-auth/route";

const session={token:"synthetic-token",expiresAt:new Date("2026-09-29T00:00:00.000Z")};
beforeEach(()=>{vi.clearAllMocks();mocks.available.mockResolvedValue(true);mocks.activate.mockResolvedValue({user:{id:"fixture-gm"},session})});
describe("acceptance provisioning browser route",()=>{
  it("is indistinguishable from a missing route when the setup window is closed",async()=>{mocks.available.mockResolvedValue(false);expect((await GET(new Request("https://isolated.example/acceptance-auth"))).status).toBe(404)});
  it("renders exactly five fixed controls without credential inputs",async()=>{const response=await GET(new Request("https://isolated.example/acceptance-auth")),html=await response.text();expect(response.status).toBe(200);expect(response.headers.get("content-security-policy")).toContain("form-action 'self'");expect(html.match(/name="fixture"/g)).toHaveLength(5);expect(html).toContain('action="/acceptance-auth"');expect(html).not.toMatch(/type="password"|name="pin"|name="userCode"/);expect(response.headers.get("set-cookie")).toBeNull()});
  it("keeps the isolated alias self-contained",async()=>{const response=await GET(new Request("https://isolated.example/isolated-acceptance")),html=await response.text();expect(response.status).toBe(200);expect(html).toContain('action="/isolated-acceptance"')});
  it("rejects cross-origin submission before activation",async()=>{const body=new FormData();body.set("fixture","GM");const response=await POST(new Request("https://isolated.example/acceptance-auth",{method:"POST",headers:{origin:"https://attacker.example"},body}));expect(response.status).toBe(404);expect(mocks.activate).not.toHaveBeenCalled()});
  it("activates a fixed fixture and creates only an HttpOnly session cookie",async()=>{const body=new FormData();body.set("fixture","GM");const response=await POST(new Request("https://isolated.example/acceptance-auth",{method:"POST",headers:{origin:"https://isolated.example"},body,redirect:"manual"}));expect(response.status).toBe(303);expect(response.headers.get("location")).toBe("https://isolated.example/");expect(response.headers.get("set-cookie")).toContain("HttpOnly");expect(mocks.activate).toHaveBeenCalledWith("GM")});
  it("rejects an unknown fixture key",async()=>{const body=new FormData();body.set("fixture","ADMIN");const response=await POST(new Request("https://isolated.example/acceptance-auth",{method:"POST",headers:{origin:"https://isolated.example"},body}));expect(response.status).toBe(404);expect(mocks.activate).not.toHaveBeenCalled()});
});
