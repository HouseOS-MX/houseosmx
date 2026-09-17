import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {describe,it,expect} from "vitest";
import NoShowSourceContext from "@/components/NoShowSourceContext";
import type {GuestCase} from "@/domain/types";

const row=(sourceStatus:string,status="OPEN")=>({category:"No-show",status,noShow:{sourceStatus,lastObservedAt:"2026-09-16T14:40:59.534Z"}} as GuestCase);
const render=(value:GuestCase)=>renderToStaticMarkup(React.createElement(NoShowSourceContext,{row:value}));
describe("retained no-show source presentation",()=>{
 it.each(["checked_in","checked_out","canceled","cancelled"])("distinguishes retained %s evidence from current absence without mutating it",source=>{
  const value=row(source),before=JSON.stringify(value),html=render(value);
  expect(html).toContain("Arrival follow-up — evidence incomplete");
  expect(html).toContain("explicit review of contact, payment, inventory and reservation outcomes");
  expect(html).toContain('dateTime="2026-09-16T14:40:59.534Z"');
  expect(html).toContain("Current synchronization is not confirmed");
  expect(JSON.stringify(value)).toBe(before);
 });
 it("keeps explicit no-show evidence visible without claiming live freshness",()=>{const html=render(row("no_show"));expect(html).toContain("Recorded Cloudbeds status: No-show");expect(html).not.toContain("source status changed");expect(html).toContain("Current synchronization is not confirmed");});
 it("does not reopen resolved historical cases in presentation",()=>{const html=render(row("checked_out","RESOLVED"));expect(html).toContain("Historical case and resolution evidence retained");expect(html).not.toContain("case remains open");});
 it("shows unavailable evidence rather than inventing status or timestamp",()=>{const html=render({category:"No-show",status:"OPEN"} as GuestCase);expect(html).toContain("UNKNOWN");expect(html).toContain("Last observed: Unavailable");expect(html).not.toContain("<time");});
 it("preserves unknown source values without inventing an interpretation",()=>{expect(render(row("new_provider_status"))).toContain("new_provider_status");expect(render(row("new_provider_status"))).not.toContain("Retained no-show follow-up");});
 it("does not add no-show information to unrelated guest cases",()=>{expect(render({category:"Noise"} as GuestCase)).toBe("");});
});

describe("arrival evidence classification",()=>{
 it.each(["confirmed","checked_in","checked_out"])("does not present inferred %s history as an explicit no-show",source=>{
  const value=row(source);value.noShow!.detectionKind="OVERDUE_NON_ARRIVAL";
  const before=JSON.stringify(value),html=render(value);
  expect(html).toContain("Overdue arrival — review required");
  expect(html).toContain("not proof of physical absence");
  expect(html).toContain("arrival or extension history");
  expect(html).not.toContain("Cloudbeds-reported no-show");
  expect(JSON.stringify(value)).toBe(before);
 });
 it("preserves explicit provider classification as recorded evidence",()=>{
  const value=row("no_show");value.noShow!.detectionKind="EXPLICIT_NO_SHOW";
  expect(render(value)).toContain("Cloudbeds-reported no-show");
  expect(render(value)).not.toContain("Inferred from");
 });
});
