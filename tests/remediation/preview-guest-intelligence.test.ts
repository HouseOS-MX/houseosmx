import {afterEach,describe,expect,it,vi} from "vitest";

vi.mock("@/server/house-store",()=>({getSharedDocument:vi.fn()}));
import {getSharedDocument} from "@/server/house-store";
import {buildPreviewGuestSource,previewGuestFixturesAllowed,readPreviewBirthdayHorizon,readPreviewGuestSource,type PreviewGuestFixtureConfig} from "@/server/preview-guest-fixtures";

const isolated={VERCEL_ENV:"preview",HOUSEOS_PREVIEW_SYNTHETIC_GUESTS:"true",HOUSEOS_PREVIEW_ISOLATED:"true",HOUSEOS_PREVIEW_SUPABASE_REF:"ibpervapzxpkpxhuownv",SUPABASE_URL:"https://ibpervapzxpkpxhuownv.supabase.co"};
const config=(birthdaySource:"READY"|"FAIL"="READY"):PreviewGuestFixtureConfig=>({enabled:true,runTag:"PR65-ACCEPTANCE",operatingDate:"2026-09-06",birthdaySource,startedAt:new Date(Date.now()-1_000).toISOString(),expiresAt:new Date(Date.now()+60_000).toISOString()});

afterEach(()=>{vi.unstubAllEnvs();vi.clearAllMocks();});
function enable(value:PreviewGuestFixtureConfig){for(const [key,item] of Object.entries(isolated))vi.stubEnv(key,item);vi.mocked(getSharedDocument).mockImplementation(async scope=>({scope,revision:1,updatedAt:"",updatedBy:"test",state:scope==="operating-mode"?{mode:"DEVELOPMENT",propertyId:"8335835769864192"}:value}));}

describe("Preview-only synthetic Guest Intelligence",()=>{
 it("creates only the explicitly requested synthetic departure fixture",()=>{
  expect(buildPreviewGuestSource(config()).today.departures).toHaveLength(0);
  const source=buildPreviewGuestSource({...config(),cleaningTurnover:true});
  expect(source.today.departures).toHaveLength(1);
  expect(source.today.departures[0].reservationID).toMatch(/^SYNTHETIC-P0-/);
  expect(source.today.departures[0].status).toBe("checked_out");
  expect(source.today.housekeeping[0].roomOccupied).toBe(false);
  expect(source.today.housekeeping[0].roomID).toMatch(/^SYNTHETIC-P0-/);
 });
 it("fails closed in Production even if every Preview flag is accidentally set",async()=>{
  expect(previewGuestFixturesAllowed({...isolated,VERCEL_ENV:"production"})).toBe(false);
  for(const [key,item] of Object.entries({...isolated,VERCEL_ENV:"production"}))vi.stubEnv(key,item);
  expect(await readPreviewGuestSource()).toBeNull();
  expect(getSharedDocument).not.toHaveBeenCalled();
 });

 it("requires every isolation condition and the explicit synthetic source flag",()=>{
  expect(previewGuestFixturesAllowed(isolated)).toBe(true);
  for(const change of [{HOUSEOS_PREVIEW_SYNTHETIC_GUESTS:"false"},{HOUSEOS_PREVIEW_ISOLATED:"false"},{HOUSEOS_PREVIEW_SUPABASE_REF:"production"},{SUPABASE_URL:"https://production.supabase.co"}])expect(previewGuestFixturesAllowed({...isolated,...change})).toBe(false);
 });

 it("builds clearly synthetic birthday-today, birthday-tomorrow, and noneligible guests",()=>{
  const source=buildPreviewGuestSource(config(),new Date("2026-09-06T15:00:00.000Z"));
  expect(source.intelligence.source).toBe("SYNTHETIC_PREVIEW");
 expect(source.intelligence.upcomingBirthdays.map(row=>row.birthdayInDays)).toEqual([0,1]);
  expect(source.intelligence.guests.every(row=>row.reservationID.startsWith("SYNTHETIC-PR65-"))).toBe(true);
  expect(source.intelligence.guests.find(row=>row.guestName.includes("NONELIGIBLE"))?.birthdayDate).toBeNull();
  expect(source.intelligence.guestCountriesRepresented).toMatchObject({representedGuests:2,unknownGuests:1,uniqueCountries:2,fromExplicitNationality:1,fromResidenceFallback:1});
  expect(source.intelligence.guestCountriesRepresented?.countries.map(row=>row.name)).toEqual(["Germany","Mexico"]);
  expect(source.intelligence.nationalities.representedGuests).toBe(1);
 });

 it("makes the birthday readiness source required",async()=>{
  enable(config("READY"));
  expect((await readPreviewBirthdayHorizon("2026-09-06"))?.upcomingBirthdays).toHaveLength(2);
  enable(config("FAIL"));
  await expect(readPreviewBirthdayHorizon("2026-09-06")).rejects.toThrow("required birthday evaluation is unavailable");
 });
});
