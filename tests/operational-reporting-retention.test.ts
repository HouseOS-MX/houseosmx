import {beforeEach,expect,it,vi} from "vitest";
import type {CloudbedsTodaySnapshot} from "@/server/cloudbeds";

const state=vi.hoisted(()=>({docs:new Map<string,{revision:number;state:unknown}>(),source:null as any,load:vi.fn(),save:vi.fn()}));
vi.mock("@/server/house-store",()=>({
 getSharedDocument:async(scope:string)=>state.docs.get(scope)??null,
 saveSharedDocument:async(scope:string,value:unknown,revision:number)=>{
  const current=state.docs.get(scope),actual=current?.revision||0;
  state.save(scope,value,revision);
  if(actual!==revision)return{ok:false,current};
  const document={scope,revision:actual+1,state:value,updatedAt:new Date().toISOString(),updatedBy:"TEST"};state.docs.set(scope,document);return{ok:true,document};
 },
}));
vi.mock("@/server/cloudbeds-sync",()=>({getCanonicalCloudbedsToday:(force:boolean)=>state.load(force)}));
import {captureOperationalReportingCheckpoint,readOperationalReportingRange} from "@/server/operational-reporting-daily";

const date="2026-09-11",at=new Date("2026-09-11T13:05:00.000Z");
function snapshot(counts:Partial<CloudbedsTodaySnapshot["counts"]>={}):CloudbedsTodaySnapshot{return{ok:true,source:"cloudbeds",property:{id:"8335835769864192",name:"Apapacho"},date,asOf:at.toISOString(),counts:{arrivals:7,departures:4,arrivalUnits:8,pendingArrivalUnits:8,departureUnits:4,pendingDepartureUnits:4,inHouseReservations:30,inHouseGuests:42,occupiedUnits:35,availableUnits:122,bookedUnits:35,configuredBedCapacity:122,liveRoomUnits:122,occupancyPct:28.7,occupancyEstimated:false,housekeepingAvailable:true,dirtyUnits:4,vacantDirtyUnits:2,...counts},arrivals:[],departures:[],inHouse:[],rooms:[],housekeeping:[]};}
function source(data=snapshot()){return{data,sync:{domain:"pms-today",source:"CLOUDBEDS_PMS",scope:"canonical:8335835769864192:pms-today",revision:8,syncedAt:at.toISOString(),serviceDate:date,freshness:"LIVE",ageMs:0,attempts:1}};}
beforeEach(()=>{state.docs.clear();state.load.mockReset();state.save.mockClear();state.load.mockResolvedValue(source());});

it("creates one immutable checkpoint and repeated capture is idempotent",async()=>{
 const first=await captureOperationalReportingCheckpoint(date,"TEST",at),second=await captureOperationalReportingCheckpoint(date,"TEST",at);
 expect(first.checkpoint?.values).toEqual({guestsInHouse:42,arrivals:7,departures:4,occupiedUnits:35});
 expect(second.checkpoint).toEqual(first.checkpoint);expect(state.save).toHaveBeenCalledTimes(1);expect(state.docs.size).toBe(1);
});
it("concurrent retries converge on one canonical record",async()=>{
 const [first,second]=await Promise.all([captureOperationalReportingCheckpoint(date,"TEST A",at),captureOperationalReportingCheckpoint(date,"TEST B",at)]);
 expect(first.checkpoint).toEqual(second.checkpoint);expect(state.docs.size).toBe(1);expect(state.docs.values().next().value?.revision).toBe(1);
});
it("does not let a later source refresh rewrite completed history",async()=>{
 await captureOperationalReportingCheckpoint(date,"TEST",at);state.load.mockResolvedValue(source(snapshot({inHouseGuests:99,occupiedUnits:88})));
 const later=await captureOperationalReportingCheckpoint(date,"TEST",new Date("2026-09-11T14:00:00Z"));
 expect(later.checkpoint?.values.guestsInHouse).toBe(42);expect(state.save).toHaveBeenCalledTimes(1);
});
it("records unavailable without false zero, then a safe retry fills the same record",async()=>{
 state.load.mockRejectedValueOnce(new Error("synthetic source outage"));
 const unavailable=await captureOperationalReportingCheckpoint(date,"TEST",at);
 expect(unavailable.checkpoint?.completeness).toBe("UNAVAILABLE");expect(unavailable.checkpoint?.values).toEqual({guestsInHouse:null,arrivals:null,departures:null,occupiedUnits:null});
 const recovered=await captureOperationalReportingCheckpoint(date,"TEST",new Date("2026-09-11T13:10:00Z"));
 expect(recovered.checkpoint?.completeness).toBe("COMPLETE");expect(state.docs.size).toBe(1);expect(state.docs.values().next().value?.revision).toBe(2);
});
it("rejects stale, wrong-date and pre-boundary source truth",async()=>{
 state.load.mockResolvedValueOnce({...source(),sync:{...source().sync,freshness:"STALE"}});expect((await captureOperationalReportingCheckpoint(date,"TEST",at)).checkpoint?.completeness).toBe("UNAVAILABLE");
 state.docs.clear();state.load.mockResolvedValueOnce({...source(),data:{...snapshot(),date:"2026-09-10"},sync:{...source().sync,serviceDate:"2026-09-10"}});expect((await captureOperationalReportingCheckpoint(date,"TEST",at)).checkpoint?.values.guestsInHouse).toBeNull();
 state.docs.clear();state.load.mockResolvedValueOnce({...source(),data:{...snapshot(),asOf:"2026-09-11T12:59:59Z"}});expect((await captureOperationalReportingCheckpoint(date,"TEST",at)).checkpoint?.values.guestsInHouse).toBeNull();
});
it("returns exact dates, explicit gaps and guest-day observations only for complete coverage",async()=>{
 await captureOperationalReportingCheckpoint(date,"TEST",at);
 let report=await readOperationalReportingRange("2026-09-10",date);
 expect(report.days.map(row=>[row.date,row.status])).toEqual([["2026-09-10","MISSING"],[date,"COMPLETE"]]);expect(report.missingDates).toEqual(["2026-09-10"]);expect(report.summary.guestDayObservations).toBeNull();
 const prior={...report.days[1].checkpoint!,operatingDate:"2026-09-10",values:{...report.days[1].checkpoint!.values,guestsInHouse:40}};state.docs.set("operational-reporting-daily:8335835769864192:2026-09-10",{revision:1,state:prior});
 report=await readOperationalReportingRange("2026-09-10",date);expect(report.summary.guestDayObservations).toBe(82);expect(report.summary.guestDayObservationDefinition).toContain("never a unique-guest count");
});
it("does not capture before the 07:00 operating checkpoint",async()=>{
 const result=await captureOperationalReportingCheckpoint("2026-09-10","TEST",new Date("2026-09-11T12:59:00Z"));expect(result.status).toBe("NOT_DUE");expect(state.load).not.toHaveBeenCalled();expect(state.docs.size).toBe(0);
});
