import {describe,it,expect} from "vitest";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {GuestCaseTime} from "@/components/GuestCaseTime";
const render=(value:string)=>renderToStaticMarkup(createElement(GuestCaseTime,{value}));
describe("guest case timestamp presentation",()=>{
 it("shows Mexico City date/time while retaining the exact ISO source",()=>{
  const html=render("2026-09-15T17:04:41.163Z");
  expect(html).toContain("15 Sept 2026");expect(html).toContain("11:04 · CDMX");
  expect(html).toContain('dateTime="2026-09-15T17:04:41.163Z"');
 });
 it("handles calendar rollover and explicit offsets consistently",()=>{
  expect(render("2026-09-16T02:04:00Z")).toContain("15 Sept 2026");
  expect(render("2026-09-15T20:04:00-06:00")).toContain("20:04 · CDMX");
 });
 it("preserves clock-only and unknown legacy labels without inventing a date",()=>{
  for(const value of ["09:04","Yesterday","2026-09-15T17:04:41","invalid"]){expect(render(value)).toBe(`<span class="time">${value}</span>`);}
  expect(render("")).toContain("Time unavailable");
 });
});
