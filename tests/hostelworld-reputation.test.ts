import {beforeEach,describe,expect,it,vi} from "vitest";

const store=vi.hoisted(()=>({document:null as null|{scope:string;revision:number;state:unknown;updatedAt:string;updatedBy:string}}));
vi.mock("@/server/house-store",()=>({
  getSharedDocument:vi.fn(async()=>store.document),
  saveSharedDocument:vi.fn(async(scope:string,state:unknown,expectedRevision:number,updatedBy:string)=>{
    if((store.document?.revision??0)!==expectedRevision)return{ok:false,current:store.document};
    store.document={scope,revision:expectedRevision+1,state,updatedAt:"2026-09-14T15:00:00.000Z",updatedBy};return{ok:true,document:store.document};
  }),
}));

import {appendHostelworldSnapshot,hostelworldFreshness,hostelworldReputationScope,normalizeHostelworldState,validateHostelworldSnapshot,type HostelworldSnapshot} from "@/server/hostelworld-reputation";

const propertyId="8335835769864192",sourceUrl="https://www.hostelworld.com/hostels/p/323772/apapacho/";
const snapshot=(observedDate:string):HostelworldSnapshot=>({id:`HW-${observedDate}`,propertyId,propertyName:"Apapacho",hostelworldPropertyId:"323772",rating:9.5,scale:10,reviewCount:1239,observedDate,sourceUrl,capturedAt:`${observedDate}T15:00:00.000Z`,actorId:"owner",actorName:"Owner",provenance:"MANUAL_HOSTELWORLD_SNAPSHOT"});

describe("Hostelworld reputation snapshots",()=>{
  beforeEach(()=>{store.document=null});
  it("uses a property-isolated scope",()=>expect(hostelworldReputationScope(propertyId)).toBe(`hostelworld-reputation:${propertyId}`));
  it("classifies the 7/8 and 14/15 day freshness boundaries",()=>{
    const now=new Date("2026-09-14T18:00:00.000Z");
    expect(hostelworldFreshness(snapshot("2026-09-07"),now)).toBe("CURRENT");
    expect(hostelworldFreshness(snapshot("2026-09-06"),now)).toBe("AGING");
    expect(hostelworldFreshness(snapshot("2026-08-31"),now)).toBe("AGING");
    expect(hostelworldFreshness(snapshot("2026-08-30"),now)).toBe("STALE");
    expect(hostelworldFreshness(null,now)).toBe("UNAVAILABLE");
  });
  it("rejects invalid values, dates, properties and source URLs",()=>{
    const valid={propertyId,rating:9.4,reviewCount:1244,observedDate:"2026-09-14",sourceUrl};
    expect(validateHostelworldSnapshot(valid)).toMatchObject(valid);
    expect(()=>validateHostelworldSnapshot({...valid,rating:10.1})).toThrow(/between 0 and 10/);
    expect(()=>validateHostelworldSnapshot({...valid,reviewCount:1.5})).toThrow(/whole number/);
    expect(()=>validateHostelworldSnapshot({...valid,observedDate:"2026-02-30"})).toThrow(/valid date/);
    expect(()=>validateHostelworldSnapshot({...valid,propertyId:"other"})).toThrow(/Apapacho only/);
    expect(()=>validateHostelworldSnapshot({...valid,sourceUrl:"https://example.com/323772"})).toThrow(/supported Apapacho/);
  });
  it("appends immutable observations and rejects an exact duplicate without another revision",async({onTestFinished})=>{
    vi.useFakeTimers({toFake:["Date"]});
    onTestFinished(()=>{vi.useRealTimers()});
    vi.setSystemTime(new Date("2026-09-14T18:00:00Z"));
    const input={propertyId,rating:9.4,reviewCount:1244,observedDate:"2026-09-14",sourceUrl};
    const first=await appendHostelworldSnapshot(input,{id:"owner",name:"Owner"});expect(first.ok).toBe(true);expect(store.document?.revision).toBe(1);
    const duplicate=await appendHostelworldSnapshot(input,{id:"owner",name:"Owner"});expect(duplicate).toMatchObject({ok:false,code:"DUPLICATE"});expect(store.document?.revision).toBe(1);
    vi.setSystemTime(new Date("2026-09-14T18:01:00Z"));
    const second=await appendHostelworldSnapshot({...input,rating:9.3,reviewCount:1245},{id:"gm",name:"GM"});expect(second.ok).toBe(true);expect(store.document?.revision).toBe(2);
    const state=normalizeHostelworldState(store.document?.state);expect(state.snapshots).toHaveLength(2);expect(state.snapshots[0]).toMatchObject({rating:9.4,actorId:"owner"});expect(state.snapshots[1]).toMatchObject({rating:9.3,actorId:"gm"});
  });
  it("treats tracking variants of the supported listing as the same observation",async()=>{
    const input={propertyId,rating:9.4,reviewCount:1244,observedDate:"2026-09-14",sourceUrl:`${sourceUrl}?utm_source=manual-check#reviews`};
    expect((await appendHostelworldSnapshot(input,{id:"owner",name:"Owner"})).ok).toBe(true);
    const duplicate=await appendHostelworldSnapshot({...input,sourceUrl},{id:"gm",name:"GM"});
    expect(duplicate).toMatchObject({ok:false,code:"DUPLICATE"});
    expect(store.document?.revision).toBe(1);
  });
  it("sorts by observation date so a late historical backfill does not replace the latest",()=>{
    const state=normalizeHostelworldState({snapshots:[snapshot("2026-09-14"),snapshot("2026-09-03")]});expect(state.snapshots.at(-1)?.observedDate).toBe("2026-09-14");
  });
});
