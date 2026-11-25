import {beforeEach,it,expect,vi} from 'vitest';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),conflict:false,badReadback:false,actor:{actorUserId:'synthetic-owner',actorName:'Synthetic Owner',actorUserCode:'XX',actorRole:'Owner'} as any,snapshot:null as any}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async(scope:string)=>structuredClone(f.docs.get(scope)||null),saveSharedDocument:async(scope:string,state:any,revision:number,actor:string)=>{const old=f.docs.get(scope);if(f.conflict||old.revision!==revision)return{ok:false,current:old};const doc={scope,state:structuredClone(state),revision:revision+1,updatedBy:actor,updatedAt:'2026-11-12T18:01:00Z'};if(f.badReadback)delete doc.state.published.thresholds[0].unitConfirmation;f.docs.set(scope,doc);return{ok:true,document:doc};}}));
vi.mock('@/server/parrot',()=>({APAPACHO_PARROT_SUPPLY_CENTER:{uuid:'synthetic-apapacho-center'},getParrotInventorySnapshot:vi.fn(async()=>structuredClone(f.snapshot))}));
vi.mock('@/server/human-attribution-context',()=>({currentHumanAttribution:async()=>f.actor}));
import {changeBarInventoryStandard,readBarInventoryStandard} from '@/server/bar-inventory-standard';
import {getParrotInventorySnapshot} from '@/server/parrot';
const property='8335835769864192',scope=`bar-inventory-standard:${property}`,uuid='3ceb24b2-01a5-4970-8644-af8b21f96651';
const profile={id:'synthetic',label:'Synthetic manager',mode:'USER',properties:[property],permissions:['BAR_STOCK_VIEW','BAR_STANDARDS_EDIT']} as any;
const command={action:'CONFIRM_UNIT',expectedRevision:7,supplyUuid:uuid,unit:'BOTTLE',pricePerUnitConfirmed:false};
beforeEach(()=>{vi.stubEnv('CLOUDBEDS_PROPERTY_ID',property);vi.clearAllMocks();f.docs.clear();f.conflict=false;f.badReadback=false;f.actor={actorUserId:'synthetic-owner',actorName:'Synthetic Owner',actorUserCode:'XX',actorRole:'Owner'};f.snapshot={source:'parrot',asOf:'2026-11-12T18:00:00Z',freshness:'LIVE',supplyCenter:{uuid:'synthetic-apapacho-center'},coverage:{truncated:false},items:[{uuid,supplyId:'IN-1793224508546',name:'Synthetic spirit',presentationName:null,presentationUnit:'MILLILITER',currentCountPresentation:3.44,price:173,priceWithTaxes:173}]};f.docs.set(scope,{scope,revision:7,state:{published:{version:3,status:'PUBLISHED',createdAt:'old',updatedAt:'old',thresholdChange:{previousMinimum:1},thresholds:[{supplyUuid:uuid,supplyId:'IN-1793224508546',name:'Synthetic spirit',unitLabel:'MILLILITER',minimum:1,ideal:4,updatedAt:'original'},{supplyUuid:'other',supplyId:'other',name:'Other',unitLabel:'UNIT',minimum:5,ideal:10,updatedAt:'original'}]},draft:{version:4,status:'DRAFT',thresholds:[],createdAt:'draft',updatedAt:'draft'},history:[]}});});
it('uses existing CAS/history, saves human confirmation only, independently reads it and does not call a provider loader',async()=>{
 const source=structuredClone(f.snapshot),before=await readBarInventoryStandard(property);const result=await changeBarInventoryStandard(property,profile,'Synthetic Owner',command);expect(result.status).toBe(200);const read=await readBarInventoryStandard(property);expect(read.revision).toBe(8);expect(read.state.published?.thresholds[0]).toMatchObject({unitLabel:'MILLILITER',minimum:1,ideal:4,updatedAt:'original',unitConfirmation:{unit:'BOTTLE',actor:f.actor,pricePerUnitConfirmed:false}});expect(read.state.published?.thresholds[1]).toEqual(before.state.published!.thresholds[1]);expect(read.state.history[0]).toEqual(before.state.published);expect(read.state.draft).toEqual(before.state.draft);expect(f.snapshot).toEqual(source);expect(getParrotInventorySnapshot).toHaveBeenCalledWith();
 const retry=await changeBarInventoryStandard(property,profile,'Synthetic Owner',{...command,expectedRevision:8});expect(retry.status).toBe(200);expect(f.docs.get(scope).revision).toBe(8);
});
it('denies wrong property/read-only users, unsupported identities and the wrong confirmed unit',async()=>{
 expect((await changeBarInventoryStandard('other',profile,'Synthetic Owner',command)).status).toBe(403);expect((await changeBarInventoryStandard(property,{...profile,permissions:['BAR_STOCK_VIEW']},'Synthetic Owner',command)).status).toBe(403);expect((await changeBarInventoryStandard(property,profile,'Synthetic Owner',{...command,supplyUuid:'other'})).status).toBe(400);expect((await changeBarInventoryStandard(property,profile,'Synthetic Owner',{...command,unit:'BOX'})).status).toBe(400);expect(f.docs.get(scope).revision).toBe(7);
});
it('protects source identity drift, stale/concurrent revisions and missing attribution',async()=>{
 expect((await changeBarInventoryStandard(property,profile,'Synthetic Owner',{...command,expectedRevision:6})).status).toBe(409);f.snapshot.items[0].supplyId='other';expect((await changeBarInventoryStandard(property,profile,'Synthetic Owner',command)).status).toBe(409);f.snapshot.items[0].supplyId='IN-1793224508546';f.conflict=true;expect((await changeBarInventoryStandard(property,profile,'Synthetic Owner',command)).status).toBe(409);f.conflict=false;f.actor=undefined;expect((await changeBarInventoryStandard(property,profile,'Synthetic Owner',command)).status).toBe(503);expect(f.docs.get(scope).revision).toBe(7);
});
it('cannot report success when canonical unit readback differs',async()=>{f.badReadback=true;expect((await changeBarInventoryStandard(property,profile,'Synthetic Owner',command)).status).toBe(503);});
it('confirms only the exact Madrilena bottle through existing CAS/history without certifying its price or changing source/PAR/orders',async()=>{
 const supplyUuid='0b40af88-3bcd-4a40-8895-bd54553cf893',supplyId='IN-1793224742914';
 Object.assign(f.snapshot.items[0],{uuid:supplyUuid,supplyId,name:'Synthetic exact syrup',currentCountPresentation:27.02,currentCountRecipe:27020,recipeUnit:'MILLILITER',presentationToRecipeMultiplier:1000,price:63,priceWithTaxes:63});
 Object.assign(f.docs.get(scope).state.published.thresholds[0],{supplyUuid,supplyId,minimum:20,ideal:35});
 const orderScope=`bar-order:${property}:2026-11-24`,order={scope:orderScope,revision:11,state:{status:'ORDERED',lines:[{uuid:supplyUuid,quantity:2}],history:[{action:'ORDER'}]}};
 f.docs.set(orderScope,structuredClone(order));const source=structuredClone(f.snapshot),before=await readBarInventoryStandard(property);
 const result=await changeBarInventoryStandard(property,profile,'Synthetic Owner',{...command,supplyUuid,pricePerUnitConfirmed:false});expect(result.status).toBe(200);
 const saved=await readBarInventoryStandard(property),threshold=saved.state.published!.thresholds[0];
 expect(threshold).toMatchObject({supplyUuid,supplyId,minimum:20,ideal:35,unitLabel:'MILLILITER',updatedAt:'original',unitConfirmation:{unit:'BOTTLE',pricePerUnitConfirmed:false,rawPresentationName:null,rawPresentationUnit:'MILLILITER',actor:f.actor}});
 expect(saved.state.history[0]).toEqual(before.state.published);expect(saved.state.draft).toEqual(before.state.draft);expect(saved.state.published!.thresholds[1]).toEqual(before.state.published!.thresholds[1]);
 expect(f.snapshot).toEqual(source);expect(f.docs.get(orderScope)).toEqual(order);expect(getParrotInventorySnapshot).toHaveBeenCalledWith();
 const retry=await changeBarInventoryStandard(property,profile,'Synthetic Owner',{...command,supplyUuid,expectedRevision:8,pricePerUnitConfirmed:false});expect(retry.status).toBe(200);expect(f.docs.get(scope).revision).toBe(8);
 f.snapshot.items[0].supplyId='OTHER';expect((await changeBarInventoryStandard(property,profile,'Synthetic Owner',{...command,supplyUuid,expectedRevision:8,pricePerUnitConfirmed:false})).status).toBe(409);expect(f.docs.get(scope).revision).toBe(8);
});
it.each([
 ['013d9140-2f80-4251-a726-452b228d5597','IN-1793223891877'],
 ['1a139bef-7b91-427f-b7d7-d8c4c337ef34','IN-1793224639622'],
 ['e54ada26-04c2-47f9-93ac-014599b1a965','IN-1793224693224'],
 ['5948da28-eb23-43c1-b166-a78ac1c3b0c1','IN-1793224231206'],
])('retains the governed save/readback/audit boundary for additional exact spirit %s',async(supplyUuid,supplyId)=>{
 f.snapshot.items[0]={...f.snapshot.items[0],uuid:supplyUuid,supplyId};Object.assign(f.docs.get(scope).state.published.thresholds[0],{supplyUuid,supplyId});const before=await readBarInventoryStandard(property),source=structuredClone(f.snapshot);
 const result=await changeBarInventoryStandard(property,profile,'Synthetic Owner',{...command,supplyUuid,pricePerUnitConfirmed:true});expect(result.status).toBe(200);const read=await readBarInventoryStandard(property);
 expect(read.state.published?.thresholds[0]).toMatchObject({supplyUuid,supplyId,minimum:1,ideal:4,unitLabel:'MILLILITER',unitConfirmation:{unit:'BOTTLE',pricePerUnitConfirmed:true,actor:f.actor}});expect(read.state.history[0]).toEqual(before.state.published);expect(read.state.draft).toEqual(before.state.draft);expect(f.snapshot).toEqual(source);expect(getParrotInventorySnapshot).toHaveBeenCalledWith();
 expect((await changeBarInventoryStandard(property,profile,'Synthetic Owner',{...command,supplyUuid,expectedRevision:8,pricePerUnitConfirmed:true})).status).toBe(200);expect(f.docs.get(scope).revision).toBe(8);
});

it('preserves authorized staff unit/cost confirmation without allowing threshold changes through that action',async()=>{
 f.actor={...f.actor,actorRole:'Bar'};const before=await readBarInventoryStandard(property);
 const result=await changeBarInventoryStandard(property,profile,'Synthetic Bar',{...command,pricePerUnitConfirmed:true,minimum:999,ideal:999} as any,{role:'Bar',active:true} as any);expect(result.status).toBe(200);
 const after=await readBarInventoryStandard(property);expect(after.state.published?.thresholds[0]).toMatchObject({minimum:1,ideal:4,unitConfirmation:{pricePerUnitConfirmed:true,actor:f.actor}});expect(after.state.history[0]).toEqual(before.state.published);expect(after.state.draft).toEqual(before.state.draft);expect(after.state.published?.thresholds[1]).toEqual(before.state.published?.thresholds[1]);
});
