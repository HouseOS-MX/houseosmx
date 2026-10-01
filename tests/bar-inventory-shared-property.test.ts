import {beforeEach,describe,expect,it,vi} from "vitest";
import {barInventoryAuthority,barInventoryScope,changeBarInventoryStandard,readBarInventoryStandard,APAPACHO_INVENTORY_PROPERTY as propertyId} from "@/server/bar-inventory-standard";
import {emptyBarInventoryStandardState} from "@/domain/bar-inventory-standard";
import type {AccessProfile,Permission} from "@/config/access/permissions";
import type {SharedDocument} from "@/server/house-store";
const mocks=vi.hoisted(()=>({get:vi.fn(),save:vi.fn(),inventory:vi.fn()}));
vi.mock("@/server/house-store",()=>({getSharedDocument:mocks.get,saveSharedDocument:mocks.save}));
vi.mock("@/server/parrot",()=>({getParrotInventorySnapshot:mocks.inventory}));
const profile=(id:string,permissions:Permission[]|"ALL"="ALL",properties:string[]=[propertyId]):AccessProfile=>({id,label:id,mode:"USER",permissions,properties});
const editorA=profile("A"),editorB=profile("B"),view=profile("view",["BAR_STOCK_VIEW"]),edit=profile("edit",["BAR_STOCK_VIEW","BAR_STANDARDS_EDIT"]),publisher=profile("publisher",["BAR_STOCK_VIEW","STANDARD_PUBLISH"]);
const item={uuid:"item-x",supplyId:"X",name:"Canonical Item X",presentationName:"case",presentationUnit:"UNIT"};
let documents:Map<string,SharedDocument>;
beforeEach(()=>{
  documents=new Map();mocks.get.mockReset().mockImplementation(async(scope:string)=>structuredClone(documents.get(scope)??null));
  mocks.save.mockReset().mockImplementation(async(scope:string,state:unknown,revision:number,actor:string)=>{
    const current=documents.get(scope);if((current?.revision??0)!==revision)return {ok:false,current};
    const document={scope,state:structuredClone(state),revision:revision+1,updatedBy:actor,updatedAt:new Date().toISOString()};documents.set(scope,document);return {ok:true,document};
  });
  mocks.inventory.mockReset().mockResolvedValue({items:[item]});
});
const save=(actor:AccessProfile,revision:number,minimum=4,ideal=12)=>changeBarInventoryStandard(propertyId,actor,actor.id,{action:"SAVE",supplyUuid:item.uuid,minimum,ideal,expectedRevision:revision});
describe("canonical property inventory actions",()=>{
  it("reads an absent standard without requiring edit or initializing from any user's cache",async()=>{
    expect(barInventoryAuthority(view,propertyId)).toEqual({read:true,edit:false,publish:false});
    expect((await readBarInventoryStandard(propertyId)).state).toEqual(emptyBarInventoryStandardState);expect(mocks.save).not.toHaveBeenCalled();
  });
  it("A saves 4/12, B reads and edits 5/14, A reloads, publisher publishes that exact saved draft",async()=>{
    expect((await save(editorA,0)).status).toBe(200);
    const b=await readBarInventoryStandard(propertyId);expect(b.state.draft?.thresholds[0]).toMatchObject({minimum:4,ideal:12});
    expect((await save(editorB,b.revision,5,14)).status).toBe(200);
    const a=await readBarInventoryStandard(propertyId);expect(a.state.draft?.thresholds[0]).toMatchObject({minimum:5,ideal:14});
    const published=await changeBarInventoryStandard(propertyId,publisher,"Publisher",{action:"PUBLISH",expectedRevision:a.revision,state:{draft:{thresholds:[]}}} as never);
    expect(published.status).toBe(200);const reloaded=await readBarInventoryStandard(propertyId);
    expect(reloaded.state.published?.thresholds).toEqual(a.state.draft?.thresholds);expect(reloaded.state.published?.publishedBy).toBe("Publisher");expect(reloaded.state.draft).toBeNull();expect(documents.size).toBe(1);
    expect([...documents.keys()]).toEqual([barInventoryScope(propertyId)]);
  });
  it("never filters by creator or actor; updatedBy is audit metadata only",async()=>{
    await save(editorA,0);await save(editorB,1,5,14);expect((await readBarInventoryStandard(propertyId)).updatedBy).toBe("B");
    expect(mocks.get.mock.calls.every(([scope])=>typeof scope==="string"&&!scope.includes("A")&&!scope.includes("B"))).toBe(true);
  });
  it.each(["BEGIN","SAVE","CLEAR","DISCARD","PUBLISH"])("view-only user cannot %s",async action=>{
    expect((await changeBarInventoryStandard(propertyId,view,"view",{action,expectedRevision:0})).status).toBe(403);expect(mocks.save).not.toHaveBeenCalled();
  });
  it("edit authority does not imply publish, and publish authority does not imply edit",async()=>{
    await save(edit,0);expect((await changeBarInventoryStandard(propertyId,edit,"edit",{action:"PUBLISH",expectedRevision:1})).status).toBe(403);
    expect((await save(publisher,1)).status).toBe(403);expect((await changeBarInventoryStandard(propertyId,publisher,"publisher",{action:"PUBLISH",expectedRevision:1})).status).toBe(200);
  });
  it("denies users without read access and editors without this property's access",async()=>{
    for(const unauthorized of [profile("none",[]),profile("other","ALL",["Tonalli"])])expect((await save(unauthorized,0)).status).toBe(403);expect(mocks.get).not.toHaveBeenCalled();
  });
  it("isolates property rows and does not reuse Apapacho's source for Tonalli or Kuxan",async()=>{
    await save(editorA,0);for(const other of ["Tonalli","Kuxan"]){expect((await readBarInventoryStandard(other)).state.draft).toBeNull();expect((await changeBarInventoryStandard(other,profile("other","ALL",[other]),"other",{action:"SAVE",expectedRevision:0,supplyUuid:item.uuid,minimum:4,ideal:12})).status).toBe(400);}expect(documents.size).toBe(1);
  });
  it("rejects stale saves and publication without losing the other user's draft",async()=>{
    await save(editorA,0);await save(editorB,1,5,14);expect((await save(editorA,1,9,99)).status).toBe(409);
    expect((await changeBarInventoryStandard(propertyId,publisher,"publisher",{action:"PUBLISH",expectedRevision:1})).status).toBe(409);expect((await readBarInventoryStandard(propertyId)).state.draft?.thresholds[0].ideal).toBe(14);
  });
  it("concurrent first saves use one unique scope and one compare-and-swap winner",async()=>{
    const results=await Promise.all([save(editorA,0),save(editorB,0,5,14)]);expect(results.map(r=>r.status).sort()).toEqual([200,409]);expect(documents.size).toBe(1);expect((await readBarInventoryStandard(propertyId)).revision).toBe(1);
  });
  it("refuses empty publication and invalid values; failed writes are never called successful",async()=>{
    expect((await changeBarInventoryStandard(propertyId,publisher,"publisher",{action:"PUBLISH",expectedRevision:0})).status).toBe(400);
    expect((await save(edit,0,15,12)).status).toBe(400);expect(mocks.save).not.toHaveBeenCalled();
    mocks.save.mockResolvedValueOnce({ok:false});expect((await save(edit,0)).status).toBe(409);
  });
  it("uses canonical catalog metadata and rejects fabricated supplies",async()=>{
    await save(edit,0);expect((await readBarInventoryStandard(propertyId)).state.draft?.thresholds[0].name).toBe(item.name);
    expect((await changeBarInventoryStandard(propertyId,edit,"edit",{action:"SAVE",expectedRevision:1,supplyUuid:"fake",minimum:4,ideal:12})).status).toBe(400);
  });
  it("does not silently hide or merge the legacy standard before the data migration",async()=>{
    documents.set("bar-inventory-standard",{scope:"bar-inventory-standard",revision:7,state:emptyBarInventoryStandardState,updatedAt:"old",updatedBy:"creator"});
    await expect(readBarInventoryStandard(propertyId)).rejects.toThrow("migration");expect((await readBarInventoryStandard("Tonalli")).state).toEqual(emptyBarInventoryStandardState);expect(mocks.save).not.toHaveBeenCalled();
  });
});
