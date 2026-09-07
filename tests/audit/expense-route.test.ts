import {beforeEach,describe,it,expect,vi} from "vitest";
import {rolePermissions,type AccessProfile} from "@/config/access/permissions";
const mocks=vi.hoisted(()=>({session:vi.fn(),profile:vi.fn(),read:vi.fn(),commit:vi.fn(),report:vi.fn()}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"session"})})}));
vi.mock("@/server/house-store",()=>({sessionUser:mocks.session,getSharedDocument:mocks.read}));
vi.mock("@/server/access-control",()=>({resolvedAccessProfileForUser:mocks.profile}));
vi.mock("@/server/expense-ledger",()=>({commitExpenseCommand:mocks.commit,readExpenseReport:mocks.report,ledgerToday:()=>"2026-09-06",ExpenseCommandError:class extends Error{status=409}}));
import {GET,POST} from "@/app/api/expenses/route";
const owner={id:"owner",role:"Owner",displayName:"Owner",active:true};
const profile:AccessProfile={id:"owner",label:"Owner",mode:"ROLE",permissions:rolePermissions.Owner,properties:["8335835769864192"]};
const request=()=>new Request("https://test/api/expenses",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"RECORD"})});
beforeEach(()=>{vi.clearAllMocks();mocks.session.mockResolvedValue(owner);mocks.profile.mockResolvedValue(profile);mocks.read.mockResolvedValue({revision:7});mocks.commit.mockResolvedValue({ok:true});mocks.report.mockResolvedValue({revision:1});});
describe("expense authorization",()=>{
 it("blocks anonymous and wrong-property writes",async()=>{mocks.session.mockResolvedValue(null);expect((await POST(request())).status).toBe(401);mocks.session.mockResolvedValue(owner);mocks.profile.mockResolvedValue({...profile,properties:["other"]});expect((await POST(request())).status).toBe(403);expect(mocks.commit).not.toHaveBeenCalled();});
 it.each(["Reception","Night Staff","Bar"] as const)("keeps %s out of expense editing and financial reports",async role=>{mocks.profile.mockResolvedValue({...profile,permissions:rolePermissions[role]});expect((await POST(request())).status).toBe(403);expect((await GET(new Request("https://test/api/expenses"))).status).toBe(403);expect(mocks.commit).not.toHaveBeenCalled();});
 it("allows a financial viewer to read but not alter expenses",async()=>{mocks.profile.mockResolvedValue({...profile,permissions:["OWNER_FINANCIAL_HEALTH"]});expect(await (await GET(new Request("https://test/api/expenses"))).json()).toMatchObject({ok:true,canEdit:false});expect((await POST(request())).status).toBe(403);});
 it("passes the actual actor and captured access revision to the atomic command",async()=>{expect((await POST(request())).status).toBe(200);expect(mocks.commit).toHaveBeenCalledWith({action:"RECORD"},owner,7);});
});
