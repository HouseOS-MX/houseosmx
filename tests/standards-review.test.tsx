import React from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {it,expect,vi,afterEach} from "vitest";
import Standards from "@/app/operations/standards/page";

const runtime=vi.hoisted(()=>({
  state:{standardAudits:[
    {id:"due",area:"Lobby",status:"DUE"},
    {id:"failed",area:"Showers",status:"FAILED",finding:"Cold",correctiveAction:"Check heater"}
  ]},
  sync:{status:"SYNCED"},runStandardAudit:vi.fn(),addAudit:vi.fn()
}));
vi.mock("next/link",()=>({default:"a"}));
vi.mock("@/components/HouseRuntime",()=>({useHouseRuntime:()=>runtime}));
let page:ReactTestRenderer;
afterEach(async()=>{
  if(page)await act(async()=>page.unmount());
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("separates past failures and incomplete checks and keeps field actions intact",async()=>{
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  const standards=["Ready","Occupancy","Birthday"].map(title=>({id:title,title,standard_key:title}));
  const standardAudits=["COMPLIANT","NON_COMPLIANT","INCOMPLETE","NON_COMPLIANT"].map((result,i)=>({
    id:String(i),entity_id:standards[i%3].title,occurred_at:"2026-12-10T12:00:00Z",payload_json:{result}
  }));
  vi.stubGlobal("fetch",async()=>Response.json({ok:true,data:{standards,standardAudits}}));
  await act(async()=>{page=create(<Standards/>)});
  const select=async(label:string)=>act(async()=>{
    page.root.findAllByType("button").find(b=>b.children.join("")===label)!.props.onClick();
  });
  const headings=()=>page.root.findAllByType("h3").map(h=>h.children.join(""));
  await select("Below Standard");
  expect(headings()).toEqual(["Showers","Occupancy"]);
  expect(JSON.stringify(page.toJSON())).toContain("Check heater");
  await select("History");
  expect(headings()).toEqual(["Ready","Occupancy","Birthday","Ready","Lobby","Showers"]);
  await select("Verification");
  expect(runtime.addAudit).not.toHaveBeenCalled();
  await select("Start audit");
  expect(runtime.runStandardAudit).toHaveBeenCalledWith("due","IN_PROGRESS");
  await act(async()=>page.root.findByProps({"aria-label":"Safety 0 Failure"}).props.onClick());
  expect(runtime.addAudit).toHaveBeenCalledWith("AUDIT_SCORE","Safety scored 0/3");
  await select("Log condition as Neglect");
  expect(runtime.addAudit).toHaveBeenCalledWith("CONDITION","Condition classified as Neglect");
});
