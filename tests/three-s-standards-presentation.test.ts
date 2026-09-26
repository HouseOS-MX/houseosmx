import {describe,expect,it} from "vitest";
import {readFileSync} from "node:fs";
import {governedStandardsWithLatestAudit} from "@/domain/three-s-standards-presentation";

const standard=(key:string,id=key)=>({id,standard_key:key,title:key,measurement_json:{trigger:`${key}:trigger`}});
const audit=(key:string,id:string,occurred_at:string,payload_json:Record<string,unknown>={})=>({id,entity_id:key,occurred_at,payload_json});

describe("Three-S Standards presentation",()=>{
 it("renders every unique active Standard backed by canonical governed audit history",()=>{
  const standards=[standard("std-frontdesk-dob-capture"),standard("std-cloudbeds-turnover"),standard("std-frontdesk-nationality-capture"),standard("std-bar-revenue-pace"),standard("std-draft-unrelated")];
  const audits=[audit("std-bar-revenue-pace","bar-new","2026-09-26T02:42:00Z",{serviceDate:"2026-09-25",revenue:6450,target:17000,paceState:"WATCH",result:"COMPLIANT"}),audit("std-bar-revenue-pace","bar-old","2026-09-26T02:40:00Z"),audit("std-frontdesk-dob-capture","dob","2026-09-26T02:30:00Z"),audit("std-cloudbeds-turnover","turnover","2026-09-26T02:31:00Z"),audit("std-frontdesk-nationality-capture","nationality","2026-09-26T02:32:00Z")];
  const rows=governedStandardsWithLatestAudit(standards,audits);
  expect(rows.map(row=>row.standard.standard_key)).toEqual(["std-frontdesk-dob-capture","std-cloudbeds-turnover","std-frontdesk-nationality-capture","std-bar-revenue-pace"]);
  expect(rows.find(row=>row.standard.standard_key==="std-bar-revenue-pace")?.latestAudit).toBe(audits[0]);
 });

 it("deduplicates duplicate canonical Standard rows and excludes unaudited records",()=>{
  const rows=governedStandardsWithLatestAudit([standard("std-bar-revenue-pace","one"),standard("std-bar-revenue-pace","two"),standard("std-not-governed")],[audit("std-bar-revenue-pace","audit","2026-09-26T02:42:00Z")]);
  expect(rows).toHaveLength(1);
  expect(rows[0].standard.id).toBe("one");
 });

 it("keeps the Standards page read-only and consumes canonical audit fields",()=>{
  const source=readFileSync(new URL("../src/app/operations/standards/page.tsx",import.meta.url),"utf8");
  expect(source).toContain("governedStandardsWithLatestAudit");
  expect(source).toContain("latestAudit.payload_json");
  expect(source).toContain("measurement_json?.trigger");
  expect(source).not.toContain('method:"POST"');
  expect(source).not.toContain("std-bar-revenue-pace\"||");
 });
});
