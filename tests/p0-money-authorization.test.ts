import {projectSharedRead} from './helpers/project-shared-read';
import {beforeEach,describe,it,expect,vi} from "vitest";
import {expandPermissionCompatibility} from "@/config/access/permission-compat";
import type {AccessProfile,Permission} from "@/config/access/permissions";
const state=vi.hoisted(()=>({profile:null as AccessProfile|null,user:{id:"SYNTHETIC-USER",displayName:"Synthetic Staff",userCode:"97",role:"Reception",active:true},document:{scope:"house",revision:1,state:{} as Record<string,unknown>},save:vi.fn()}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"synthetic-session"})})}));
vi.mock("@/server/house-store",()=>({readSharedDocumentFields:async(scope:string,fields:readonly string[])=>projectSharedRead(await (async()=>state.document)(),fields),sessionUser:async()=>state.user,getSharedDocument:async()=>state.document,saveSharedDocument:async(...args:unknown[])=>{state.save(...args);return{ok:true,document:{...state.document,state:args[1],revision:2}}},listAllUsers:async()=>[]}));
vi.mock("@/server/access-control",()=>({resolvedAccessProfileForUser:async()=>state.profile,permissionDenied:()=>Response.json({error:"Denied"},{status:403})}));
vi.mock("@/server/audit-ledger",()=>({appendAuditLedger:async()=>{},changedTopLevelKeys:(a:Record<string,unknown>,b:Record<string,unknown>)=>[...new Set([...Object.keys(a||{}),...Object.keys(b||{})])].filter(k=>JSON.stringify(a?.[k])!==JSON.stringify(b?.[k]))}));
import {PUT} from "@/app/api/shared/[scope]/route";
import {prepareHouseStateForWrite} from "@/server/shared-state-policy";
const allow=(permissions:Permission[]|"ALL")=>state.profile={id:"synthetic",label:"Synthetic",mode:"USER",properties:["8335835769864192"],permissions:permissions==="ALL"?"ALL":expandPermissionCompatibility(permissions)};
const put=(value:unknown,revision=1)=>PUT(new Request("https://synthetic.invalid/api/shared/house",{method:"PUT",body:JSON.stringify({state:value,expectedRevision:revision})}),{params:Promise.resolve({scope:"house"})});

const payment={id:"SYNTHETIC-P",vendor:"Synthetic vendor",purpose:"Synthetic purpose",amount:100,owner:"Synthetic staff",due:"2026-09-07",status:"APPROVED"};
beforeEach(()=>{state.save.mockClear();allow(["GUEST_BALANCE_VIEW"]);state.document.state={payments:[payment],cashRequests:[],cashSources:{PETTY_CASH:100},auditTrail:[]};});
describe("P0 money route authority",()=>{
 it("keeps legitimate task saves independent of unauthorized money display defaults",async()=>{allow(["FRONT_DESK_VIEW"]);const prepared=prepareHouseStateForWrite({...state.document.state,cashSources:{},payments:[],tasks:[{id:'SYNTHETIC-T',status:'SUBMITTED'}]},state.profile!);expect(prepared).not.toHaveProperty('cashSources');expect(prepared).not.toHaveProperty('payments');expect((await put(prepared)).status).toBe(200);});
 it("still denies a forged payment settlement submitted directly",async()=>{allow(["FRONT_DESK_VIEW"]);expect((await put({payments:[{...payment,status:'PAID'}]})).status).toBe(403);expect(state.save).not.toHaveBeenCalled();});
 it.each(["GUEST_BALANCE_VIEW","OWNER_FINANCIAL_PULSE","PAYMENT_REQUEST_CREATE"] as Permission[])("does not expand %s into MONEY_CONTROL",permission=>{expect(expandPermissionCompatibility([permission])).not.toContain("MONEY_CONTROL");});
 it.each(["GUEST_BALANCE_VIEW","OWNER_FINANCIAL_PULSE","PAYMENT_REQUEST_CREATE"] as Permission[])("denies payment settlement by %s",async permission=>{allow([permission]);expect((await put({...state.document.state,payments:[{...payment,status:"PAID"}]})).status).toBe(403);expect(state.save).not.toHaveBeenCalled();});
 it("requires the governed command for controller settlement",async()=>{allow(["MONEY_CONTROL"]);expect((await put({...state.document.state,payments:[{...payment,status:"PAID"}]})).status).toBe(403);expect(state.save).not.toHaveBeenCalled();});
 it("requires the governed command for request creation",async()=>{allow(["PAYMENT_REQUEST_CREATE"]);expect((await put({...state.document.state,payments:[payment,{...payment,id:"SYNTHETIC-NEW",status:"REQUESTED"}]})).status).toBe(403);});
 it.each(["PAID","APPROVED","VERIFIED"])("denies request creator inventing %s",async status=>{allow(["PAYMENT_REQUEST_CREATE"]);expect((await put({...state.document.state,payments:[payment,{...payment,id:"SYNTHETIC-NEW",status}]})).status).toBe(403);expect(state.save).not.toHaveBeenCalled();});
 it("denies removing or modifying an existing request",async()=>{allow(["PAYMENT_REQUEST_CREATE"]);expect((await put({...state.document.state,payments:[]})).status).toBe(403);expect((await put({...state.document.state,payments:[{...payment,amount:1000}]})).status).toBe(403);expect(state.save).not.toHaveBeenCalled();});
 it("denies malformed pending requests and duplicate IDs",async()=>{allow(["PAYMENT_REQUEST_CREATE"]);for(const change of [{id:"SYNTHETIC-NEW",amount:-1},{id:"SYNTHETIC-P"},{id:"SYNTHETIC-NEW",proof:["fake-proof"]}])expect((await put({...state.document.state,payments:[payment,{...payment,status:"REQUESTED",...change}]})).status).toBe(403);expect(state.save).not.toHaveBeenCalled();});
 it("rejects the entire mixed request, not only the unauthorized money field",async()=>{allow(["GUEST_BALANCE_VIEW","OPERATIONS_VIEW"]);expect((await put({...state.document.state,cashSources:{PETTY_CASH:999},auditTrail:[{id:"synthetic"}]})).status).toBe(403);expect(state.save).not.toHaveBeenCalled();});
 it("does not project the property payment queue for guest-balance authority",async()=>{const {GET}=await import("@/app/api/shared/[scope]/route");const response=await GET(new Request("https://synthetic.invalid/api/shared/house"),{params:Promise.resolve({scope:"house"})});expect(response.status).toBe(200);expect((await response.json()).state).not.toHaveProperty("payments");});
});
