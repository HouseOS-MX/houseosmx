import {projectSharedRead} from './helpers/project-shared-read';
import {beforeEach,describe,it,expect,vi} from "vitest";
import type {AccessProfile} from "@/config/access/permissions";
const fixture=vi.hoisted(()=>({profile:{id:"synthetic",label:"Synthetic",mode:"USER",properties:["8335835769864192"],permissions:["FRONT_DESK_VIEW","EVENTS_VIEW","SHIFT_EXECUTION"]} as AccessProfile,document:null as null|{scope:string;revision:number;state:unknown},writes:0}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"synthetic"})})}));
vi.mock("@/server/house-store",()=>({readSharedDocumentFields:async(scope:string,fields:readonly string[])=>projectSharedRead(await (async(scope:string)=>scope==="tools"?{state:{calendarEvents:[{id:"SYNTHETIC-EVENT",date:"2026-09-07",type:"ACTIVITY",status:"PUBLISHED"}]}}:fixture.document)(scope),fields),sessionUser:async()=>({id:"synthetic",displayName:"Synthetic FD"}),listAllUsers:async()=>[],getSharedDocument:async(scope:string)=>scope==="tools"?{state:{calendarEvents:[{id:"SYNTHETIC-EVENT",date:"2026-09-07",type:"ACTIVITY",status:"PUBLISHED"}]}}:fixture.document,saveSharedDocument:async(scope:string,state:unknown)=>{fixture.writes++;fixture.document={scope,state,revision:(fixture.document?.revision||0)+1};return{ok:true,document:fixture.document};}}));
vi.mock("@/server/access-control",()=>({resolvedAccessProfileForUser:async()=>fixture.profile,permissionDenied:()=>Response.json({error:"Denied"},{status:403})}));
vi.mock("@/server/audit-ledger",()=>({appendAuditLedger:async()=>{},changedTopLevelKeys:()=>["SYNTHETIC-EVENT:details"]}));
import {GET,PUT} from "@/app/api/shared/[scope]/route";
import {isProgrammingScope,programmingScope} from "@/domain/frontdesk-programming";
const scope=programmingScope("2026-09-07"),params={params:Promise.resolve({scope})};
const get=()=>GET(new Request("https://synthetic.invalid"),params);
const put=(state:unknown,expectedRevision=0)=>PUT(new Request("https://synthetic.invalid",{method:"PUT",body:JSON.stringify({state,expectedRevision})}),params);
beforeEach(()=>{fixture.document=null;fixture.writes=0;fixture.profile.permissions=["FRONT_DESK_VIEW","EVENTS_VIEW","SHIFT_EXECUTION"];fixture.profile.properties=["8335835769864192"];});
describe("canonical Front Desk programming",()=>{
 it("returns an explicit empty canonical envelope, saves and reads from a second role",async()=>{expect(await(await get()).json()).toMatchObject({revision:0,state:null});expect((await put({"SYNTHETIC-EVENT:details":true})).status).toBe(200);fixture.profile.permissions=["EVENTS_VIEW"];expect(await(await get()).json()).toMatchObject({revision:1,state:{"SYNTHETIC-EVENT:details":true}});});
 it("rejects stale writes without altering another check",async()=>{await put({"SYNTHETIC-EVENT:details":true});expect((await put({"SYNTHETIC-EVENT:brief":true})).status).toBe(409);expect(fixture.writes).toBe(1);expect(fixture.document?.state).toEqual({"SYNTHETIC-EVENT:details":true});});
 it.each([["EVENTS_VIEW"],["SHIFT_EXECUTION"],["FRONT_DESK_VIEW"]])("denies incomplete authority %j",async permissions=>{fixture.profile.permissions=permissions as AccessProfile["permissions"];expect((await put({"SYNTHETIC-EVENT:details":true})).status).toBe(403);expect(fixture.writes).toBe(0);});
 it("denies another property",async()=>{fixture.profile.properties=["OTHER"];expect((await get()).status).toBe(403);expect((await put({})).status).toBe(403);});
 it.each([{"UNKNOWN:details":true},{"SYNTHETIC-EVENT:verify":true},{"SYNTHETIC-EVENT:details":"yes"},[]])("rejects invalid or non-authoritative changes %j",async state=>{expect((await put(state)).status).toBe(400);expect(fixture.writes).toBe(0);});
 it("does not register arbitrary or impossible scopes",()=>{expect(isProgrammingScope(scope)).toBe(true);expect(isProgrammingScope("frontdesk-programming-2026-02-30")).toBe(false);expect(isProgrammingScope("frontdesk-programming-all")).toBe(false);});
});

