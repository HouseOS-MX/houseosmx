import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
const state=vi.hoisted(()=>({dob:null as any,docs:new Map<string,any>()}));
import {dobToday,dobSnapshot,dobGuest} from './fixtures/dob-population';
vi.mock("@/server/canonical-data",()=>({readCanonicalDataMany:async()=>state.docs}));
vi.mock("@/server/cloudbeds-dob-snapshot",async importOriginal=>({...await importOriginal<typeof import('@/server/cloudbeds-dob-snapshot')>(),readCloudbedsDobSnapshot:async()=>state.dob}));
import {readOverviewRetainedGuests} from "@/server/overview-retained-guests";
const date="2026-09-26",at="2026-09-26T17:00:00Z";
const nationality=()=>({data:{date,nationalities:{countries:[],representedGuests:0,unknownGuests:86,totalGuests:86},nationalityTruth:{KNOWN:0,UNKNOWN:59,CONFLICT:0,INCOMPLETE:27,total:86}},sync:{syncedAt:at}});
const dob=()=>{const snapshot=dobSnapshot([dobGuest('known',undefined,{guestName:'Synthetic guest',checkIn:'2026-09-25'})],{serviceDate:date,stamp:at,complete:false,expected:86});snapshot.birthdays.confirmedAt=at;snapshot.birthdays.upcomingBirthdays=[{...dobGuest('known'),guestName:'Synthetic guest',birthdayToday:true}];return snapshot;};
describe("Overview independent retained guest truth",()=>{
 beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date("2026-09-26T18:00:00Z"));state.dob=null;state.docs.clear()});
 afterEach(()=>vi.useRealTimers());
 it("returns no fabricated empty population when nothing is retained",async()=>expect(await readOverviewRetainedGuests()).toBeNull());
 it("renders durable birthday independently without manufacturing current population from a stale DOB snapshot",async()=>{state.dob=dob();expect(await readOverviewRetainedGuests()).toMatchObject({retained:true,birthdays:[{guestName:"Synthetic guest"}],guestDataCoverage:{dobCoverageStatus:'UNAVAILABLE',dobCoverage:{populationAvailable:false,dobUnknown:null}},dobSync:{status:"PARTIAL",lastConfirmedAt:at}})});
 it("renders nationality independently without manufacturing a no-birthday result",async()=>{state.docs.set("guest-nationalities-current-v6",nationality());const result=await readOverviewRetainedGuests();expect(result).toMatchObject({nationalityTruth:{KNOWN:0,UNKNOWN:59,INCOMPLETE:27},nationalityConfirmedAt:at});expect(result).not.toHaveProperty("birthdays");expect(result).not.toHaveProperty("guestDataCoverage")});
 it("uses current PMS population instead of the stale DOB denominator while preserving nationality",async()=>{state.dob=dob();state.docs.set('pms-today',{data:dobToday(state.dob.roster.guests,84,at,date)});state.docs.set("guest-nationalities-current-v6",nationality());expect(await readOverviewRetainedGuests()).toMatchObject({guestDataCoverage:{expectedGuests:85,dobKnown:1,dobUnknown:null,dobCoverageStatus:'PARTIAL'},nationalities:{representedGuests:0,totalGuests:86}})});
 it("does not present a previous service date as today's population",async()=>{state.dob={...dob(),date:"2026-09-25"};state.docs.set("guest-nationalities-current-v6",{...nationality(),data:{...nationality().data,date:"2026-09-25"}});expect(await readOverviewRetainedGuests()).toBeNull()});
});
