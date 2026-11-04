// Producer regression: scheduled refresh capability; saved-only reads are covered separately.
vi.mock('@/server/live-source-policy',async original=>({...await original<typeof import('@/server/live-source-policy')>(),liveSourceRefreshAllowed:()=>true}));
import {beforeEach,describe,expect,it,vi} from "vitest";
import type {GuestSignal} from "@/server/cloudbeds-guest-intelligence";

const mocks=vi.hoisted(()=>({document:null as null|{revision:number;state:any},roster:vi.fn(),horizon:vi.fn(),saves:0,history:new Map<string,any>()}));
vi.mock("@/server/house-store",()=>({
 getSharedDocument:vi.fn(async(scope:string)=>scope.includes("inactive-history")?mocks.history.get(scope)??null:mocks.document),
 saveSharedDocument:vi.fn(async(_scope:string,state:any,revision:number)=>{if(_scope.includes("inactive-history")){const document={revision:revision+1,state};mocks.history.set(_scope,document);return{ok:true,document};}if((mocks.document?.revision??0)!==revision)return{ok:false,current:mocks.document};mocks.saves++;mocks.document={revision:revision+1,state};return{ok:true,document:mocks.document}}),
}));
vi.mock("@/server/cloudbeds-inhouse-guest-roster",()=>({getCloudbedsInHouseGuestRoster:mocks.roster}));
vi.mock("@/server/cloudbeds-birthday-horizon",()=>({getCloudbedsBirthdayHorizon:mocks.horizon}));

const mark:GuestSignal={reservationID:"r-mark",guestID:"mark",guestName:"Mark Brandon Mediate",birthDate:"1990-09-20",checkIn:"2026-09-18",checkOut:"2026-09-22",status:"checked_in",birthdayToday:true,birthdayDate:"2026-09-20",birthdayInDays:0,balance:null,currency:null,stayCount:null,returning:null,lastStayDate:null,nationalityCode:null,nationalityName:null};
const diagnostics={candidates:1,profileLookups:1,profileSuccesses:1,datesFound:1,lookupFailures:0,sourceObserved:true,unresolved:0,complete:true};
const roster=()=>({guests:[mark],evidence:{"g:mark":"DOB_PRESENT"},populationComplete:true,diagnostics:{source:"getReservations",rosterRows:1,fallbackRows:1,mergedRows:1,dob:diagnostics}});
const horizon=()=>({guests:[mark],upcomingBirthdays:[mark],evidence:{"g:mark":"DOB_PRESENT"},populationComplete:true,diagnostics});
const input={date:"2026-09-20",horizonEnd:"2026-09-26",fallbackGuests:[mark],expectedGuests:1};

beforeEach(()=>{vi.resetModules();mocks.document=null;mocks.saves=0;mocks.history.clear();mocks.roster.mockReset().mockResolvedValue(roster());mocks.horizon.mockReset().mockResolvedValue(horizon());});

