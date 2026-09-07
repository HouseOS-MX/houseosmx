import {beforeEach,describe,expect,it,vi} from "vitest";

const mocks=vi.hoisted(()=>({business:vi.fn()}));
vi.mock("@/server/house-store",()=>({storageHealth:async()=>({ok:true,mode:"supabase",managed:true})}));
vi.mock("@/server/cloudbeds-sync",()=>{
 const unavailable=async()=>{throw new Error("Source unavailable in this isolated test.")};
 return {getCanonicalCloudbedsBusiness:mocks.business,getCanonicalCloudbedsToday:unavailable,getCanonicalCloudbedsFinance:unavailable,getCanonicalCloudbedsGuests:unavailable,cloudbedsSyncStatus:async()=>({domains:[{syncedAt:null}]})};
});
vi.mock("@/server/parrot",()=>({getParrotTodaySnapshot:async()=>{throw new Error("Isolated source")}}));
vi.mock("@/server/data-consistency",()=>({getDataConsistencyReport:async()=>{throw new Error("Missing source")}}));
import {getIntegrationHealth} from "@/server/integration-health";

beforeEach(()=>vi.clearAllMocks());
describe("integration readiness reflects usable business data",()=>{
 it.each([
  ["UNAVAILABLE","PARTIAL","LIVE","PARTIAL"],
  ["LIVE","UNAVAILABLE","LIVE","PARTIAL"],
  ["UNAVAILABLE","UNAVAILABLE","LIVE","UNAVAILABLE"],
  ["LIVE","LIVE","LIVE","LIVE"],
  ["LIVE","LIVE","STALE","STALE"],
  ["PARTIAL","LIVE","STALE","PARTIAL"],
 ] as const)("booking mix %s, balances %s, checkpoint %s reports %s",async(bookingMix,balances,freshness,expected)=>{
  const syncedAt="2026-09-06T23:00:00.000Z";
  mocks.business.mockResolvedValue({data:{bookingMix:{status:bookingMix},balances:{status:balances}},sync:{freshness,syncedAt,revision:42}});
  const result=await getIntegrationHealth(),row=result.rows.find(item=>item.key==="cloudbeds-business");
  expect(row?.status).toBe(expected);
  expect(row?.lastSuccess).toBe(expected==="UNAVAILABLE"?null:syncedAt);
  expect(row?.message).toContain(`booking mix ${bookingMix} · balances ${balances}`);
  expect(result.summary.live).toBe(expected==="LIVE"?2:1);
 });
});

