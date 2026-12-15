import {renderToStaticMarkup} from "react-dom/server";
import {expect, it, vi} from "vitest";
import SensesPage from "@/app/operations/senses/page";
import {getThreeSOverview, type ThreeSOverview} from "@/server/three-s-read";

vi.mock("@/server/three-s-read", () => ({getThreeSOverview: vi.fn()}));
const stamp = "2026-04-04T06:21:02Z";
const device = {id:"d", name:"House source", status:"online", sense_type:"ROOMS", zone:"House",
  last_heartbeat_at:null, last_observation_at:stamp, last_error:null};
const reading = {id:"o", device_id:"d", occurred_at:stamp, observation_type:"TURNOVER_READINESS",
  numeric_value:null, unit:null, text_value:"VERIFIED_READY", confidence:null, payload_json:{}};
async function render(overrides:Partial<ThreeSOverview["senses"]>) {
  vi.mocked(getThreeSOverview).mockResolvedValueOnce({
    propertyId:"test", standards:[], signals:[], signalRequirements:[], standardAudits:[],
    senses:{devices:[], recentObservations:[], recentMusic:[], ...overrides}
  });
  return renderToStaticMarkup(await SensesPage());
}

it("shows reported status separately from errors and missing timestamps", async () => {
  const html = await render({devices:[device,
    {...device,id:"b",name:"Birthday",status:"ACTIVE",last_observation_at:null},
    {...device,id:"c",name:"Needs review",status:"offline"},
    {...device,id:"e",name:"Music source",status:"ONLINE",last_error:"internal diagnostic"}]});
  expect(html).toContain("3 of 4 report online");
  expect(html).toContain("2 to review");
  expect(html).toContain("No time recorded");
  expect(html).toContain("Error reported");
  expect(html).not.toContain("internal diagnostic");
  expect(html.indexOf("Needs review")).toBeLessThan(html.indexOf("House source"));
  expect(html).toContain("00:21:02");
});

it("keeps all 100 readings in topic order with newest first and no raw payloads", async () => {
  const html = await render({devices:[device],recentObservations:Array.from({length:100},(_,i)=>({
    ...reading,id:String(i),payload_json:{unitRef:"unit-"+i,requirementId:"req-"+i,privateField:"private data"}
  }))});
  expect(html.match(/<ol\b/g)).toHaveLength(1);
  expect(html.match(/<li\b/g)).toHaveLength(101);
  expect(html.indexOf("Unit unit-0")).toBeLessThan(html.indexOf("Unit unit-99"));
  expect(html).toContain("Requirement req-99");
  expect(html).not.toContain("private data");
});

it("preserves birthday, profile, numeric, unrecognized and music evidence", async () => {
  const html = await render({recentObservations:[
    {...reading,observation_type:"GUEST_BIRTHDAY_ACTIVATION",payload_json:{birthdayDate:"2026-04-04",occurrence:"Arrival"}},
    {...reading,id:"a",observation_type:"GUEST_DOB_CAPTURE",payload_json:{guestRef:"GuestRef"}},
    {...reading,id:"b",observation_type:"GUEST_NATIONALITY_CAPTURE",payload_json:{unknownCount:2}},
    {...reading,id:"c",observation_type:"OTHER_READING",numeric_value:0,unit:"MXN",text_value:null},
  ], recentMusic:[{id:"m",detected_at:stamp,title:"A song",artist:"An artist",confidence:null,level_dbfs:0}]});
  for (const value of ["Birthday 2026-04-04","Arrival","GuestRef","2 unresolved guests","Other reading",
    "0 MXN","A song","An artist","0 dBFS","Source unavailable"]) expect(html).toContain(value);
});

it("keeps a failed read distinct from no observations and retains navigation", async () => {
  const empty = await render({});
  expect(empty).toContain("No sources registered");
  expect(empty).toContain("No observations recorded");
  expect(empty).toContain("No music detections");
  vi.mocked(getThreeSOverview).mockRejectedValueOnce(new Error("internal error details"));
  const failed = renderToStaticMarkup(await SensesPage());
  expect(failed).toContain("Senses unavailable");
  expect(failed).not.toMatch(/No sources registered|No reported errors|internal error details/);
  for (const page of ["standards","signals","senses"]) expect(failed).toContain("/operations/"+page);
});
