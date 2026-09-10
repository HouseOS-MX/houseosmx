import {beforeEach,expect,it,vi} from "vitest";

const state=vi.hoisted(()=>({
 document:{state:{ok:true,source:"parrot",date:"2026-09-10",asOf:"2026-09-10T12:52:00.000Z",freshness:"LIVE",summary:{},coverage:{}},revision:1} as any,
 waited:null as any,
}));

vi.mock("@/server/house-store",()=>({
 getSharedDocument:vi.fn(async()=>state.document),
 saveSharedDocument:vi.fn(),
}));
vi.mock("@/server/integration-secrets",()=>({getIntegrationSecret:vi.fn()}));
vi.mock("@/server/parrot",()=>({APAPACHO_PARROT_STORES:[],normalizeParrotSnapshot:vi.fn()}));
vi.mock("@/server/shared-refresh-lease",()=>({
 tryAcquireSharedRefreshLease:vi.fn(async()=>({acquired:false,scope:"refresh-lease",owner:"other",expiresAt:"2026-09-10T12:53:30.000Z"})),
 releaseSharedRefreshLease:vi.fn(),
 waitForSharedSnapshot:vi.fn(async(_scope:string,read:(value:unknown)=>unknown)=>state.waited?read(state.waited):null),
}));

import {getFastParrotTodaySnapshot} from "@/server/parrot-today-fast";

beforeEach(()=>{
 vi.useFakeTimers({toFake:["Date"]});
 vi.setSystemTime(new Date("2026-09-10T12:53:00.000Z"));
 state.waited=null;
});

it("waits for the in-flight authoritative refresh instead of manufacturing a stale oscillation",async()=>{
 state.waited={...state.document.state,asOf:"2026-09-10T12:53:02.000Z",freshness:"LIVE"};
 await expect(getFastParrotTodaySnapshot()).resolves.toMatchObject({asOf:"2026-09-10T12:53:02.000Z",freshness:"LIVE"});
});

it("returns the last known snapshot as stale only when the in-flight refresh does not finish",async()=>{
 await expect(getFastParrotTodaySnapshot()).resolves.toMatchObject({asOf:"2026-09-10T12:52:00.000Z",freshness:"STALE",warning:expect.stringContaining("still running")});
});
