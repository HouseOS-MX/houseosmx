import React from "react";
import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {RevenueCheck} from "@/components/FinanceWorkspace";

let tree:ReactTestRenderer;
const read=vi.fn();
const date="2026-10-12";
const row={key:"houseRevenue",label:"House revenue",actual:12345,target:12000,targetRule:"Saved policy"};
const model={ok:true,actual:{date,currency:"MXN",completeness:"COMPLETE"},rows:[row]};
const output=()=>JSON.stringify(tree.toJSON());
const load=()=>act(async()=>{await tree.root.findByType("button").props.onClick()});
beforeEach(async()=>{
  vi.stubGlobal("React",React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  vi.stubGlobal("fetch",read.mockReset());
  await act(async()=>{tree=create(<RevenueCheck date={date}/>)});
});
afterEach(async()=>{await act(async()=>tree.unmount());vi.unstubAllGlobals()});

it("loads a daily target only on request and keeps zero distinct from missing",async()=>{
  expect(read).not.toHaveBeenCalled();
  read.mockResolvedValueOnce(Response.json({...model,rows:[{...row,actual:0}]}));
  await load();
  expect(read.mock.calls[0][0]).toBe("/api/reports/financial-targets?date="+date);
  expect(read.mock.calls[0][1].method).toBeUndefined();
  expect(output()).toContain("12,000.00 below target");
  read.mockResolvedValueOnce(Response.json({...model,rows:[{...row,actual:null}]}));
  await load();expect(output()).toContain("Comparison unavailable");
});
it("uses the service month and the existing period target instead of a daily target",async()=>{
  await act(async()=>tree.update(<RevenueCheck date={date} monthly/>));
  read.mockResolvedValueOnce(Response.json({...model,actual:{...model.actual,startDate:"2026-10-01",endDate:date},targets:[{...row,target:13000}]}));
  await load();
  expect(read.mock.calls[0][0]).toBe("/api/reports/financial-period?startDate=2026-10-01&endDate=2026-10-12");
  expect(output()).toContain("655.00 below target");
  expect(output()).not.toContain("above target");
});
it("does not score an incomplete comparison",async()=>{
  read.mockResolvedValueOnce(Response.json({...model,actual:{...model.actual,completeness:"PARTIAL"}}));
  await load();expect(output()).toContain("PARTIAL");expect(output()).toContain("Comparison unavailable");
});
it.each([403,503,200])("clears the previous figures after refusal, outage or wrong date (%i)",async status=>{
  read.mockResolvedValueOnce(Response.json(model));
  await load();expect(output()).toContain("above target");
  read.mockResolvedValueOnce(Response.json({...model,actual:{...model.actual,date:"2026-10-11"}},{status}));
  await load();expect(output()).not.toContain("12,345");expect(output()).toContain("Retry comparison");
});
