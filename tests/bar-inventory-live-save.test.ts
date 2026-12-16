import {afterAll,beforeAll,describe,expect,it,vi} from "vitest";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import type {DatabaseSync} from "node:sqlite";
import type {AccessProfile} from "@/config/access/permissions";
import type {BarInventoryStandardState} from "@/domain/bar-inventory-standard";
const mocks=vi.hoisted(()=>({profile:vi.fn(),role:"Owner"}));
vi.mock("next/headers",()=>({cookies:async()=>({get:()=>({value:"unit-test-session"})})}));
vi.mock("@/server/access-control",()=>({resolvedAccessProfileForUser:mocks.profile,userHasPermissionResolved:async()=>true,permissionDenied:()=>Response.json({error:"Denied"},{status:403})}));
// Authentication is mocked; no user or session row is ever created.
vi.mock("@/server/house-store",async()=>({...await vi.importActual<typeof import("@/server/house-store")>("@/server/house-store"),sessionUser:async()=>({id:"synthetic-owner",displayName:"Test actor",role:mocks.role,active:true})}));
vi.mock("@/server/parrot",()=>({getParrotInventorySnapshot:async()=>({ok:true,source:"parrot",items:[{uuid:"fixture-indio",supplyId:"fixture",name:"Indio",presentationName:"bottle",currentCountPresentation:10,currentCountRecipe:10,minCount:0,idealCount:0,status:"OK",lastCountDate:"2026-10-01"}],summary:{supplies:1,counted:1,negativeStock:0,minConfigured:0,idealConfigured:0}})}));
const propertyId="8335835769864192";
const editor:AccessProfile={id:"fixture-profile",label:"Fixture profile",mode:"USER",permissions:["BAR_STOCK_VIEW","BAR_STANDARDS_EDIT"],properties:[propertyId]};
const root=mkdtempSync(path.join(tmpdir(),"houseos-bar-save-"));
let POST:typeof import("@/app/api/bar/inventory-standard/route").POST;
let GET:typeof import("@/app/api/bar/inventory-standard/route").GET;
let live:typeof import("@/app/api/integrations/parrot/inventory/route").GET;
let store:typeof import("@/server/house-store");
beforeAll(async()=>{
  vi.stubEnv("HOUSEOS_DB_PATH",path.join(root,"isolated.sqlite"));for(const key of ["SUPABASE_URL","NEXT_PUBLIC_SUPABASE_URL","SUPABASE_SECRET_KEY","SUPABASE_SERVICE_ROLE_KEY","VERCEL"])vi.stubEnv(key,"");vi.stubEnv("HOUSEOS_REQUIRE_MANAGED_DB","false");
  mocks.profile.mockResolvedValue(editor);({POST,GET}=await import("@/app/api/bar/inventory-standard/route"));({GET:live}=await import("@/app/api/integrations/parrot/inventory/route"));store=await import("@/server/house-store");
});
afterAll(()=>{(globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync}).__houseOsDb?.close();delete (globalThis as typeof globalThis&{__houseOsDb?:DatabaseSync}).__houseOsDb;vi.unstubAllEnvs();rmSync(root,{recursive:true,force:true});});
const request=()=>new Request(`http://localhost/api/bar/inventory-standard?propertyId=${propertyId}`);
const save=(expectedRevision:number,minimum:number,ideal:number)=>POST(new Request(request(),{method:"POST",body:JSON.stringify({action:"SAVE",expectedRevision,supplyUuid:"fixture-indio",minimum,ideal})}));
describe("bounded canonical persistence using the real local storage adapter",()=>{
  it("Save persists, a fresh reader sees it, live API uses it, and restoration retains both audit entries",async()=>{
    expect(store.storageMode()).toBe("sqlite");expect(await store.countUsers()).toBe(0);
    expect((await save(0,8,24)).status).toBe(200);
    const first=await (await GET(request())).json();expect(first.state.published.thresholds[0]).toMatchObject({minimum:8,ideal:24});expect(first.state.draft).toBeNull();
    expect((await (await live(new Request(`http://localhost/api/integrations/parrot/inventory?propertyId=${propertyId}`))).json()).items[0]).toMatchObject({houseMinimum:8,houseIdeal:24,status:"BELOW_IDEAL",currentCountPresentation:10});
    expect((await save(1,12,30)).status).toBe(200);
    const second=await store.getSharedDocument(`bar-inventory-standard:${propertyId}`),secondState=second!.state as BarInventoryStandardState;
    expect(secondState.published?.thresholdChange).toMatchObject({propertyId,previousMinimum:8,previousIdeal:24,minimum:12,ideal:30,actor:"Test actor"});expect(secondState.history[0].thresholds[0]).toMatchObject({minimum:8,ideal:24});
    expect((await (await live(new Request(`http://localhost/api/integrations/parrot/inventory?propertyId=${propertyId}`))).json()).items[0]).toMatchObject({status:"BELOW_MIN",currentCountPresentation:10});
    mocks.profile.mockResolvedValue({...editor,permissions:["BAR_STOCK_VIEW"]});const reader=await (await GET(request())).json();expect(reader.permissions.edit).toBe(false);expect(reader.state.published.thresholds[0].minimum).toBe(12);expect((await save(2,13,30)).status).toBe(403);
    mocks.profile.mockResolvedValue(editor);expect((await save(2,8,24)).status).toBe(200);
    const restored=await (await GET(request())).json();expect(restored.state.published.thresholds[0]).toMatchObject({minimum:8,ideal:24});expect(restored.state.history).toHaveLength(2);expect(restored.state.published.thresholdChange).toMatchObject({previousMinimum:12,previousIdeal:30,minimum:8,ideal:24});
    expect(await store.getSharedDocument("bar-inventory-standard:ExampleB")).toBeNull();expect(await store.countUsers()).toBe(0);
  });
});

it('rejects an already-open staff editor/direct POST without touching saved values or history',async()=>{
 mocks.role='Bar';mocks.profile.mockResolvedValue(editor);const before=await store.getSharedDocument('bar-inventory-standard:'+propertyId);
 const denied=await POST(new Request(request(),{method:'POST',body:JSON.stringify({action:'SAVE',expectedRevision:before!.revision,supplyUuid:'fixture-indio',minimum:999,ideal:999,role:'Owner',thresholdEdit:true})}));expect(denied.status).toBe(403);expect(await store.getSharedDocument('bar-inventory-standard:'+propertyId)).toEqual(before);
 const read=await (await GET(request())).json();expect(read.permissions).toMatchObject({read:true,edit:true,thresholdEdit:false});expect(read.state).toEqual(before!.state);mocks.role='Owner';
});
