import {act,create,type ReactTestRenderer} from "react-test-renderer";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import IntegrationsPage from "@/app/operations/integrations/page";
import type {IntegrationHealthRow as Row} from "@/server/integration-health";

const asOf="2026-12-15T20:01:02Z";
const row=(key:string,status:Row["status"],source?:Row["source"]):Row=>({
  key,label:key,source,status,lastSuccess:null,latencyMs:0,serviceDate:null,message:"Details for "+key
});
const result=(rows:Row[])=>Response.json({ok:true,asOf,rows,summary:{
  live:rows.filter(r=>r.status==="LIVE").length,
  unavailable:rows.filter(r=>r.status==="UNAVAILABLE").length,
  partial:rows.filter(r=>["STALE","PARTIAL"].includes(r.status)).length
}});
let view:ReactTestRenderer;
const read=vi.fn<typeof fetch>();
const render=async()=>{await act(async()=>{view=create(<IntegrationsPage/>)});};
const tick=async()=>act(async()=>{await vi.advanceTimersByTimeAsync(60_000)});
const text=()=>JSON.stringify(view.toJSON());

beforeEach(()=>{
  vi.useFakeTimers();
  vi.stubGlobal("window",globalThis);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  vi.stubGlobal("fetch",read.mockReset());
});
afterEach(async()=>{
  await act(async()=>view.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("prioritizes failed checks and separates planned services without losing reported evidence",async()=>{
  read.mockResolvedValueOnce(result([
    {...row("parrot","LIVE"),lastSuccess:asOf,serviceDate:"2026-12-15"},
    row("whatsapp","UNAVAILABLE","WHATSAPP"),row("consistency","PARTIAL"),
    row("guests","STALE"),row("house-db","UNAVAILABLE"),row("diamo","UNAVAILABLE","DIAMO")
  ]));
  await render();
  expect(view.root.findAllByType("li").map(item=>item.findAllByType("span")[0].children[0]))
    .toEqual(["house-db","guests","consistency","parrot","whatsapp","diamo"]);
  for(const value of ["3 checks need attention","0 ms","14:01:02","2026-12-15","Details for diamo","Not reported"])
    expect(text()).toContain(value);
  expect(read).toHaveBeenCalledWith("/api/integrations/health",expect.objectContaining({cache:"no-store"}));
});

it("does not mistake an empty or planned-only result for successful active checks",async()=>{
  read.mockResolvedValueOnce(result([])).mockResolvedValueOnce(result([row("diamo","UNAVAILABLE","DIAMO")]))
    .mockResolvedValueOnce(result([row("diamo","LIVE","DIAMO")]));
  await render();
  expect(text()).toContain("Connection status is unknown");
  await tick();
  expect(text()).toContain("No active checks reported");
  await tick();
  expect(text()).toContain("All active checks are live");
  expect(text()).not.toContain("Planned connections");
});

it("removes old live badges on a failed refresh, then recovers on the next read",async()=>{
  read.mockResolvedValueOnce(result([row("parrot","LIVE")]))
    .mockResolvedValueOnce(Response.json({ok:false,error:"Unable to read"},{status:503}))
    .mockResolvedValueOnce(result([row("parrot","STALE")]));
  await render();
  expect(text()).toContain("All active checks are live");
  await tick();
  expect(text()).toContain("Unable to read");
  expect(text()).not.toContain("LIVE");
  await tick();
  expect(text()).toContain("1 check needs attention");
  expect(text()).toContain("Confirm orders and sales");
  expect(text()).not.toContain("Unable to read");
});
