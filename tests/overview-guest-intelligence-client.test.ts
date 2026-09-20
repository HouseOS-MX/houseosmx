import {beforeEach,describe,expect,it,vi} from "vitest";

beforeEach(()=>{vi.resetModules();vi.unstubAllGlobals();});

describe("Overview Guest Intelligence request sharing",()=>{
 it("coalesces simultaneous Overview and bridge reads",async()=>{
  const fetch=vi.fn(async()=>Response.json({ok:true,value:7}));vi.stubGlobal("fetch",fetch);
  const {loadOverviewGuestIntelligence}=await import("@/lib/overview-guest-intelligence-client");
  const [a,b]=await Promise.all([loadOverviewGuestIntelligence<{ok:true;value:number}>(),loadOverviewGuestIntelligence<{ok:true;value:number}>()]);
  expect(a.value).toBe(7);expect(b.value).toBe(7);expect(fetch).toHaveBeenCalledTimes(1);
 });

 it("serves the confirmed same-tab snapshot throughout the ten-minute interval",async()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date("2026-09-20T12:00:00Z"));const fetch=vi.fn(async()=>Response.json({ok:true,value:7}));vi.stubGlobal("fetch",fetch);
  const {loadOverviewGuestIntelligence,OVERVIEW_DOB_REFRESH_MS}=await import("@/lib/overview-guest-intelligence-client");
  await loadOverviewGuestIntelligence();vi.setSystemTime(new Date(Date.now()+OVERVIEW_DOB_REFRESH_MS-1));await loadOverviewGuestIntelligence();
  expect(fetch).toHaveBeenCalledTimes(1);vi.useRealTimers();
 });
});
