import {beforeEach,describe,expect,it,vi} from "vitest";
import {barInventoryAuthority,barInventoryScope,changeBarInventoryStandard,readBarInventoryStandard,APAPACHO_INVENTORY_PROPERTY as propertyId} from "@/server/bar-inventory-standard";
import {emptyBarInventoryStandardState,beginBarInventoryDraft,evaluateBarInventoryStatus} from "@/domain/bar-inventory-standard";
import type {AccessProfile,Permission} from "@/config/access/permissions";
import type {SharedDocument} from "@/server/house-store";
const mocks=vi.hoisted(()=>({get:vi.fn(),save:vi.fn(),inventory:vi.fn()}));
vi.mock("@/server/house-store",()=>({getSharedDocument:mocks.get,saveSharedDocument:mocks.save}));
vi.mock("@/server/parrot",()=>({getParrotInventorySnapshot:mocks.inventory}));
const profile=(id:string,permissions:Permission[]|"ALL"="ALL",properties:string[]=[propertyId]):AccessProfile=>({id,label:id,mode:"USER",permissions,properties});
const editorA=profile("A"),editorB=profile("B"),view=profile("view",["BAR_STOCK_VIEW"]),edit=profile("edit",["BAR_STOCK_VIEW","BAR_STANDARDS_EDIT"]),publisher=profile("publisher",["BAR_STOCK_VIEW","STANDARD_PUBLISH"]);
const item={uuid:"item-x",supplyId:"X",name:"Canonical Item X",presentationName:"case",presentationUnit:"UNIT",currentCountPresentation:6};
const owner={role:'Owner',active:true} as const;
let documents:Map<string,SharedDocument>;
beforeEach(()=>{
  documents=new Map();mocks.get.mockReset().mockImplementation(async(scope:string)=>structuredClone(documents.get(scope)??null));
  mocks.save.mockReset().mockImplementation(async(scope:string,state:unknown,revision:number,actor:string)=>{
    const current=documents.get(scope);if((current?.revision??0)!==revision)return {ok:false,current};
    const document={scope,state:structuredClone(state),revision:revision+1,updatedBy:actor,updatedAt:new Date().toISOString()};documents.set(scope,document);return {ok:true,document};
  });
  mocks.inventory.mockReset().mockResolvedValue({items:[item]});
});
const save=(actor:AccessProfile,revision:number,minimum=4,ideal=12)=>changeBarInventoryStandard(propertyId,actor,actor.id,{action:"SAVE",supplyUuid:item.uuid,minimum,ideal,expectedRevision:revision},owner);

