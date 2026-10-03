import {beforeEach,describe,expect,it,vi} from "vitest";

const mocks=vi.hoisted(()=>({read:vi.fn(),save:vi.fn(),refresh:vi.fn(),horizon:vi.fn(),controls:vi.fn()}));
vi.mock("@/server/house-store",()=>({getSharedDocument:mocks.read,saveSharedDocument:mocks.save}));
vi.mock("@/server/daily-house-brief-snapshot",()=>({readDailyBriefSnapshot:vi.fn(),refreshDailyBriefSnapshotFromFreshSources:mocks.refresh}));
vi.mock("@/server/cloudbeds-birthday-horizon",()=>({getCloudbedsBirthdayHorizon:mocks.horizon}));
vi.mock("@/server/cloudbeds-travel-party",()=>({getBirthdayPartyContexts:async()=>({})}));
vi.mock("@/server/three-s-read",()=>({getThreeSOverview:async()=>({signals:[]})}));
vi.mock("@/server/control-engine",()=>({getRetainedControlQueue:mocks.controls}));
vi.mock("@/server/cloudbeds-operations",()=>({getCloudbedsOperationsQueue:async()=>({turnover:[],arrivalReadiness:[]})}));
vi.mock('@/server/daily-brief-source-read',()=>({readDailyBriefSources:async()=>({threeS:{signals:[]},control:await mocks.controls(),queue:{date:'2026-09-06',asOf:'2026-09-06T13:05:00.000Z',turnover:[],arrivalReadiness:[]}})}));

import {tomorrowBirthdayObservationAssignment} from "@/domain/daily-brief-birthday-assignment";
import {publishDailyBrief,readPublishedDailyBrief,withCurrentDailyBriefExceptions} from "@/server/published-daily-house-brief";

const date="2026-09-06";
const ana={reservationID:"ana-stay",guestID:"ana-guest",guestName:"Ana Prada",birthDate:"1992-09-07",checkIn:date,checkOut:"2026-09-08",status:"checked_in",birthdayToday:false,birthdayDate:"2026-09-07",birthdayInDays:1,balance:null,currency:"MXN",stayCount:null,returning:null,lastStayDate:null,nationalityCode:"CO",nationalityName:"Colombia"};

function freshCore(){return{version:1,date,generatedAt:"2026-09-06T13:05:00.000Z",refreshedAt:"2026-09-06T13:05:00.000Z",data:{today:{ok:true,date,asOf:"2026-09-06T13:05:00.000Z",source:"CLOUDBEDS_PMS",propertyID:"property",counts:{}},turnover:{ok:true,date,scheduledUnits:0,plannedUnits:0,releasedUnits:0,pendingDepartureUnits:0,extendedUnits:0},guests:{ok:true,date,birthdayHorizonDays:7,upcomingBirthdays:[],nationalities:{countries:[],representedGuests:0,unknownGuests:0,totalGuests:0},guestDataCoverage:{expectedGuests:0,dobKnown:0,dobUnknown:0,dobCoverageStatus:"AVAILABLE"}}}};
}

beforeEach(()=>{
 vi.clearAllMocks();
 const documents=new Map<string,unknown>();
 mocks.read.mockImplementation(async(scope:string)=>documents.has(scope)?{scope,revision:1,state:documents.get(scope)}:['tools','guest-moments','house'].includes(scope)?{scope,revision:1,state:{}}:null);
 mocks.save.mockImplementation(async(scope:string,state:unknown)=>{documents.set(scope,state);return{ok:true,document:{scope,revision:1,state}}});
 mocks.refresh.mockResolvedValue(freshCore());
 mocks.controls.mockResolvedValue({items:[]});
});

describe("Daily Brief birthday readiness",()=>{
 it("excludes Room Move Turnover from new publication while keeping other sections",async()=>{
  mocks.horizon.mockResolvedValue({guests:[],upcomingBirthdays:[],diagnostics:{}});
  mocks.controls.mockResolvedValue({items:[{id:"move",source:"GUEST",observation:"Room move turnover · Synthetic guest · Assignment moved",requiredOutcome:"Verify turnover",owner:"Cleaning",deadline:null,priority:"HIGH",status:"OPEN",escalation:{level:"NONE"}}]});
  const brief=await publishDailyBrief(date);
  expect(brief?.data.exceptions).toEqual([]);
  expect(brief?.data.today).toEqual(freshCore().data.today);
  expect(brief?.data.turnover).toEqual(freshCore().data.turnover);
  expect(mocks.save).toHaveBeenCalledWith(`published-daily-house-brief:${date}`,expect.objectContaining({data:expect.objectContaining({exceptions:[]})}),0,expect.any(String));
 });
 it("filters retained historical publications without rewriting them and stays excluded on live-source failure",async()=>{
  const threshold={id:"threshold",kind:"SIGNAL" as const,title:"Occupancy Threshold · 2026-10-05",summary:"2026-10-05 · 65/116 physical units · 56.03% · BELOW_THRESHOLD.",owner:null,deadline:null};
  const move={...threshold,id:"move",kind:"CONTROL" as const,title:"Room move turnover · Synthetic guest · Assignment moved"};
  const stored={...freshCore(),briefTime:"07:00",sourceSnapshotGeneratedAt:freshCore().refreshedAt,data:{...freshCore().data,guestMoments:{},programming:[],coverage:[],exceptions:[move,threshold]}};
  const before=JSON.stringify(stored);
  mocks.read.mockResolvedValue({state:stored,revision:1});
  const brief=await readPublishedDailyBrief(date);
  expect(brief?.data.exceptions).toEqual([threshold]);
  expect(brief?.data.today).toEqual(stored.data.today);
  expect(brief?.data.turnover).toEqual(stored.data.turnover);
  expect(brief?.data.programming).toEqual(stored.data.programming);
  expect(brief?.data.coverage).toEqual(stored.data.coverage);
  mocks.controls.mockRejectedValue(new Error("Current sources unavailable"));
  const fallback=await withCurrentDailyBriefExceptions(brief!).catch(()=>brief);
  expect(fallback?.data.exceptions).toEqual([threshold]);
  expect(JSON.stringify(stored)).toBe(before);
  expect(mocks.save).not.toHaveBeenCalled();
 });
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

