import {describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));
const load=vi.hoisted(()=>vi.fn().mockResolvedValue({schemaVersion:2,dorm:{abr:200,occupancyPct:25},private:{adr:1500,occupancyPct:50}}));
vi.mock("@/server/accommodation-performance",()=>({getAccommodationPerformance:load}));
import {atlasToolDefinitions,executeAtlasTool,atlasReplayToolDefinitions} from "@/server/atlas-tools";
describe("Atlas canonical accommodation read",()=>{
 it("returns the identical canonical provider without a separate formula",async()=>{const model=await executeAtlasTool("get_accommodation_performance",{start_date:"2026-09-29",end_date:"2026-09-30"},"owner-synthetic");expect(load).toHaveBeenCalledWith("2026-09-29","2026-09-30");expect(model).toEqual(await load("2026-09-29","2026-09-30"));});
 it("describes separated rates and does not expand time-T replay",()=>{expect(atlasToolDefinitions.find(row=>row.name==="get_accommodation_performance")?.description).toContain("Dorm ABR");expect(atlasReplayToolDefinitions.map(row=>row.name)).not.toContain("get_accommodation_performance");});
});