describe("canonical Cloudbeds DOB snapshot",()=>{
 it('does not resurrect a retained positive when an accepted concurrent writer has confirmed DOB removal',async()=>{
  const {getCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot');
  const first=await getCloudbedsDobSnapshot(input);
  mocks.roster.mockImplementation(async()=>{mocks.document={revision:mocks.document!.revision+1,state:{...first,roster:{...first.roster,guests:[{...mark,birthDate:null}],evidence:{'g:mark':'DOB_ABSENT_CONFIRMED'}}}};return{...roster(),guests:[],evidence:{},populationComplete:false};});
  const partial=await getCloudbedsDobSnapshot(input,true);
  expect(partial.roster.guests[0].birthDate).toBeNull();expect(partial.roster.evidence).toEqual({'g:mark':'DOB_ABSENT_CONFIRMED'});
 });
 it('persists explicit negative evidence across a partial omission and revision conflict',async()=>{
  const {getCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot');
  await getCloudbedsDobSnapshot(input);
  mocks.roster.mockImplementation(async()=>{mocks.document={...mocks.document!,revision:mocks.document!.revision+1};return{...roster(),guests:[{...mark,birthDate:null}],evidence:{'g:mark':'DOB_ABSENT_CONFIRMED'},populationComplete:false};});
  const corrected=await getCloudbedsDobSnapshot(input,true);
  expect(corrected.roster.guests[0].birthDate).toBeNull();expect(corrected.roster.evidence).toEqual({'g:mark':'DOB_ABSENT_CONFIRMED'});
  mocks.roster.mockResolvedValue({...roster(),guests:[],evidence:{},populationComplete:false});
  const omitted=await getCloudbedsDobSnapshot(input,true);
  expect(omitted.roster.guests[0].birthDate).toBeNull();expect(omitted.roster.evidence).toEqual(corrected.roster.evidence);
 });
 it('keeps last observed evidence but records a failed roster attempt even if the birthday lookup succeeds',async()=>{
  const {getCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot');
  const first=await getCloudbedsDobSnapshot(input);
  mocks.roster.mockRejectedValue(new Error('Synthetic provider failure'));
  const failed=await getCloudbedsDobSnapshot(input,true);
  expect(failed.status).toBe('PARTIAL');expect(failed.roster.attemptStatus).toBe('FAILED');expect(failed.roster.observedAt).toBe(first.roster.observedAt);expect(failed.roster.guests).toEqual(first.roster.guests);
 });
 it("removes a known departure during a partial roster refresh without losing other confirmed facts",async()=>{
  const {getCloudbedsDobSnapshot}=await import("@/server/cloudbeds-dob-snapshot");
  await getCloudbedsDobSnapshot(input);
  mocks.roster.mockResolvedValue({...roster(),guests:[],evidence:{},populationComplete:false,departedGuestKeys:["g:mark"]});
  const partial=await getCloudbedsDobSnapshot(input,true);
  expect(partial.status).toBe("PARTIAL");expect(partial.roster.guests).toEqual([]);expect(partial.roster.quality.populationComplete).toBe(false);
 });
 it("retains a checkout-today guest and labels a shortened latest source partial",async()=>{
  const {getCloudbedsDobSnapshot}=await import("@/server/cloudbeds-dob-snapshot");
  const today={...mark,checkOut:input.date};
  mocks.roster.mockResolvedValue({...roster(),guests:[today]});
  await getCloudbedsDobSnapshot(input);
  mocks.roster.mockResolvedValue({...roster(),guests:[],evidence:{},populationComplete:false});
  const partial=await getCloudbedsDobSnapshot(input,true);
  expect(partial.roster.guests).toMatchObject([{checkOut:input.date,birthDate:mark.birthDate}]);
  expect(partial.roster.quality).toMatchObject({status:"PARTIAL",observedPopulation:0,populationComplete:false});expect(partial.status).toBe("PARTIAL");
 });
 it("does not resurrect an explicit checkout when a partial refresh encounters a snapshot revision conflict",async()=>{
  const {getCloudbedsDobSnapshot}=await import("@/server/cloudbeds-dob-snapshot");
  await getCloudbedsDobSnapshot(input);
  mocks.roster.mockImplementation(async()=>{
   mocks.document={...mocks.document!,revision:mocks.document!.revision+1};
   return {...roster(),guests:[],evidence:{},populationComplete:false,departedGuestKeys:["g:mark"]};
  });
  const partial=await getCloudbedsDobSnapshot(input,true);
  expect(partial.roster.guests).toEqual([]);expect(partial.roster.departedGuestKeys).toEqual(["g:mark"]);
 });
 it("deduplicates simultaneous DOB refreshes",async()=>{
  const {getCloudbedsDobSnapshot}=await import("@/server/cloudbeds-dob-snapshot");
  const [a,b,c]=await Promise.all([getCloudbedsDobSnapshot(input),getCloudbedsDobSnapshot(input),getCloudbedsDobSnapshot(input)]);
  expect([a.status,b.status,c.status]).toEqual(["COMPLETE","COMPLETE","COMPLETE"]);expect(mocks.roster).toHaveBeenCalledTimes(1);expect(mocks.horizon).toHaveBeenCalledTimes(1);expect(mocks.saves).toBe(1);
 });

 it("preserves persisted last-confirmed truth after timeout or source failure",async()=>{
  const {getCloudbedsDobSnapshot}=await import("@/server/cloudbeds-dob-snapshot");
  const confirmed=await getCloudbedsDobSnapshot(input);expect(confirmed.birthdays.upcomingBirthdays).toHaveLength(1);
  mocks.roster.mockRejectedValue(new Error("timeout"));mocks.horizon.mockRejectedValue(new Error("timeout"));
  const failed=await getCloudbedsDobSnapshot(input,true);
  expect(failed.status).toBe("FAILED");expect(failed.birthdays.upcomingBirthdays).toMatchObject([{guestName:"Mark Brandon Mediate"}]);
 });

 it("rejects an older response when a newer canonical attempt has already won",async()=>{
  let release!:(value:any)=>void;const gate=new Promise(resolve=>{release=resolve});mocks.roster.mockReturnValue(gate);mocks.horizon.mockReturnValue(gate);
  const {getCloudbedsDobSnapshot}=await import("@/server/cloudbeds-dob-snapshot");const pending=getCloudbedsDobSnapshot(input,true);
  await vi.waitFor(()=>expect(mocks.roster).toHaveBeenCalledTimes(1));
  const newer={schemaVersion:1,date:input.date,horizonEnd:input.horizonEnd,lastAttemptAt:"2999-09-20T12:00:00.000Z",status:"COMPLETE",message:"newer",roster:{guests:[mark],quality:{status:"COMPLETE",expectedPopulation:1,observedPopulation:1,confirmedDobs:1,unresolved:0,populationComplete:true},diagnostics,confirmedAt:"2999-09-20T12:00:00.000Z"},birthdays:{guests:[mark],upcomingBirthdays:[mark],quality:{status:"COMPLETE",expectedPopulation:null,observedPopulation:1,confirmedDobs:1,unresolved:0,populationComplete:true},diagnostics,confirmedAt:"2999-09-20T12:00:00.000Z"}};
  mocks.document={revision:9,state:newer};release(roster());
  expect(await pending).toBe(newer);expect(mocks.saves).toBe(0);
 });

 it("persists recovery and serves it after a fresh module request",async()=>{
  let module=await import("@/server/cloudbeds-dob-snapshot");await module.getCloudbedsDobSnapshot(input);
  vi.resetModules();mocks.roster.mockClear();mocks.horizon.mockClear();module=await import("@/server/cloudbeds-dob-snapshot");
  const recovered=await module.getCloudbedsDobSnapshot(input);
  expect(recovered.status).toBe("COMPLETE");expect(recovered.birthdays.upcomingBirthdays).toHaveLength(1);expect(mocks.roster).not.toHaveBeenCalled();expect(mocks.horizon).not.toHaveBeenCalled();
 });
});
