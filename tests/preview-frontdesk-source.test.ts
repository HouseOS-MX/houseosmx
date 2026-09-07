import {afterEach,describe,it,expect,vi} from "vitest";
const f=vi.hoisted(()=>({mode:"READY"}));
vi.mock("@/server/house-store",()=>({getSharedDocument:async(scope:string)=>({state:scope==="operating-mode"?{mode:"DEVELOPMENT",propertyId:"8335835769864192"}:{enabled:true,runTag:"PR65-SYNTHETIC",operatingDate:"2026-09-07",birthdaySource:"READY",frontDeskSource:f.mode,startedAt:new Date(Date.now()-1000).toISOString(),expiresAt:new Date(Date.now()+60000).toISOString()}})}));
import {readPreviewFrontDeskSource} from "@/server/preview-frontdesk-source";
const setup=()=>{vi.stubEnv("VERCEL_ENV","preview");vi.stubEnv("HOUSEOS_PREVIEW_SYNTHETIC_GUESTS","true");vi.stubEnv("HOUSEOS_PREVIEW_ISOLATED","true");vi.stubEnv("HOUSEOS_PREVIEW_SUPABASE_REF","ibpervapzxpkpxhuownv");vi.stubEnv("SUPABASE_URL","https://ibpervapzxpkpxhuownv.supabase.co");};
afterEach(()=>vi.unstubAllEnvs());
describe("isolated Front Desk fixture",()=>{
 it("cannot activate in Production even with all flags set",async()=>{setup();vi.stubEnv("VERCEL_ENV","production");expect(await readPreviewFrontDeskSource()).toBeNull();});
 it("cannot activate for another database",async()=>{setup();vi.stubEnv("SUPABASE_URL","https://wrong.supabase.co");expect(await readPreviewFrontDeskSource()).toBeNull();});
 it("provides explicitly synthetic totals only behind all guards",async()=>{setup();f.mode="READY";expect((await readPreviewFrontDeskSource())?.closing).toMatchObject({expectedCard:200,expectedCash:100,message:expect.stringContaining("SYNTHETIC ONLY")});});
 it.each(["RATE_LIMITED","UNAVAILABLE"])("fails closed for %s",async mode=>{setup();f.mode=mode;await expect(readPreviewFrontDeskSource()).rejects.toThrow("unavailable");});
});
