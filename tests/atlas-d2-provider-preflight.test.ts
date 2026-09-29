import {beforeEach,describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));
import {atlasD2MutationDelta} from "@/server/atlas-d2-mutation-sentinel";
import {atlasD2PreflightAllowed} from "@/server/atlas-d2-preflight-guard";

const isolated={VERCEL_ENV:"preview",HOUSEOS_PREVIEW_ISOLATED:"true",HOUSEOS_PREVIEW_SUPABASE_REF:"ibpervapzxpkpxhuownv",SUPABASE_URL:"https://ibpervapzxpkpxhuownv.supabase.co"} as NodeJS.ProcessEnv;

describe("D2 real-provider preflight guard",()=>{
  it("allows only the established isolated Preview identity",()=>expect(atlasD2PreflightAllowed(isolated)).toBe(true));
  it.each([{VERCEL_ENV:"production"},{HOUSEOS_PREVIEW_ISOLATED:"false"},{HOUSEOS_PREVIEW_SUPABASE_REF:"ovpcjlrafcvqiholopfd"},{SUPABASE_URL:"https://ovpcjlrafcvqiholopfd.supabase.co"}])("fails closed for %o",change=>expect(atlasD2PreflightAllowed({...isolated,...change})).toBe(false));
  it("computes every mutation sentinel delta",()=>{const before={threads:2,messages:3,toolLogs:4,learningCandidates:5,candidateEvents:6,privateMemories:7,physicsVersions:8,evidenceClassifications:9};expect(atlasD2MutationDelta(before,{...before,messages:4})).toEqual({...Object.fromEntries(Object.keys(before).map(key=>[key,0])),messages:1})});
  it("keeps provider execution store false and the protected route free of persistence calls",async()=>{const source=await import("node:fs/promises").then(fs=>fs.readFile("src/server/atlas-agent.ts","utf8")),route=await import("node:fs/promises").then(fs=>fs.readFile("src/app/api/system/atlas-d2-provider-preflight/route.ts","utf8")),page=await import("node:fs/promises").then(fs=>fs.readFile("src/app/operations/physics/provider-preflight/page.tsx","utf8"));expect(source).toContain("model:MODEL,store:false");expect(route).toContain("timingSafeEqual");expect(route).not.toContain("export const GET=POST");expect(page).toContain("window.location.hash.slice(1)");expect(route+page).not.toMatch(/appendAtlasMessage|createAtlasThread|logAtlasTool|save_private_memory|propose_physics_learning_candidate/)});
});
