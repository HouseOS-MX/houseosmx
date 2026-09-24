import {beforeEach,describe,expect,it,vi} from "vitest";

const mocks=vi.hoisted(()=>({read:vi.fn(),save:vi.fn(),refresh:vi.fn(),horizon:vi.fn()}));
vi.mock("@/server/house-store",()=>({getSharedDocument:mocks.read,saveSharedDocument:mocks.save}));
vi.mock("@/server/daily-house-brief-snapshot",()=>({readDailyBriefSnapshot:vi.fn(),refreshDailyBriefSnapshotFromFreshSources:mocks.refresh}));
vi.mock("@/server/cloudbeds-birthday-horizon",()=>({getCloudbedsBirthdayHorizon:mocks.horizon}));
vi.mock("@/server/cloudbeds-travel-party",()=>({getBirthdayPartyContexts:async()=>({})}));
vi.mock("@/server/three-s-read",()=>({getThreeSOverview:async()=>({signals:[]})}));
vi.mock("@/server/control-engine",()=>({getRetainedControlQueue:async()=>({items:[]})}));
vi.mock("@/server/cloudbeds-operations",()=>({getCloudbedsOperationsQueue:async()=>({turnover:[],arrivalReadiness:[]})}));

import {tomorrowBirthdayObservationAssignment} from "@/domain/daily-brief-birthday-assignment";
import {publishDailyBrief} from "@/server/published-daily-house-brief";

const date="2026-09-06";
const ana={reservationID:"ana-stay",guestID:"ana-guest",guestName:"Ana Prada",birthDate:"1992-09-07",checkIn:date,checkOut:"2026-09-08",status:"checked_in",birthdayToday:false,birthdayDate:"2026-09-07",birthdayInDays:1,balance:null,currency:"MXN",stayCount:null,returning:null,lastStayDate:null,nationalityCode:"CO",nationalityName:"Colombia"};

function freshCore(){return{version:1,date,generatedAt:"2026-09-06T13:05:00.000Z",refreshedAt:"2026-09-06T13:05:00.000Z",data:{today:{ok:true,date,asOf:"2026-09-06T13:05:00.000Z",source:"CLOUDBEDS_PMS",propertyID:"property",counts:{}},turnover:{ok:true,date,scheduledUnits:0,plannedUnits:0,releasedUnits:0,pendingDepartureUnits:0,extendedUnits:0},guests:{ok:true,date,birthdayHorizonDays:7,upcomingBirthdays:[],nationalities:{countries:[],representedGuests:0,unknownGuests:0,totalGuests:0},guestDataCoverage:{expectedGuests:0,dobKnown:0,dobUnknown:0,dobCoverageStatus:"AVAILABLE"}}}};
}

beforeEach(()=>{
 vi.clearAllMocks();
 mocks.read.mockImplementation(async(scope:string)=>scope==="tools"||scope==="guest-moments"?{scope,revision:1,state:{}}:null);
 mocks.save.mockImplementation(async(scope:string,state:unknown)=>({ok:true,document:{scope,revision:1,state}}));
 mocks.refresh.mockResolvedValue(freshCore());
});

describe("Daily Brief birthday readiness",()=>{
 it("withholds the canonical immutable brief when the birthday horizon cannot be evaluated",async()=>{
  mocks.horizon.mockRejectedValue(new Error("birthday source unavailable"));
  expect(await publishDailyBrief(date)).toBeNull();
  expect(mocks.save).not.toHaveBeenCalled();
 });

 it("retains a tomorrow birthday and assigns the named observation to Front Desk",async()=>{
  mocks.horizon.mockResolvedValue({guests:[ana],upcomingBirthdays:[ana],diagnostics:{}});
  const brief=await publishDailyBrief(date);
  expect(brief?.data.guests?.upcomingBirthdays).toEqual([ana]);
  expect(tomorrowBirthdayObservationAssignment("Ana Prada")).toEqual({label:"Ana birthday observation and recommendation",owner:"Front Desk",by:"this evening"});
  expect(mocks.save).toHaveBeenCalledWith("published-daily-house-brief:2026-09-06",expect.objectContaining({data:expect.objectContaining({guests:expect.objectContaining({upcomingBirthdays:[ana]})})}),0,expect.any(String));
 });
});

