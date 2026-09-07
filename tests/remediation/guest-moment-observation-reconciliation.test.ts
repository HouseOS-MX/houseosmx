import {beforeEach,expect,it,vi} from "vitest";
import type {GuestMomentRecord} from "@/domain/guest-moments";

const fixture=vi.hoisted(()=>({
 state:{} as Record<string,GuestMomentRecord>,
 events:[] as unknown[],
 sourceFailure:false,
 candidates:[] as any[],
 refresh:vi.fn(),
}));

vi.mock("@/server/guest-birthday-preparation-control",()=>({
 birthdayPreparationSourceRef:(birthdayDate:string,reservationID:string,guestID:string|null)=>`birthday-preparation:${birthdayDate}:${reservationID}:${guestID||reservationID}`,
 refreshBirthdayPreparationControls:fixture.refresh,
}));

vi.mock("@/server/guest-moment-store",()=>({
 getGuestMoment:vi.fn(async(key:string)=>structuredClone(fixture.state[key]||null)),
 readGuestMoments:vi.fn(async()=>({state:structuredClone(fixture.state),revision:1})),
 saveGuestMoment:vi.fn(async(record:GuestMomentRecord)=>{fixture.state[record.key]=structuredClone(record);return{record:structuredClone(record),revision:1};}),
 saveGuestMomentState:vi.fn(async(updates:Record<string,GuestMomentRecord>)=>{fixture.state={...fixture.state,...structuredClone(updates)};return{state:structuredClone(fixture.state),revision:1};}),
}));

vi.mock("@/server/binding-store",()=>({
 appendOperationalEvent:vi.fn(async(event:unknown)=>{fixture.events.push(event);}),
 getRequirementByKey:vi.fn(async()=>null),
 upsertRequirement:vi.fn(),
}));

import {addGuestMomentObservation,refreshBirthdayGuestMoments} from "@/server/guest-moment-service";

const candidate={reservationID:"SYNTH-R",guestID:"SYNTH-G",guestName:"Synthetic Birthday Guest",checkIn:"2026-09-06",checkOut:"2026-09-09",status:"checked_in",birthdayDate:"2026-09-07",birthdayInDays:1,cloudbedsPartySize:1,cloudbedsContext:"SOLO"};
const key=`${candidate.reservationID}:${candidate.guestID}`;
const base:GuestMomentRecord={key,kind:"BIRTHDAY",reservationID:candidate.reservationID,guestID:candidate.guestID,guestName:candidate.guestName,birthdayDate:candidate.birthdayDate,operatingDate:"2026-09-06",createdAt:"2026-09-06T00:00:00Z",status:"OBSERVING",observations:[],personalizationRetention:"ALLOWED"};
const user={id:"synthetic-front-desk",userCode:"SYNTH-FD",displayName:"Synthetic Front Desk",role:"Reception",active:true,createdAt:"2026-09-06T00:00:00Z"};
const observe=(note:string)=>addGuestMomentObservation({key,sourceFunction:"Front Desk",actualContext:"ALONE",socialContext:"PRIVATE",note},user);

beforeEach(()=>{
 fixture.state={};fixture.events=[];fixture.sourceFailure=false;fixture.candidates=[candidate];fixture.refresh.mockReset();
 fixture.refresh.mockImplementation(async()=>{if(fixture.sourceFailure)throw new Error("synthetic Cloudbeds outage");return{ok:true,date:"2026-09-06",candidates:structuredClone(fixture.candidates),requirements:[],source:"SYNTHETIC_PREVIEW"};});
});

it("establishes the first canonical record from server-side birthday truth before saving an observation",async()=>{
 const saved=await observe("First synthetic observation");
 expect(fixture.refresh).toHaveBeenCalledOnce();
 expect(saved.observations.map(row=>row.note)).toEqual(["First synthetic observation"]);
 expect(fixture.state[key].sourceFacts?.source).toBe("CLOUDBEDS");
 expect(fixture.events).toHaveLength(1);
});

it("adds a second observation without unnecessary source reconciliation",async()=>{
 fixture.state={[key]:structuredClone(base)};
 await observe("First");await observe("Second");
 expect(fixture.refresh).not.toHaveBeenCalled();
 expect(fixture.state[key].observations.map(row=>row.note)).toEqual(["First","Second"]);
 expect(fixture.events).toHaveLength(2);
});

it("fails closed when authoritative birthday truth does not establish the requested key",async()=>{
 fixture.candidates=[];
 await expect(observe("Must not save")).rejects.toThrow("not an eligible birthday Guest Moment in current Cloudbeds truth");
 expect(fixture.state).toEqual({});expect(fixture.events).toHaveLength(0);
});

it("reports source failure clearly and saves nothing",async()=>{
 fixture.sourceFailure=true;
 await expect(observe("Must not save")).rejects.toThrow("Observation was not saved because current Cloudbeds birthday truth could not be verified");
 expect(fixture.state).toEqual({});expect(fixture.events).toHaveLength(0);
});

it("preserves observations during later source reconciliation",async()=>{
 fixture.state={[key]:{...structuredClone(base),observations:[{id:"existing",sourceFunction:"Front Desk",actor:"Synthetic Front Desk",createdAt:"2026-09-06T00:00:00Z",actualContext:"ALONE",socialContext:"PRIVATE",note:"Retain me"}]}};
 await refreshBirthdayGuestMoments();
 expect(fixture.state[key].observations.map(row=>row.note)).toEqual(["Retain me"]);
});