describe("canonical per-supply MIN/PAR save",()=>{
  it("reads an absent standard without initializing from any user's cache",async()=>{
    expect(barInventoryAuthority(view,propertyId)).toEqual({read:true,edit:false,publish:false});
    expect((await readBarInventoryStandard(propertyId)).state).toEqual(emptyBarInventoryStandardState);expect(mocks.save).not.toHaveBeenCalled();
  });
  it("Save is immediately canonical; B reads and edits; A reloads; audit retains previous values",async()=>{
    expect((await save(edit,0)).status).toBe(200);
    const b=await readBarInventoryStandard(propertyId);expect(b.state.published?.thresholds[0]).toMatchObject({minimum:4,ideal:12});expect(b.state.draft).toBeNull();
    expect(evaluateBarInventoryStatus(item.currentCountPresentation,b.state.published?.thresholds[0])).toBe("BELOW_IDEAL");
    expect((await save(editorB,b.revision,8,24)).status).toBe(200);
    const a=await readBarInventoryStandard(propertyId);expect(a.state.published?.thresholds[0]).toMatchObject({minimum:8,ideal:24});
    expect(evaluateBarInventoryStatus(item.currentCountPresentation,a.state.published?.thresholds[0])).toBe("BELOW_MIN");
    expect(a.state.published?.thresholdChange).toMatchObject({propertyId,supplyUuid:item.uuid,supplyId:item.supplyId,name:item.name,previousMinimum:4,previousIdeal:12,minimum:8,ideal:24,actor:"B",timestamp:expect.any(String)});
    expect(a.state.history[0].thresholds[0]).toMatchObject({minimum:4,ideal:12});expect(a.state.history[0].thresholdChange?.actor).toBe("edit");
    expect(item.currentCountPresentation).toBe(6);expect([...documents.keys()]).toEqual([barInventoryScope(propertyId)]);
  });
  it("retains a legacy draft without publishing its unrelated values",async()=>{
    await save(edit,0);const current=documents.get(barInventoryScope(propertyId))!;
    const state=beginBarInventoryDraft((await readBarInventoryStandard(propertyId)).state,"old");state.draft!.thresholds[0].ideal=99;
    documents.set(current.scope,{...current,state});await save(edit,1,5,14);
    const read=await readBarInventoryStandard(propertyId);expect(read.state.draft?.thresholds[0].ideal).toBe(99);expect(read.state.published?.thresholds[0].ideal).toBe(14);
  });
  it("saving one supply preserves every other canonical threshold",async()=>{
    await save(edit,0);const document=documents.get(barInventoryScope(propertyId))!;
    const state=(await readBarInventoryStandard(propertyId)).state;
    const other={...state.published!.thresholds[0],supplyUuid:"other",name:"Other",minimum:2,ideal:7};state.published!.thresholds.push(other);
    documents.set(document.scope,{...document,state});await save(edit,1,8,24);
    expect((await readBarInventoryStandard(propertyId)).state.published?.thresholds.find(item=>item.supplyUuid==="other")).toEqual(other);
  });
  it("retains more than twenty prior saves with their audit records",async()=>{
    for(let i=0;i<25;i++)expect((await save(edit,i,i,30)).status).toBe(200);
    const read=await readBarInventoryStandard(propertyId);expect(read.state.history).toHaveLength(24);expect(read.state.history[23].thresholds[0].minimum).toBe(0);expect(read.state.history[23].thresholdChange?.actor).toBe("edit");
  });
  it("an unchanged save does not create an artificial audit revision",async()=>{await save(edit,0);await save(edit,1);expect((await readBarInventoryStandard(propertyId)).revision).toBe(1);});
  it("updatedBy is audit metadata only, never a creator filter",async()=>{
    await save(editorA,0);await save(editorB,1,5,14);expect((await readBarInventoryStandard(propertyId)).updatedBy).toBe("B");
    expect(mocks.get.mock.calls.every(([scope])=>typeof scope==="string"&&!scope.includes("A")&&!scope.includes("B"))).toBe(true);
  });
  it.each(["BEGIN","SAVE","CLEAR","DISCARD","PUBLISH"])("view-only user cannot %s",async action=>{
    expect((await changeBarInventoryStandard(propertyId,view,"view",{action,expectedRevision:0})).status).toBe(403);expect(mocks.save).not.toHaveBeenCalled();
  });
  it("requires edit authority; publisher alone cannot edit",async()=>{expect((await save(edit,0)).status).toBe(200);expect((await save(publisher,1)).status).toBe(403);});
  it.each(["BEGIN","CLEAR","DISCARD","PUBLISH"])("rejects retired %s commands without changing retained history",async action=>{await save(edit,0);const before=await readBarInventoryStandard(propertyId);expect((await changeBarInventoryStandard(propertyId,editorA,"A",{action,expectedRevision:1})).status).toBe(400);expect(await readBarInventoryStandard(propertyId)).toEqual(before);});
  it("denies users without read access and editors without this property's access",async()=>{
    for(const unauthorized of [profile("none",[]),profile("other","ALL",["ExampleB"])])expect((await save(unauthorized,0)).status).toBe(403);expect(mocks.get).not.toHaveBeenCalled();
  });
  it("isolates properties and does not reuse Apapacho's source for ExampleB or ExampleC",async()=>{
    await save(editorA,0);for(const other of ["ExampleB","ExampleC"]){expect((await readBarInventoryStandard(other)).state.published).toBeNull();expect((await changeBarInventoryStandard(other,profile("other","ALL",[other]),"other",{action:"SAVE",expectedRevision:0,supplyUuid:item.uuid,minimum:4,ideal:12},owner)).status).toBe(400);}expect(documents.size).toBe(1);
  });
  it("rejects stale saves without losing another user's canonical values",async()=>{
    await save(editorA,0);await save(editorB,1,5,14);expect((await save(editorA,1,9,99)).status).toBe(409);expect((await readBarInventoryStandard(propertyId)).state.published?.thresholds[0].ideal).toBe(14);
  });
  it("concurrent first saves use one unique scope and one compare-and-swap winner",async()=>{
    const results=await Promise.all([save(editorA,0),save(editorB,0,5,14)]);expect(results.map(r=>r.status).sort()).toEqual([200,409]);expect(documents.size).toBe(1);expect((await readBarInventoryStandard(propertyId)).revision).toBe(1);
  });
  it.each([[-1,12],[4,-1],[15,12],[NaN,12],[4,Infinity]])("rejects invalid MIN/PAR %s/%s without a write",async(minimum,ideal)=>{expect((await save(edit,0,minimum,ideal)).status).toBe(400);expect(mocks.save).not.toHaveBeenCalled();});
  it("failed writes never report success",async()=>{mocks.save.mockResolvedValueOnce({ok:false});expect((await save(edit,0)).status).toBe(409);});
  it("uses canonical catalog metadata and rejects fabricated supplies",async()=>{
    await save(edit,0);expect((await readBarInventoryStandard(propertyId)).state.published?.thresholds[0].name).toBe(item.name);
    expect((await changeBarInventoryStandard(propertyId,edit,"edit",{action:"SAVE",expectedRevision:1,supplyUuid:"fake",minimum:4,ideal:12},owner)).status).toBe(400);
  });
  it("does not silently hide or merge the legacy standard before the property migration",async()=>{
    documents.set("bar-inventory-standard",{scope:"bar-inventory-standard",revision:7,state:emptyBarInventoryStandardState,updatedAt:"old",updatedBy:"creator"});
    await expect(readBarInventoryStandard(propertyId)).rejects.toThrow("migration");expect((await readBarInventoryStandard("ExampleB")).state).toEqual(emptyBarInventoryStandardState);expect(mocks.save).not.toHaveBeenCalled();
  });
});

describe('canonical Owner threshold boundary',()=>{
 it.each(['Bar','General Manager','Bar Manager','Master'])('denies stale/direct %s edits before storage or provider work even with ALL grants',async role=>{
 const result=await changeBarInventoryStandard(propertyId,editorA,'Owner supplied by client',{action:'SAVE',expectedRevision:0,supplyUuid:item.uuid,minimum:999,ideal:999},{role,active:true} as any);
 expect(result.status).toBe(403);expect(mocks.get).not.toHaveBeenCalled();expect(mocks.inventory).not.toHaveBeenCalled();expect(mocks.save).not.toHaveBeenCalled();
 });
 it.each([undefined,{role:'Owner',active:false}])('fails closed with missing/inactive canonical identity',async user=>{
 expect((await changeBarInventoryStandard(propertyId,editorA,'A',{action:'SAVE',expectedRevision:0,supplyUuid:item.uuid,minimum:1,ideal:2},user as any)).status).toBe(403);expect(mocks.get).not.toHaveBeenCalled();
 });
});
