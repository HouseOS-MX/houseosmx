import {beforeAll,beforeEach,afterAll,it,expect,vi} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
const f=vi.hoisted(()=>({db:null as PGlite|null}));
vi.mock('@/server/house-store',()=>({
 getSharedDocument:async(scope:string)=>{const r=(await f.db!.query<any>('select * from houseos_shared_documents where scope=$1',[scope])).rows[0];return r?{scope:r.scope,revision:Number(r.revision),state:r.state_json,updatedAt:r.updated_at,updatedBy:r.updated_by}:null;},
 getSharedDocumentsRaw:async()=>new Map(),
 commitBarOrderDocuments:async(_property:string,writes:unknown[],event:unknown)=>(await f.db!.query<any>('select houseos_commit_shared_documents($1::jsonb,$2::jsonb,$3) result',[JSON.stringify(writes),JSON.stringify([event]),'Synthetic Bar'])).rows[0].result,
 commitScheduledBarDraft:async(_property:string,writes:unknown[],event:any)=>(await f.db!.query<any>('select houseos_commit_shared_documents($1::jsonb,$2::jsonb,$3) result',[JSON.stringify(writes),JSON.stringify([event]),event.actor])).rows[0].result,
 saveSharedDocument:vi.fn(),
}));
vi.mock('@/server/bar-saved-sales',()=>({savedMondaySales:async()=>({startDate:'2026-11-09',endDate:'2026-11-12',confirmedDays:4,requiredDays:4,units:40,asOf:'2026-11-12T18:00:00Z',products:[{name:'Synthetic beer',category:'Beer',quantity:40}],warning:'No recipe/supply identity retained.'})}));
import {barOrderAuditId,changeBarReplenishment,recordBarPurchaseTotal,readBarReplenishment} from '@/server/bar-replenishment';
import {normalizeParrotInventory,APAPACHO_PARROT_SUPPLY_CENTER} from '@/server/parrot';
import {supplierGroups,supplierOrderExport} from '@/domain/bar-purchases';
import {barUnitConfirmationTargets} from '@/domain/bar-count-units';
import {prepareAutomaticBarDraft} from '@/server/bar-automatic-draft';
import {withLiveSourceRefresh} from '@/server/live-source-policy';
import {createHash} from 'node:crypto';
const property='8335835769864192',profile={id:'synthetic-bar',label:'Bar',mode:'USER' as const,permissions:['BAR_STOCK_VIEW','BAR_STOCK_COUNT'] as any,properties:[property]},actor={actorUserId:'synthetic-bar-user',actorName:'Synthetic Bar',actorRole:'Bar',actorUserCode:'XX'};
const date='2026-11-17',index=`bar-order-index:${property}`,order=`bar-order:${property}:${date}`,ledger=`bar-purchases:${property}:2026-11`;
const save=async(scope:string,state:unknown)=>f.db!.query('insert into houseos_shared_documents values($1,1,$2::jsonb,now(),$3)',[scope,JSON.stringify(state),'Synthetic fixture']);
const change=(action:string,expectedRevision:number,extra:any={})=>changeBarReplenishment(property,profile,actor,{action,expectedRevision,deliveryDate:date,operationId:`synthetic-${action}-0001`,...extra});
const invoice={purchaseDate:'2026-11-12',supplierUuid:'supplier-a',reference:'SYNTHETIC-INVOICE-1',costs:{'supply-a':25}};
beforeAll(async()=>{f.db=new PGlite();await f.db.exec(`create table houseos_shared_documents(scope text primary key,revision bigint not null,state_json jsonb not null,updated_at timestamptz not null,updated_by text not null);create table houseos_operational_events(id uuid primary key,occurred_at timestamptz,property_id text,event_type text,source text,source_ref text,entity_type text,entity_id text,requirement_id uuid,person_id text,actor text,correlation_id text,payload_json jsonb);`);await f.db.exec(readFileSync('tests/fixtures/house-transport/baseline-commit.sql','utf8'));},30000);
beforeEach(async()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-12T18:00:00Z'));await f.db!.exec('truncate houseos_shared_documents,houseos_operational_events');await save('parrot-inventory-apapacho',normalizeParrotInventory({asOf:new Date().toISOString(),rows:[{uuid:'supply-a',name:'Synthetic beer',supplyId:'synthetic-sku',supplyCategory:'Beer',currentCountPresentation:4,presentationName:'bottle',presentationUnit:'UNIT',supplierUuid:'supplier-a',supplierName:'Synthetic supplier',price:20,supplyCenterUuid:APAPACHO_PARROT_SUPPLY_CENTER.uuid}],truncated:false,rateLimitRemaining:null}));await save(`bar-inventory-standard:${property}`,{published:{version:1,status:'PUBLISHED',thresholds:[{supplyUuid:'supply-a',supplyId:'synthetic-sku',name:'Synthetic beer',unitLabel:'bottle',minimum:5,ideal:10,updatedAt:new Date().toISOString()}]},draft:null,history:[]});});
afterAll(async()=>{vi.useRealTimers();await f.db?.close();});
it('commits the automatic one-order/three-assertion SYSTEM shape through the actual retained RPC, including absent index, conflict and audit rollback',async()=>{
 const runtime=JSON.parse(readFileSync('tests/fixtures/event-execution-runtime.json','utf8'));
 const definition=runtime.functions.find((p:any)=>p.name==='houseos_commit_shared_documents').definition;
 expect(createHash('sha256').update(definition).digest('hex')).toBe('013e5f46482e63e635f0d8ce7ccb0fc10c1b4397c3d5d1670835bdac770c8579');
 await f.db!.exec(definition);vi.setSystemTime(new Date('2026-11-23T13:00:00Z'));
 await f.db!.query("update houseos_shared_documents set state_json=jsonb_set(state_json,'{asOf}',$1::jsonb) where scope='parrot-inventory-apapacho'",[JSON.stringify('2026-11-23T12:59:59Z')]);
 const before=(await f.db!.query('select * from houseos_shared_documents order by scope')).rows,target=`bar-order:${property}:2026-11-24`;
 expect(await withLiveSourceRefresh(property,'PARROT',()=>prepareAutomaticBarDraft())).toMatchObject({status:'PREPARED'});
 const saved=await f.db!.query<any>('select * from houseos_shared_documents where scope=$1',[target]);expect(Number(saved.rows[0].revision)).toBe(1);expect(saved.rows[0].state_json.status).toBe('DRAFT');expect(saved.rows[0].state_json.history[0].actor).toEqual({kind:'SYSTEM',actorName:'SYSTEM · Bar weekly draft'});
 expect((await f.db!.query('select * from houseos_shared_documents where scope<>$1 order by scope',[target])).rows).toEqual(before);expect((await f.db!.query('select * from houseos_shared_documents where scope=$1',[index])).rows).toEqual([]);
 const events=await f.db!.query<any>('select * from houseos_operational_events');expect(events.rows).toHaveLength(1);expect(events.rows[0].actor).toBe('SYSTEM · Bar weekly draft');expect(events.rows[0].payload_json.actorUserId).toBeUndefined();
 expect(await withLiveSourceRefresh(property,'PARROT',()=>prepareAutomaticBarDraft())).toMatchObject({status:'ALREADY_PREPARED'});
 const writes=[{scope:target,expectedRevision:1,state:{changed:true}},{scope:index,expectedRevision:0,assertOnly:true},{scope:`bar-inventory-standard:${property}`,expectedRevision:1,assertOnly:true},{scope:'parrot-inventory-apapacho',expectedRevision:1,assertOnly:true}];
 const event={id:events.rows[0].id,occurredAt:new Date().toISOString(),propertyId:property,eventType:'BAR_ORDER_AUTO_GENERATE',source:'HOUSE_OS',entityType:'BAR_REPLENISHMENT',entityId:'2026-11-24',actor:'SYSTEM · Bar weekly draft',payload:{}};
 const conflicted=structuredClone(writes);conflicted[2].expectedRevision=2;
 expect((await f.db!.query<any>('select houseos_commit_shared_documents($1::jsonb,$2::jsonb,$3) result',[JSON.stringify(conflicted),JSON.stringify([event]),event.actor])).rows[0].result.ok).toBe(false);
 await expect(f.db!.query('select houseos_commit_shared_documents($1::jsonb,$2::jsonb,$3)',[JSON.stringify(writes),JSON.stringify([event]),event.actor])).rejects.toThrow(/duplicate key/);
 expect((await f.db!.query('select * from houseos_shared_documents where scope=$1',[target])).rows).toEqual(saved.rows);expect((await f.db!.query('select * from houseos_operational_events')).rows).toEqual(events.rows);
});
it('reproduces the released UUID rejection and proves the entire transaction rolls back',async()=>{
 const event={id:'bar-order-00000000-0000-4000-8000-000000000001',occurredAt:new Date().toISOString(),propertyId:property,eventType:'BAR_ORDER_GENERATE',source:'HOUSE_OS',entityType:'BAR_REPLENISHMENT',entityId:date,actor:'Synthetic Bar',payload:{}};
 await expect(f.db!.query('select houseos_commit_shared_documents($1::jsonb,$2::jsonb,$3)',[JSON.stringify([{scope:index,state:{open:[]},expectedRevision:0},{scope:order,state:{status:'DRAFT'},expectedRevision:0}]),JSON.stringify([event]),'Synthetic Bar'])).rejects.toThrow(/invalid input syntax for type uuid/);
 expect((await f.db!.query('select scope from houseos_shared_documents where scope in ($1,$2)',[index,order])).rows).toHaveLength(0);expect((await f.db!.query('select id from houseos_operational_events')).rows).toHaveLength(0);
});
it('records amount only with real transaction/audit, correct month and no invented supplier/items or stock changes',async()=>{
 const before=(await f.db!.query('select scope,state_json from houseos_shared_documents order by scope')).rows;
 const body={action:'PURCHASE_TOTAL',operationId:'manual-total-first',purchaseDate:'2026-10-31',amount:1324.50,expectedPurchaseRevision:0};
 const saved=await recordBarPurchaseTotal(property,profile,actor,body);
 expect(saved).toMatchObject({purchaseMonth:'2026-10',purchaseFact:{amount:1324.5,status:'PARTIAL'}});
 expect(saved.purchases[0]).toMatchObject({recordingBasis:'MANUAL_TOTAL_ONLY',supplierProvided:false,supplier:{uuid:null,name:null},invoiceReference:null,orderId:null,sourceAsOf:null,lines:[],amount:1324.5,actor});
 expect(await recordBarPurchaseTotal(property,profile,actor,body)).toEqual(saved);
 const current=await readBarReplenishment(property,date);expect(current.purchaseFact.amount).toBeNull();
 expect((await f.db!.query<any>('select payload_json from houseos_operational_events')).rows).toHaveLength(1);
 expect((await f.db!.query('select scope,state_json from houseos_shared_documents where scope not like \'bar-order-index:%\' and scope not like \'bar-purchases:%\' order by scope')).rows).toEqual(before);
 expect((await readBarReplenishment(property,date,'2026-10')).purchases).toEqual(saved.purchases);
});
it('does not dedupe unrelated equal amounts, but rejects stale revisions, changed intent, wrong property and denied users',async()=>{
 const body={action:'PURCHASE_TOTAL',operationId:'manual-total-0001',purchaseDate:'2026-11-12',amount:100,expectedPurchaseRevision:0};
 await recordBarPurchaseTotal(property,profile,actor,body);
 await expect(recordBarPurchaseTotal(property,profile,actor,{...body,amount:200})).rejects.toThrow('another intent');
 await expect(recordBarPurchaseTotal(property,profile,actor,{...body,operationId:'manual-total-0002'})).rejects.toThrow('changed elsewhere');
 const saved=await recordBarPurchaseTotal(property,profile,actor,{...body,operationId:'manual-total-0002',expectedPurchaseRevision:1});expect(saved.purchases).toHaveLength(2);expect(saved.purchaseFact.amount).toBe(200);
 await expect(recordBarPurchaseTotal('wrong',profile,actor,body)).rejects.toThrow('property');
 await expect(recordBarPurchaseTotal(property,{...profile,permissions:['BAR_STOCK_VIEW'] as any},actor,body)).rejects.toThrow('BAR_STOCK_COUNT');
 await expect(recordBarPurchaseTotal(property,profile,actor,{...body,purchaseDate:'2026-10-31'})).rejects.toThrow();
 expect((await readBarReplenishment(property,date,'2026-10')).purchases).toHaveLength(0);
});
it('rolls back manual ledger when audit fails; rejects malformed totals and future dates',async()=>{
 const body={action:'PURCHASE_TOTAL',operationId:'manual-total-failure',purchaseDate:'2026-11-12',amount:100,expectedPurchaseRevision:0};
 for(const amount of [0,-1,NaN,Infinity,1.001])await expect(recordBarPurchaseTotal(property,profile,actor,{...body,amount})).rejects.toThrow('positive MXN');
 await expect(recordBarPurchaseTotal(property,profile,actor,{...body,purchaseDate:'2026-11-13'})).rejects.toThrow('future');
 await f.db!.exec("create function fail_manual() returns trigger language plpgsql as $$begin if new.event_type='BAR_PURCHASE_TOTAL' then raise exception 'synthetic audit unavailable'; end if; return new; end$$;create trigger fail_manual before insert on houseos_operational_events for each row execute function fail_manual();");
 try{await expect(recordBarPurchaseTotal(property,profile,actor,body)).rejects.toThrow('synthetic audit');expect((await readBarReplenishment(property,date)).purchases).toHaveLength(0);expect((await f.db!.query('select scope from houseos_shared_documents where scope=$1',[index])).rows).toHaveLength(0);}finally{await f.db!.exec('drop trigger fail_manual on houseos_operational_events;drop function fail_manual()');}
});
it('generates through the real PostgreSQL transaction, independently reads, and retries once without a duplicate audit',async()=>{
 const result=await change('GENERATE',0);expect(result.order?.lines[0]).toMatchObject({purchaseQuantity:6,supplier:{uuid:'supplier-a',name:'Synthetic supplier'},warnings:['PHYSICAL COUNT REQUIRED']});expect(result.order?.history[0].actor.actorUserId).toBe(actor.actorUserId);
 expect(await readBarReplenishment(property,date)).toEqual(result);expect(await change('GENERATE',0)).toEqual(result);
 const events=(await f.db!.query<any>('select id from houseos_operational_events')).rows;expect(events).toEqual([{id:barOrderAuditId(property,'synthetic-GENERATE-0001')}]);
});
it('governed draft refresh adopts current bottle confirmations across supplier/export while retaining the previous snapshot and placed history',async()=>{
 const cases=[['013d9140-2f80-4251-a726-452b228d5597',2.48,4,412.65,2],['1a139bef-7b91-427f-b7d7-d8c4c337ef34',8.69,12,418.95,4],['e54ada26-04c2-47f9-93ac-014599b1a965',27.27,17,136,0],['5948da28-eb23-43c1-b166-a78ac1c3b0c1',8.34,10,177.45,2]] as const;
 const inventory=normalizeParrotInventory({asOf:new Date().toISOString(),rows:cases.map(([uuid,stock,,price])=>({uuid,supplyId:barUnitConfirmationTargets[uuid].supplyId,name:'Synthetic extra spirit '+uuid,supplyCategory:'Liquor',currentCountPresentation:stock,presentationName:null,presentationUnit:'MILLILITER',price,priceWithTaxes:price,supplierUuid:'supplier-a',supplierName:'Synthetic supplier',supplyCenterUuid:APAPACHO_PARROT_SUPPLY_CENTER.uuid})),truncated:false,rateLimitRemaining:null});
 const thresholds=cases.map(([uuid,,par])=>({supplyUuid:uuid,supplyId:barUnitConfirmationTargets[uuid].supplyId,name:'Synthetic extra spirit '+uuid,unitLabel:'MILLILITER',minimum:1,ideal:par,updatedAt:new Date().toISOString()}));
 await f.db!.query('update houseos_shared_documents set state_json=$1::jsonb where scope=$2',[JSON.stringify(inventory),'parrot-inventory-apapacho']);await f.db!.query('update houseos_shared_documents set state_json=$1::jsonb where scope=$2',[JSON.stringify({published:{version:1,status:'PUBLISHED',thresholds},draft:null,history:[]}),`bar-inventory-standard:${property}`]);
 const original=await change('GENERATE',0);expect(original.order!.lines.every(l=>l.purchaseUnit===null)).toBe(true);const snapshot=structuredClone(original.order),source=(await f.db!.query('select state_json from houseos_shared_documents where scope=$1',['parrot-inventory-apapacho'])).rows;
 const confirmed=thresholds.map(t=>({...t,unitConfirmation:{unit:'BOTTLE',confirmedAt:new Date().toISOString(),actor,rawPresentationName:null,rawPresentationUnit:'MILLILITER',pricePerUnitConfirmed:true}}));await f.db!.query('update houseos_shared_documents set revision=2,state_json=$1::jsonb where scope=$2',[JSON.stringify({published:{version:2,status:'PUBLISHED',thresholds:confirmed},draft:null,history:[]}),`bar-inventory-standard:${property}`]);
 expect((await readBarReplenishment(property,date)).order).toEqual(snapshot);const refreshed=await change('GENERATE',1,{operationId:'synthetic-refresh-units',refresh:true});
 expect(refreshed.order!.history[1].previousReview?.lines).toEqual(snapshot!.lines);expect(refreshed.order!.history[0]).toEqual(snapshot!.history[0]);for(const [uuid,,,,quantity] of cases)expect(refreshed.order!.lines.find(l=>l.uuid===uuid)?.purchaseQuantity).toBe(quantity);expect(refreshed.order!.lines.every(l=>l.purchaseUnit==='bottles'&&l.presentation?.unit==='MILLILITER')).toBe(true);
 const exported=supplierOrderExport(refreshed.order!,'id:supplier-a');expect(exported.text).toContain('\t4\tbottles\t418.95\t1675.8');expect(exported.text).not.toContain('Purchasing presentation unconfirmed');
 const placed=await change('ORDER',2,{acknowledgeEstimate:true});await expect(change('GENERATE',3,{operationId:'cannot-rewrite-placed',refresh:true})).rejects.toThrow('unplaced draft');expect((await readBarReplenishment(property,date)).order).toEqual(placed.order);expect((await f.db!.query('select state_json from houseos_shared_documents where scope=$1',['parrot-inventory-apapacho'])).rows).toEqual(source);
});
it('actual receipt, invoice and index persist atomically; estimates and draft orders never count as spend',async()=>{
 await change('GENERATE',0);expect((await readBarReplenishment(property,date)).purchaseFact.amount).toBeNull();await change('ORDER',1,{acknowledgeEstimate:true});
 const stock=(await f.db!.query<any>("select state_json from houseos_shared_documents where scope='parrot-inventory-apapacho'")).rows;
 const result=await change('RECEIVE',2,{quantities:{'supply-a':2},invoice,expectedPurchaseRevision:0});expect(result.purchaseFact).toMatchObject({amount:50,status:'PARTIAL',source:'HOUSE_OS_PURCHASES'});expect(result.purchases[0]).toMatchObject({purchaseDate:'2026-11-12',supplier:{uuid:'supplier-a'},invoiceReference:invoice.reference,amount:50,actor});expect(result.order?.status).toBe('PART_RECEIVED');
 expect((await f.db!.query<any>("select state_json from houseos_shared_documents where scope='parrot-inventory-apapacho'")).rows).toEqual(stock);expect(await change('RECEIVE',2,{quantities:{'supply-a':2},invoice,expectedPurchaseRevision:0})).toEqual(result);
 await expect(change('RECEIVE',3,{operationId:'different-invoice-intent',quantities:{'supply-a':1},invoice,expectedPurchaseRevision:1})).rejects.toThrow('already recorded');expect((await readBarReplenishment(property,date)).revision).toBe(3);
});
it('supports standalone actual purchases, stale ledger conflicts and immutable inventory assertions without creating an order',async()=>{
 const result=await change('PURCHASE',0,{invoice,expectedPurchaseRevision:0,inventoryAsOf:new Date().toISOString(),quantities:{'supply-a':3}});expect(result.order).toBeNull();expect(result.purchaseFact.amount).toBe(75);expect(result.purchases[0].orderId).toBeNull();expect((await f.db!.query('select scope from houseos_shared_documents where scope=$1',[order])).rows).toHaveLength(0);
 const historical=await readBarReplenishment(property,date,'2026-10');expect(historical.purchaseRevision).toBe(0);expect(historical.currentPurchaseState).toMatchObject({purchaseMonth:'2026-11',purchaseRevision:1,purchaseFact:{amount:75}});
 expect(await change('PURCHASE',0,{invoice,expectedPurchaseRevision:0,inventoryAsOf:'old',quantities:{'supply-a':3}})).toEqual(result);
 await expect(change('PURCHASE',0,{operationId:'synthetic-second-purchase',invoice:{...invoice,reference:'SECOND'},expectedPurchaseRevision:0,inventoryAsOf:new Date().toISOString(),quantities:{'supply-a':1}})).rejects.toThrow('changed elsewhere');
});
it('an audit insertion failure rolls back receipt, monthly actual costs and index together',async()=>{
 await change('GENERATE',0);await change('ORDER',1,{acknowledgeEstimate:true});await f.db!.exec("create function fail_bar_receipt() returns trigger language plpgsql as $$begin if new.event_type='BAR_ORDER_RECEIVE' then raise exception 'synthetic audit unavailable'; end if; return new; end$$;create trigger fail_receipt before insert on houseos_operational_events for each row execute function fail_bar_receipt();");
 const before=await readBarReplenishment(property,date);try{await expect(change('RECEIVE',2,{quantities:{'supply-a':2},invoice,expectedPurchaseRevision:0})).rejects.toThrow('synthetic audit');expect(await readBarReplenishment(property,date)).toEqual(before);expect((await f.db!.query('select scope from houseos_shared_documents where scope=$1',[ledger])).rows).toHaveLength(0);}finally{await f.db!.exec('drop trigger fail_receipt on houseos_operational_events;drop function fail_bar_receipt()');}
});
it('keeps two label-only suppliers isolated in saved exports and invoices, including duplicate references and mixed-line rejection',async()=>{
 const inventory=normalizeParrotInventory({asOf:new Date().toISOString(),rows:['A','B'].map(label=>({uuid:`label-${label}`,name:`Synthetic beer ${label}`,supplyCategory:'Beer',currentCountPresentation:4,presentationName:'bottle',presentationUnit:'UNIT',supplierName:`Saved supplier ${label}`,price:20,supplyCenterUuid:APAPACHO_PARROT_SUPPLY_CENTER.uuid})),truncated:false,rateLimitRemaining:null});
 await f.db!.query('update houseos_shared_documents set state_json=$1::jsonb where scope=$2',[JSON.stringify(inventory),'parrot-inventory-apapacho']);
 await f.db!.query('update houseos_shared_documents set state_json=$1::jsonb where scope=$2',[JSON.stringify({published:{version:1,status:'PUBLISHED',thresholds:inventory.items.map(item=>({supplyUuid:item.uuid,name:item.name,unitLabel:'bottle',minimum:5,ideal:10,updatedAt:new Date().toISOString()}))},draft:null,history:[]}),`bar-inventory-standard:${property}`]);
 const generated=await change('GENERATE',0),savedOrder=generated.order!;
 expect(supplierGroups(savedOrder.lines).map(g=>g.key)).toEqual(['label:Saved supplier A','label:Saved supplier B']);
 const exported=supplierOrderExport(savedOrder,'label:Saved supplier A');expect(exported.csv).toContain('Supplier label from saved Parrot data; ID not retained');expect(exported.csv).toContain('Synthetic beer A');expect(exported.csv).not.toContain('Synthetic beer B');
 await change('ORDER',1,{acknowledgeEstimate:true});
 const labelInvoice=(label:string)=>({purchaseDate:'2026-11-12',supplierUuid:null,supplierLabel:`Saved supplier ${label}`,reference:'SAME-REFERENCE',costs:{[`label-${label}`]:25}});
 await expect(change('RECEIVE',2,{quantities:{'label-A':1,'label-B':1},invoice:{...labelInvoice('A'),costs:{'label-A':25,'label-B':25}},expectedPurchaseRevision:0})).rejects.toThrow('matching canonical supplier');
 expect((await readBarReplenishment(property,date)).revision).toBe(2);
 const stock=(await f.db!.query<any>('select state_json from houseos_shared_documents where scope=$1',['parrot-inventory-apapacho'])).rows;
 await change('RECEIVE',2,{operationId:'label-a-receipt',quantities:{'label-A':1},invoice:labelInvoice('A'),expectedPurchaseRevision:0});
 const result=await change('RECEIVE',3,{operationId:'label-b-receipt',quantities:{'label-B':1},invoice:labelInvoice('B'),expectedPurchaseRevision:1});
 expect(result.purchases.map(p=>p.supplier)).toEqual([{uuid:null,name:'Saved supplier A'},{uuid:null,name:'Saved supplier B'}]);expect(result.purchaseFact.amount).toBe(50);
 await expect(change('RECEIVE',4,{operationId:'label-a-duplicate',quantities:{'label-A':1},invoice:labelInvoice('A'),expectedPurchaseRevision:2})).rejects.toThrow('already recorded');
 expect((await readBarReplenishment(property,date)).purchases).toEqual(result.purchases);expect((await f.db!.query<any>('select state_json from houseos_shared_documents where scope=$1',['parrot-inventory-apapacho'])).rows).toEqual(stock);
});
