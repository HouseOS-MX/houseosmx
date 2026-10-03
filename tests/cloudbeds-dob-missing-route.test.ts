import {afterEach,describe,expect,it,vi} from "vitest";
import type {GuestSignal} from "@/server/cloudbeds-guest-intelligence";
import {dobToday,dobSnapshot} from './fixtures/dob-population';

const mocks=vi.hoisted(()=>({snapshot:vi.fn()}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"synthetic"})})}));
vi.mock("@/server/house-store",()=>({sessionUser:async()=>({id:"synthetic-operator"})}));
vi.mock("@/server/access-control",()=>({userHasPermissionResolved:async()=>true,permissionDenied:vi.fn()}));
vi.mock("@/server/cloudbeds-sync",()=>({getCanonicalCloudbedsGuests:async()=>({data:{date:"2026-10-01",birthdayHorizonEnd:"2026-10-07",guests:[],nationalities:{countries:[],totalGuests:3,representedGuests:3,unknownGuests:0}}}),getCanonicalCloudbedsNationalities:async()=>({data:{nationalities:{countries:[],totalGuests:3,representedGuests:3,unknownGuests:0}}}),getCanonicalCloudbedsToday:async()=>({data:{counts:{inHouseGuests:3}}})}));
vi.mock("@/server/cloudbeds-dob-snapshot",async importOriginal=>({...await importOriginal<typeof import('@/server/cloudbeds-dob-snapshot')>(),getCloudbedsDobSnapshot:mocks.snapshot,readCloudbedsDobSnapshot:mocks.snapshot}));
vi.mock("@/server/canonical-data",()=>({readCanonicalDataMany:async()=>new Map([['pms-today',{data:dobToday([guest('today'),guest('known')],1,'2026-10-01T13:00:00Z','2026-10-01'),sync:{syncedAt:'2026-10-01T13:00:00Z'}}]])}));
vi.mock("@/server/cloudbeds-checkin-audit",()=>({getCloudbedsCheckInActors:async()=>({}),ensureCloudbedsCheckInTracking:async()=>({})}));
vi.mock("@/server/dob-three-s",()=>({syncDobThreeSIfActivated:async()=>null}));

const guest=(guestID:string,status="checked_in",birthDate:string|null=null):GuestSignal=>({guestID,reservationID:`r-${guestID}`,guestName:`Synthetic ${guestID}`,birthDate,checkIn:"2026-09-28",checkOut:"2026-10-01",status,birthdayToday:false,birthdayDate:null,birthdayInDays:null,balance:null,currency:null,stayCount:null,returning:null,lastStayDate:null,nationalityCode:null,nationalityName:null});
afterEach(()=>vi.useRealTimers());

describe("DOB detail population boundary",()=>{
 it("uses the same current population and partial-source label for retained Overview coverage",async()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date("2026-10-01T13:00:00Z"));
  mocks.snapshot.mockResolvedValue(dobSnapshot([guest('today'),guest('known','checked_in','1990-01-01')],{expected:103,complete:false,stamp:'2026-10-01T12:00:00Z',serviceDate:'2026-10-01',evidence:{'g:today':'DOB_ABSENT_CONFIRMED'}}));
  const {readOverviewRetainedGuests}=await import("@/server/overview-retained-guests");
  const overview=await readOverviewRetainedGuests();
  expect(overview).toMatchObject({guestDataCoverage:{expectedGuests:3,profileRecords:2,profileMissing:1,populationComplete:false,dobKnown:1,birthdayAlertsComplete:false},dobSync:{status:"PARTIAL"},birthdays:[]});
  const {GET}=await import('@/app/api/integrations/cloudbeds/dob-missing/route');
  const body=await (await GET()).json();expect(body.coverage.dobCoverage).toEqual(overview?.guestDataCoverage?.dobCoverage);
 });
 it("includes checkout-today identities, excludes departed guests, and exposes unread positions as a shortfall",async()=>{
  mocks.snapshot.mockResolvedValue(dobSnapshot([guest('today'),guest('today'),guest('known','checked_in','1990-01-01'),guest('departed','checked_out')],{complete:false,stamp:'2026-10-01T12:00:00Z',serviceDate:'2026-10-01',evidence:{'g:today':'DOB_ABSENT_CONFIRMED'}}));
  const {GET}=await import("@/app/api/integrations/cloudbeds/dob-missing/route");
  const response=await GET(),body=await response.json();
  expect(response.status).toBe(200);
  expect(body.coverage).toMatchObject({expectedGuests:3,profileRecords:2,profileMissing:1,populationComplete:false,dobKnown:1,birthdayAlertsComplete:false});
  expect(body.missingGuests).toMatchObject([{guestID:"today"}]);expect(body.missingGuests).toHaveLength(1);
  expect(body.roster).toMatchObject({rows:2,shortfall:1,status:"PARTIAL"});
  expect(body.unattributedMissingCount).toBe(0);expect(body.unresolvedDobCount).toBe(1);
  expect(body.coverage).toMatchObject({dobCoverageStatus:'PARTIAL',dobUnknown:null,dobIdentifiedMissing:1,dobUnresolved:1});
 });
});
