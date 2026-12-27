import {beforeEach,describe,expect,it,vi} from "vitest";
import type {AccessProfile,Permission} from "@/config/access/permissions";
import {GET} from "@/app/api/money/cash/route";
const mocks=vi.hoisted(()=>({session:vi.fn(),profile:vi.fn(),read:vi.fn(),save:vi.fn()}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"test-session"})})}));
vi.mock("@/server/access-control",()=>({resolvedAccessProfileForUser:mocks.profile}));
vi.mock("@/server/house-store",()=>({sessionUser:mocks.session,getSharedDocument:mocks.read,saveSharedDocument:mocks.save}));
import {POST} from "@/app/api/money/cash/route";
import {expenseTaxonomy} from "@/config/finance/expense-taxonomy";
const profile=(permissions:Permission[],properties:AccessProfile["properties"]=["8335835769864192"]):AccessProfile=>({id:"test",label:"test",mode:"USER",permissions,properties});
const payment={id:"SYNTHETIC-PAY",vendor:"Synthetic",purpose:"No purchase",amount:1,owner:"performer",due:"2026-09-07",status:"PAID"};
const state=()=>({payments:[payment],tasks:[{id:"preserve"}],auditTrail:[]});
const create={action:"CREATE",expectedRevision:4,vendor:"Synthetic",purpose:"No purchase",amount:1,due:"2026-09-07"};
const advance={action:"ADVANCE",expectedRevision:4,paymentId:payment.id,expectedStatus:"PAID"};
const post=(body:unknown)=>POST(new Request("http://localhost/api/money/cash",{method:"POST",body:JSON.stringify(body)}));
beforeEach(()=>{vi.clearAllMocks();mocks.session.mockResolvedValue({id:"user",displayName:"Synthetic actor"});mocks.profile.mockResolvedValue(profile(["MONEY_CONTROL"]));mocks.read.mockResolvedValue({scope:"house",state:{...state(),cashRequests:[]},revision:4});mocks.save.mockImplementation(async(_scope,s)=>({ok:true,document:{state:s,revision:5}}));});
describe("Cash request canonical boundary",()=>{
 const draft={expectedRevision:4,purpose:"Synthetic",amount:1,due:"2026-09-09",source:"PETTY_CASH",category:expenseTaxonomy[0]};
 it("retires stale advance forms without releasing or recording any cash",async()=>{
  for(const amount of [1,100000])expect((await post({...draft,amount})).status).toBe(410);
  expect(mocks.save).not.toHaveBeenCalled();expect(mocks.read).not.toHaveBeenCalled();
 });
 it("denies requester before canonical read",async()=>{mocks.profile.mockResolvedValue(profile(["PAYMENT_REQUEST_CREATE"]));expect((await post(draft)).status).toBe(403);expect(mocks.read).not.toHaveBeenCalled();expect(mocks.save).not.toHaveBeenCalled()});
 it("denies foreign property",async()=>{mocks.profile.mockResolvedValue(profile(["MONEY_CONTROL"],["other"]));expect((await post(draft)).status).toBe(403)});
 it('rejects unauthorized receipt access and invalid uploads',async()=>{
  const url='http://localhost/api/money/cash?expenseId=other';
  const image=()=>POST(new Request(url,{method:'POST',headers:{'content-type':'image/jpeg'},body:'bad'}));
  expect((await image()).status).toBe(400);
  mocks.profile.mockResolvedValue(profile(['PAYMENT_REQUEST_CREATE']));
  expect((await GET(new Request(url))).status).toBe(403);
  expect((await image()).status).toBe(403);
  expect(mocks.read).not.toHaveBeenCalled();expect(mocks.save).not.toHaveBeenCalled();
 });
});
