import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
const state=vi.hoisted(()=>({dob:null as any,docs:new Map<string,any>()}));
vi.mock("@/server/canonical-data",()=>({readCanonicalDataMany:async()=>state.docs}));
vi.mock("@/server/cloudbeds-dob-snapshot",()=>({readCloudbedsDobSnapshot:async()=>state.dob}));
vi.mock("@/server/guest-data-completeness-control",()=>({calculateGuestDataCoverage:(input:any)=>({expectedGuests:input.expectedGuests,dobKnown:input.guests.filter((g:any)=>g.birthDate).length})}));
import {readOverviewRetainedGuests} from "@/server/overview-retained-guests";
const date="2026-09-26",at="2026-09-26T17:00:00Z";
const nationality=()=>({data:{date,nationalities:{countries:[],representedGuests:0,unknownGuests:86,totalGuests:86},nationalityTruth:{KNOWN:0,UNKNOWN:59,CONFLICT:0,INCOMPLETE:27,total:86}},sync:{syncedAt:at}});
const dob=()=>({date,horizonEnd:"2026-10-02",status:"PARTIAL",lastAttemptAt:at,message:"incomplete",roster:{guests:[{guestName:"Synthetic guest",birthDate:"1990-09-26"}],quality:{expectedPopulation:86},diagnostics:{sourceObserved:true}},birthdays:{confirmedAt:at,upcomingBirthdays:[{guestName:"Synthetic guest",birthdayToday:true}]}});
describe("Overview independent retained guest truth",()=>{
 beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date("2026-09-26T18:00:00Z"));state.dob=null;state.docs.clear()});
 afterEach(()=>vi.useRealTimers());
 it("returns no fabricated empty population when nothing is retained",async()=>expect(await readOverviewRetainedGuests()).toBeNull());
 it("renders durable birthday/DOB without waiting for a general guest snapshot",async()=>{state.dob=dob();expect(await readOverviewRetainedGuests()).toMatchObject({retained:true,birthdays:[{guestName:"Synthetic guest"}],guestDataCoverage:{expectedGuests:86,dobKnown:1},dobSync:{status:"PARTIAL",lastConfirmedAt:at}})});
 it("renders nationality independently without manufacturing a no-birthday result",async()=>{state.docs.set("guest-nationalities-current-v6",nationality());const result=await readOverviewRetainedGuests();expect(result).toMatchObject({nationalityTruth:{KNOWN:0,UNKNOWN:59,INCOMPLETE:27},nationalityConfirmedAt:at});expect(result).not.toHaveProperty("birthdays");expect(result).not.toHaveProperty("guestDataCoverage")});
 it("preserves the snapshot denominator and unknown nationality instead of residence",async()=>{state.dob=dob();state.docs.set("guest-nationalities-current-v6",nationality());expect(await readOverviewRetainedGuests()).toMatchObject({guestDataCoverage:{expectedGuests:86},nationalities:{representedGuests:0,totalGuests:86}})});
 it("does not present a previous service date as today's population",async()=>{state.dob={...dob(),date:"2026-09-25"};state.docs.set("guest-nationalities-current-v6",{...nationality(),data:{...nationality().data,date:"2026-09-25"}});expect(await readOverviewRetainedGuests()).toBeNull()});
});
