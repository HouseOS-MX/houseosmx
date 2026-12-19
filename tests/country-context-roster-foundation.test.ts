import {beforeEach,describe,expect,it,vi} from "vitest";
import type {GuestSignal} from "@/server/cloudbeds-guest-intelligence";
const deps=vi.hoisted(()=>({snapshot:vi.fn(),roster:vi.fn(),countries:vi.fn()}));
vi.mock("@/server/cloudbeds-dob-snapshot",async original=>({...await original<typeof import("@/server/cloudbeds-dob-snapshot")>(),readCloudbedsDobSnapshot:deps.snapshot}));
vi.mock("@/server/cloudbeds-inhouse-guest-roster",()=>({getCloudbedsInHouseGuestRoster:deps.roster}));
vi.mock("@/server/cloudbeds-nationalities",async original=>({...await original<typeof import("@/server/cloudbeds-nationalities")>(),getCloudbedsCountryContextForRoster:deps.countries}));
import {getDobRosterCountryContext} from "@/server/country-context-roster";
import {dobPopulationFromToday} from "@/server/cloudbeds-dob-population";
import {dobToday} from "./fixtures/dob-population";
const population=(rows:GuestSignal[],extra=0)=>dobPopulationFromToday(dobToday(rows,extra,"2026-10-02T13:00:00Z","2026-10-02"))!;
const named=(id:string):GuestSignal=>({guestID:id,guestName:`Alex ${id}`,reservationID:`R-${id}`,checkIn:"2026-10-01",checkOut:"2026-10-04",status:"checked_in",birthDate:"1990-01-01",birthdayToday:false,birthdayDate:null,birthdayInDays:null,balance:null,currency:null,stayCount:null,returning:null,lastStayDate:null,nationalityCode:null,nationalityName:null});
beforeEach(()=>{vi.clearAllMocks();deps.snapshot.mockResolvedValue({date:"2026-10-02",horizonEnd:"2026-10-08",roster:{guests:[named("retained")]}});deps.roster.mockResolvedValue({guests:[named("current")],evidence:{"g:current":"DOB_PRESENT"},populationComplete:false,departedGuestKeys:[]});deps.countries.mockResolvedValue({countryContextGaps:{},identitySourceConfirmed:true})});
describe("Existing DOB roster and continuity reused",()=>{
 it("uses the current ID when a one-person stay has two retained IDs for the same dates",async()=>{
  const active=named("current"),old={...named("old"),reservationID:active.reservationID};
  const snapshot={date:"2026-10-02",roster:{guests:[old,active]}};
  deps.snapshot.mockResolvedValue(snapshot);
  await getDobRosterCountryContext([active,active],"2026-10-02",population([active],1));
  expect(deps.countries.mock.calls[0][1]).toEqual(new Set(["g:current"]));
  expect(snapshot.roster.guests).toEqual([old,active]);
 });
 it("keeps all exact current companions and drops only the surplus retained ID on that stay",async()=>{
  const active=named("current"),second={...named("second"),reservationID:active.reservationID};
  const old={...named("old"),reservationID:active.reservationID},other=named("other");
  deps.snapshot.mockResolvedValue({date:"2026-10-02",roster:{guests:[old,other]}});
  await getDobRosterCountryContext([active,second],"2026-10-02",population([active,second,other]));
  expect(deps.countries.mock.calls[0][1]).toEqual(new Set(["g:current","g:second","g:other"]));
 });
 it("does not choose between surplus companions when the exact current list is partial",async()=>{
  const active=named("current"),others=["a","b"].map(id=>({...named(id),reservationID:active.reservationID}));
  deps.snapshot.mockResolvedValue({date:"2026-10-02",roster:{guests:others}});
  await getDobRosterCountryContext([active],"2026-10-02",population([active,others[0]]));
  expect(deps.countries.mock.calls[0][0]).toEqual([]);
 });
 it("never revives a current feed ID removed by a confirmed departure",async()=>{
  const active=named("current");
  deps.roster.mockResolvedValue({guests:[],evidence:{},populationComplete:false,departedGuestKeys:["g:current"]});
  await getDobRosterCountryContext([active],"2026-10-02",population([active]));
  expect(deps.countries.mock.calls[0][0]).toEqual([]);
 });
 it("keeps an established DOB name when the current feed only has a placeholder for the exact ID",async()=>{deps.snapshot.mockResolvedValue({date:"2026-10-02",horizonEnd:"2026-10-08",roster:{guests:[named("current")]}});await getDobRosterCountryContext([named("current")].map(guest=>({...guest,guestName:"Guest current"})),"2026-10-02",population([named("current")]));expect(deps.roster.mock.calls[0][0][0].guestName).toBe("Alex current")});
 it("preserves an omitted retained identity only when its reservation remains current in PMS",async()=>{const current=named("current");await getDobRosterCountryContext([current],"2026-10-02",population([current,named("retained")]));expect(deps.snapshot).toHaveBeenCalledWith("2026-10-02");expect(deps.roster).toHaveBeenCalledWith(expect.arrayContaining([named("retained"),current]),"2026-10-02",2);expect(deps.countries.mock.calls[0][0].map((g:GuestSignal)=>g.guestID)).toEqual(["current","retained"]);expect(deps.countries.mock.calls[0][1]).toEqual(new Set(["g:current","g:retained"]))});
 it("does not retain a DOB identity after explicit departure in a partial source",async()=>{deps.roster.mockResolvedValue({guests:[],evidence:{},populationComplete:false,departedGuestKeys:["g:retained"]});await getDobRosterCountryContext([],"2026-10-02",population([named("retained")]));expect(deps.countries.mock.calls[0][0]).toEqual([])});
 it("does not import a previous-day snapshot and removes omitted prior rows on complete refresh",async()=>{deps.snapshot.mockResolvedValue({date:"2026-10-01",roster:{guests:[named("old")]}});deps.roster.mockResolvedValue({guests:[named("current")],evidence:{},populationComplete:true});const result=await getDobRosterCountryContext([named("current")],"2026-10-02",population([named("current")]));expect(deps.countries.mock.calls[0][0].map((g:GuestSignal)=>g.guestID)).toEqual(["current"]);expect(result.countryContextGaps).toMatchObject({rosterSource:"CANONICAL_DOB_ROSTER",identitySourceConfirmed:true})});
 it("removes stale retained membership before enrichment, without rewriting the DOB snapshot",async()=>{const snapshot={date:"2026-10-02",horizonEnd:"2026-10-08",roster:{guests:[named("retained")]}};deps.snapshot.mockResolvedValue(snapshot);const original=JSON.stringify(snapshot);await getDobRosterCountryContext([named("current")],"2026-10-02",population([named("current")]));expect(deps.roster.mock.calls[0][0]).toEqual([named("current")]);expect(deps.countries.mock.calls[0][0].map((g:GuestSignal)=>g.guestID)).toEqual(["current"]);expect(JSON.stringify(snapshot)).toBe(original)});
 it("does not choose arbitrary identities when a retained reservation exceeds its current guest slots",async()=>{const first=named("first"),second={...named("second"),reservationID:first.reservationID};deps.roster.mockResolvedValue({guests:[first,second],evidence:{},populationComplete:false,departedGuestKeys:[]});await getDobRosterCountryContext([first,second],"2026-10-02",population([first]));expect(deps.countries.mock.calls[0][0]).toEqual([])});
 it("fails closed when PMS current positions cannot be established",async()=>{await expect(getDobRosterCountryContext([],"2026-10-02",{...population([]),authoritative:false})).rejects.toThrow("Authoritative current PMS")});
});
