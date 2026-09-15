import {beforeEach,describe,expect,it,vi} from "vitest";

const store=vi.hoisted(()=>({document:null as null|{scope:string;revision:number;state:unknown;updatedAt:string;updatedBy:string}}));
vi.mock("@/server/house-store",()=>({
  getSharedDocument:vi.fn(async()=>store.document),
  saveSharedDocument:vi.fn(async(scope:string,state:unknown,expectedRevision:number,updatedBy:string)=>{
    if((store.document?.revision??0)!==expectedRevision)return{ok:false,current:store.document};
    store.document={scope,revision:expectedRevision+1,state,updatedAt:"2026-09-14T15:00:00.000Z",updatedBy};return{ok:true,document:store.document};
  }),
}));

import {appendHostelworldSnapshot,normalizeHostelworldState} from "@/server/hostelworld-reputation";
import {fetchHostelworldObservation,isHostelworldWeeklyObservationDay,parseHostelworldListing,syncHostelworldReputation} from "@/server/hostelworld-reputation-sync";

const sourceUrl="https://www.hostelworld.com/hostels/p/323772/apapacho/",propertyId="8335835769864192";
const listing=(rating:unknown=9.44,reviews:unknown=1244,overrides:Record<string,unknown>={})=>`<!doctype html><html><head><script type="application/ld+json">${JSON.stringify({"@context":"https://schema.org","@graph":[{"@type":"SoftwareApplication","aggregateRating":{"ratingValue":4.2,"ratingCount":9999}},{"@type":"LodgingBusiness",name:"Apapacho",url:sourceUrl,aggregateRating:{"@type":"AggregateRating",bestRating:10,ratingValue:rating,reviewCount:reviews},...overrides}]})}</script></head></html>`;
const response=(body:string,status=200)=>new Response(body,{status,headers:{"content-type":"text/html; charset=utf-8"}});

describe("direct Hostelworld weekly reputation sync",()=>{
  beforeEach(()=>{store.document=null;vi.restoreAllMocks()});

  it("extracts the Apapacho LodgingBusiness rating and review count, not app ratings",()=>{
    expect(parseHostelworldListing(listing(),"2026-09-14T15:30:00.000Z")).toEqual({rating:9.44,reviewCount:1244,observedAt:"2026-09-14T15:30:00.000Z",retrievedAt:"2026-09-14T15:30:00.000Z",sourceUrl,hostelworldPropertyId:"323772"});
  });

  it("rejects changed, incomplete, zero-like, or wrong-property evidence",()=>{
    expect(()=>parseHostelworldListing("<html></html>","2026-09-14T15:30:00Z")).toThrow(/LodgingBusiness/);
    expect(()=>parseHostelworldListing('<script type="application/ld+json">{changed</script>',"2026-09-14T15:30:00Z")).toThrow(/LodgingBusiness/);
    expect(()=>parseHostelworldListing(listing(null,1244),"2026-09-14T15:30:00Z")).toThrow(/rating/);
    expect(()=>parseHostelworldListing(listing(9.44,null),"2026-09-14T15:30:00Z")).toThrow(/review count/);
    expect(()=>parseHostelworldListing(listing(0,0),"2026-09-14T15:30:00Z")).toThrow(/rating/);
    expect(()=>parseHostelworldListing(listing(9.44,1244,{url:"https://www.hostelworld.com/hostels/p/999999/other/"}),"2026-09-14T15:30:00Z")).toThrow(/LodgingBusiness/);
  });

  it("uses a bounded retry for a temporary source failure",async()=>{
    const fetchImpl=vi.fn().mockResolvedValueOnce(response("unavailable",503)).mockResolvedValueOnce(response(listing()));
    const result=await fetchHostelworldObservation({fetchImpl,now:new Date("2026-09-14T15:30:00Z"),sleep:async()=>{}});
    expect(fetchImpl).toHaveBeenCalledTimes(2);expect(result).toMatchObject({rating:9.44,reviewCount:1244});
  });

  it("appends a distinct automated observation, preserves manual history, and is idempotent per weekly date",async()=>{
    await appendHostelworldSnapshot({propertyId,rating:9.5,reviewCount:1239,observedDate:"2026-09-03",sourceUrl},{id:"owner",name:"Owner"});
    const fetchImpl=vi.fn(async()=>response(listing()));
    const first=await syncHostelworldReputation({fetchImpl,now:new Date("2026-09-14T15:30:00Z")});
    const repeat=await syncHostelworldReputation({fetchImpl,now:new Date("2026-09-14T16:00:00Z")});
    expect(first).toMatchObject({ok:true,status:"CREATED"});expect(repeat).toMatchObject({ok:true,status:"ALREADY_OBSERVED"});expect(store.document?.revision).toBe(2);
    const state=normalizeHostelworldState(store.document?.state);expect(state.snapshots).toHaveLength(2);expect(state.snapshots.map(row=>row.provenance)).toEqual(["MANUAL_HOSTELWORLD_SNAPSHOT","AUTOMATED_HOSTELWORLD_DIRECT_SNAPSHOT"]);
    expect(state.snapshots[1]).toMatchObject({actorId:"system:hostelworld-weekly-sync",observedAt:"2026-09-14T15:30:00.000Z",retrievedAt:"2026-09-14T15:30:00.000Z"});
  });

  it("records the same verified values again on the following weekly observation date",async()=>{
    const fetchImpl=vi.fn(async()=>response(listing()));
    expect(await syncHostelworldReputation({fetchImpl,now:new Date("2026-09-07T15:30:00Z")})).toMatchObject({ok:true,status:"CREATED"});
    expect(await syncHostelworldReputation({fetchImpl,now:new Date("2026-09-14T15:30:00Z")})).toMatchObject({ok:true,status:"CREATED"});
    const state=normalizeHostelworldState(store.document?.state);expect(state.snapshots).toHaveLength(2);expect(state.snapshots.map(row=>row.observedDate)).toEqual(["2026-09-07","2026-09-14"]);expect(store.document?.revision).toBe(2);
  });

  it("retains no fresh snapshot when retrieval or validation fails",async()=>{
    await appendHostelworldSnapshot({propertyId,rating:9.5,reviewCount:1239,observedDate:"2026-09-03",sourceUrl},{id:"owner",name:"Owner"});
    const diagnostic=vi.spyOn(console,"error").mockImplementation(()=>{}),fetchImpl=vi.fn(async()=>response(listing(9.44,null)));
    const result=await syncHostelworldReputation({fetchImpl,now:new Date("2026-09-14T15:30:00Z"),sleep:async()=>{}});
    expect(result).toMatchObject({ok:false,status:"FAILED"});expect(store.document?.revision).toBe(1);expect(normalizeHostelworldState(store.document?.state).snapshots.at(-1)?.observedDate).toBe("2026-09-03");expect(diagnostic).toHaveBeenCalledWith("[hostelworld-reputation-sync]",expect.stringContaining("review count"));
  });

  it("recognizes the weekly Mexico City observation day",()=>{
    expect(isHostelworldWeeklyObservationDay(new Date("2026-09-14T14:00:00Z"))).toBe(true);
    expect(isHostelworldWeeklyObservationDay(new Date("2026-09-15T14:00:00Z"))).toBe(false);
  });
});
