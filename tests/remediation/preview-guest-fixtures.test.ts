import {expect,it,vi} from "vitest";
vi.mock("@/server/house-store",()=>({getSharedDocument:vi.fn()}));
import {getSharedDocument} from "@/server/house-store";
import {previewGuestFixturesAllowed,readPreviewGuestFixture} from "@/server/preview-guest-fixtures";
const isolated={VERCEL_ENV:"preview",HOUSEOS_PREVIEW_ISOLATED:"true",HOUSEOS_PREVIEW_SUPABASE_REF:"ibpervapzxpkpxhuownv",SUPABASE_URL:"https://ibpervapzxpkpxhuownv.supabase.co"};
it("allows only the exact isolated hosted Preview",()=>{expect(previewGuestFixturesAllowed(isolated)).toBe(true);for(const change of [{VERCEL_ENV:"production"},{HOUSEOS_PREVIEW_ISOLATED:"false"},{HOUSEOS_PREVIEW_SUPABASE_REF:"other"},{SUPABASE_URL:"https://other.supabase.co"}])expect(previewGuestFixturesAllowed({...isolated,...change})).toBe(false)});
it("does not even read fixtures outside isolated Preview",async()=>{vi.stubEnv("VERCEL_ENV","production");try{expect(await readPreviewGuestFixture()).toBeNull();expect(getSharedDocument).not.toHaveBeenCalled()}finally{vi.unstubAllEnvs()}});

it("creates distinct synthetic identities for repeated rehearsals without resetting prior evidence",async()=>{
 for(const [key,value] of Object.entries(isolated))vi.stubEnv(key,value);
 try{
  vi.mocked(getSharedDocument).mockImplementation(async scope=>({scope,revision:1,updatedAt:"",updatedBy:"test",state:scope==="operating-mode"?{mode:"DEVELOPMENT",propertyId:"8335835769864192"}:{enabled:true,expiresAt:new Date(Date.now()+60000).toISOString(),runTag:"ATOMIC-20260906"}}));
  const result=await readPreviewGuestFixture();
  expect(result?.guests[0].reservationID).toBe("AUDIT-SYNTHETIC-DELIVERY-ATOMIC-20260906");
  expect(result?.guests[0].guestID).toBe("AUDIT-GUEST-DELIVERY-ATOMIC-20260906");
 }finally{vi.unstubAllEnvs();}
});
