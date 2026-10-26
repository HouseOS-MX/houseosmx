import {beforeEach,describe,expect,it,vi} from "vitest";
const mocks=vi.hoisted(()=>({session:vi.fn(),permission:vi.fn(),reputation:vi.fn(),threeS:vi.fn()}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"unit-session"})})}));
vi.mock("@/server/house-store",()=>({sessionUser:mocks.session}));
vi.mock("@/server/access-control",()=>({resolvedAccessProfileForUser:async()=>await mocks.permission()?{id:"fixture",label:"fixture",mode:"ROLE",permissions:"ALL",properties:"ALL"}:null,permissionDenied:()=>Response.json({ok:false},{status:403})}));
vi.mock("@/server/hostelworld-reputation",()=>({readHostelworldReputation:mocks.reputation}));
vi.mock("@/server/three-s-read",()=>({getThreeSOverview:mocks.threeS}));
import {GET} from "@/app/api/operations/guest-experience-pulse/route";
const snapshot={rating:8.7,scale:10,reviewCount:432,observedDate:"2026-09-25"};
const request=(section?:string)=>GET(new Request("http://localhost/api/operations/guest-experience-pulse"+(section?"?section="+section:"")));
beforeEach(()=>{vi.clearAllMocks();mocks.session.mockResolvedValue({id:"reader",role:"Reception"});mocks.permission.mockResolvedValue(true);mocks.reputation.mockResolvedValue({latest:snapshot,freshness:"AGING"});mocks.threeS.mockResolvedValue({propertyId:"8335835769864192",signals:[],standards:[],signalRequirements:[]})});
describe("C4 independent canonical Guest Experience reads",()=>{
  it.each([null,false])("retains auth/access gates before source reads (%s)",async session=>{
    if(session===null)mocks.session.mockResolvedValue(null);else mocks.permission.mockResolvedValue(false);
    expect((await request()).status).toBe(session===null?401:403);expect(mocks.reputation).not.toHaveBeenCalled();expect(mocks.threeS).not.toHaveBeenCalled();
  });
  it.each(["CURRENT","AGING","STALE"])("passes canonical retained snapshot and %s freshness through",async freshness=>{
    mocks.reputation.mockResolvedValue({latest:snapshot,freshness});const response=await request();expect(response.status).toBe(200);expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ok:true,hostelworld:{rating:snapshot.rating,scale:10,reviewCount:snapshot.reviewCount,asOf:snapshot.observedDate,sourceStatus:freshness},hostelworldReadState:"AVAILABLE",hostelworldStatus:freshness});
  });
  it("distinguishes successful absence from failed persistence",async()=>{
    mocks.reputation.mockResolvedValue({latest:null,freshness:"UNAVAILABLE"});expect(await (await request()).json()).toMatchObject({hostelworld:null,hostelworldReadState:"NO_SNAPSHOT"});
    mocks.reputation.mockRejectedValue(new Error("private storage detail"));const body=await (await request()).json();expect(body).toMatchObject({ok:true,hostelworldReadState:"UNAVAILABLE",signals:{active:0,sourceStatus:"CURRENT"}});expect(JSON.stringify(body)).not.toContain("private storage");
  });
  it("keeps Hostelworld when Three S fails, with unknown count distinct from zero",async()=>{
    mocks.threeS.mockRejectedValue(new Error("Three S offline"));expect(await (await request()).json()).toMatchObject({ok:true,hostelworld:{rating:8.7},signals:{active:null,attention:null,strongest:null,sourceStatus:"UNAVAILABLE"}});
  });
  it("counts only canonical Guest Experience signals and preserves strongest and attention",async()=>{
    mocks.threeS.mockResolvedValue({propertyId:"8335835769864192",standards:[],signalRequirements:[],signals:[{id:"a",signal_key:"automatic:a",metrics_json:{},domain:"GUEST_EXPERIENCE",title:"Guest issue",severity:"CRITICAL",status:"ACTIVE"},{id:"b",domain:"REVENUE",severity:"ATTENTION"},{id:"c",signal_key:"automatic:c",metrics_json:{},domain:"GUEST_EXPERIENCE",title:"Follow up",severity:"WATCH",status:"WATCHING"}]});
    expect(await (await request()).json()).toMatchObject({signals:{active:2,attention:1,sourceStatus:"CURRENT",strongest:{title:"Guest issue",severity:"CRITICAL",status:"ACTIVE"}}});
  });
  it("returns a successful canonical zero and disconnected reviews without a fake count",async()=>expect(await (await request()).json()).toMatchObject({reviews:{connected:false,newCount:null},signals:{active:0,attention:0,sourceStatus:"CURRENT"}}));
  it("settles reputation without starting or waiting for Three S",async()=>{
    mocks.threeS.mockImplementation(()=>new Promise(()=>{}));expect(await (await request("hostelworld")).json()).toMatchObject({hostelworld:{rating:8.7}});expect(mocks.threeS).not.toHaveBeenCalled();
  });
  it("settles Signals without starting or waiting for reputation",async()=>{
    mocks.reputation.mockImplementation(()=>new Promise(()=>{}));expect(await (await request("signals")).json()).toMatchObject({signals:{active:0,sourceStatus:"CURRENT"}});expect(mocks.reputation).not.toHaveBeenCalled();
  });
  it("returns explicit independent failure states even when both sources fail",async()=>{
    mocks.reputation.mockRejectedValue(new Error("offline"));mocks.threeS.mockRejectedValue(new Error("offline"));expect(await (await request()).json()).toMatchObject({ok:true,hostelworldReadState:"UNAVAILABLE",reviews:{connected:false,newCount:null},signals:{sourceStatus:"UNAVAILABLE",active:null}});
  });
  it("reports the net October count change without inventing individual reviews",async()=>{mocks.reputation.mockResolvedValue({latest:{...snapshot,rating:9.32,reviewCount:1266,observedDate:"2026-10-19"},previous:{...snapshot,rating:9.32,reviewCount:1264,observedDate:"2026-10-12"},freshness:"CURRENT"});expect(await(await request("hostelworld")).json()).toMatchObject({reviewCountChange:{state:"AVAILABLE",net:2,fromDate:"2026-10-12",toDate:"2026-10-19"},reviews:{connected:false,newCount:null}});});
  it("compares against the previous observation date rather than a same-day correction",async()=>{const latest={...snapshot,reviewCount:1266,observedDate:"2026-10-19"},earlier={...snapshot,reviewCount:1264,observedDate:"2026-10-12"},sameDay={...latest,reviewCount:1265};mocks.reputation.mockResolvedValue({latest,previous:sameDay,state:{snapshots:[earlier,sameDay,latest]},freshness:"CURRENT"});expect((await(await request("hostelworld")).json()).reviewCountChange).toMatchObject({net:2,fromDate:"2026-10-12"});});
  it("uses unknown instead of zero when a confirmed comparison baseline is absent",async()=>{expect((await(await request("hostelworld")).json()).reviewCountChange).toMatchObject({state:"NO_BASELINE",net:null});});
  it("returns unavailable comparison when snapshot storage fails, without affecting Signals",async()=>{mocks.reputation.mockRejectedValue(Error('private detail'));expect(await(await request()).json()).toMatchObject({reviewCountChange:{state:"UNAVAILABLE",net:null},signals:{active:0,sourceStatus:"CURRENT"}});});
});
