import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),posts:[] as any[],events:[] as any[],actor:'synthetic-bar',lost:false,unavailable:false}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:f.actor}})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>({permissions:['BAR_STOCK_VIEW','BAR_STOCK_COUNT'],properties:['8335835769864192']})}));
vi.mock('@/server/human-attribution-context',()=>({withHumanAttribution:(fn:unknown)=>fn,currentHumanAttribution:async()=>({actorUserId:f.actor,actorName:'Synthetic Bar',actorRole:'Bar',actorUserCode:'XX'})}));
vi.mock('@/server/house-store',()=>({
 sessionUser:async()=>({id:f.actor,displayName:'Synthetic Bar'}),
 getSharedDocument:async(scope:string)=>structuredClone(f.docs.get(scope)||null),
 getSharedDocumentsRaw:async(scopes:string[])=>new Map(scopes.filter(s=>f.docs.has(s)).map(s=>[s,structuredClone(f.docs.get(s))])),
 commitBarOrderDocuments:async(_property:string,writes:any[],event:any)=>{if(writes.some(w=>(f.docs.get(w.scope)?.revision||0)!==w.expectedRevision))return{ok:false};for(const w of writes)if(!w.assertOnly)f.docs.set(w.scope,{scope:w.scope,state:structuredClone(w.state),revision:w.expectedRevision+1});f.events.push(structuredClone(event));return{ok:true}},
}));
import {BarReplenishmentPanel} from '@/components/BarReplenishmentPanel';
import {BarStandalonePurchase} from '@/components/BarPurchaseForm';
import {barOrderLines,emptyBarOrderIndex} from '@/domain/bar-replenishment';
import {GET,POST} from '@/app/api/bar/replenishment/route';
import {normalizeParrotInventory,APAPACHO_PARROT_SUPPLY_CENTER} from '@/server/parrot';
const property='8335835769864192';
let tree:ReactTestRenderer|undefined;
const input=(name:string)=>tree!.root.findByProps({'aria-label':name});
const button=(name:string)=>tree!.root.findAllByType('button').find(n=>n.children.join('')===name)!;
const output=()=>JSON.stringify(tree!.toJSON());
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-18T16:00:00Z'));f.docs.clear();f.posts=[];f.events=[];f.actor='synthetic-bar';f.lost=false;f.unavailable=false;
 const rows=['A','B'].map(id=>({uuid:`item-${id}`,name:`Synthetic ${id}`,supplierName:`Supplier ${id}`,supplierUuid:`supplier-${id}`,supplyCategory:'Beer',currentCountPresentation:4,presentationName:'bottle',presentationUnit:'UNIT',price:20,priceWithTaxes:23.2,supplyCenterUuid:APAPACHO_PARROT_SUPPLY_CENTER.uuid}));
 const snapshot=normalizeParrotInventory({asOf:new Date().toISOString(),rows,truncated:false,rateLimitRemaining:10});
 f.docs.set('parrot-inventory-apapacho',{revision:1,state:snapshot});
 f.docs.set(`bar-inventory-standard:${property}`,{revision:1,state:{published:{version:1,status:'PUBLISHED',thresholds:rows.map(r=>({supplyUuid:r.uuid,name:r.name,unitLabel:'bottle',minimum:2,ideal:8,updatedAt:snapshot.asOf}))},draft:null,history:[]}});
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{if(f.unavailable)throw Error('Synthetic connection unavailable');const request=new Request(new URL(url,'https://synthetic.invalid'),init);if(init?.method==='POST'){const response=await POST(request);f.posts.push({body:JSON.parse(String(init.body)),status:response.status});if(f.lost&&response.ok){f.lost=false;throw Error('Synthetic lost response')}return response}return GET(request)}));
});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;vi.unstubAllGlobals();vi.useRealTimers()});
async function mount(){const s=f.docs.get('parrot-inventory-apapacho').state;await act(async()=>{tree=create(<BarReplenishmentPanel items={s.items} sourceAsOf={s.asOf}/>)});}
async function supplier(id:string){await act(async()=>input('Invoice supplier').props.onChange({target:{value:`id:supplier-${id}`}}));}
async function value(name:string,v:string){await act(async()=>input(name).props.onChange({target:{value:v}}));}
it('preserves unsaved actual costs when switching suppliers and returning, without a request or claimed save',async()=>{
 await mount();await value('Synthetic A purchased quantity','2');await supplier('A');await value('Synthetic A actual unit cost','25');
 await value('Synthetic B purchased quantity','1');await supplier('B');await value('Synthetic B actual unit cost','30');await supplier('A');
 expect(input('Synthetic A purchased quantity').props.value).toBe('2');expect(input('Synthetic A actual unit cost').props.value).toBe(25);
 await supplier('B');expect(input('Synthetic B actual unit cost').props.value).toBe(30);await supplier('A');
 expect(f.posts).toHaveLength(0);expect(f.events).toHaveLength(0);
});
it('reproduces the real server rejection for mixed supplier quantities and retains all inputs without claiming a save',async()=>{
 await mount();await value('Synthetic A purchased quantity','2');await value('Synthetic B purchased quantity','1');await supplier('A');await value('Synthetic A actual unit cost','25');
 await act(async()=>{await button('Save actual purchase').props.onClick()});
 expect(f.posts).toHaveLength(1);expect(f.posts[0].status).toBe(400);expect(output()).toContain('Every invoice line requires a matching canonical supplier');
 expect(input('Synthetic A purchased quantity').props.value).toBe('2');expect(input('Synthetic B purchased quantity').props.value).toBe('1');expect(input('Synthetic A actual unit cost').props.value).toBe(25);
 expect(f.events).toHaveLength(0);expect(f.docs.has(`bar-purchases:${property}:2026-11`)).toBe(false);expect(output()).not.toContain('Saved and confirmed');
});
it('one existing supplier can save once, independently reload and reopen with one canonical purchase and audit',async()=>{
 await mount();await value('Synthetic A purchased quantity','2');await supplier('A');await value('Synthetic A actual unit cost','25');
 await act(async()=>{await button('Save actual purchase').props.onClick()});
 expect(f.posts.map(p=>p.status)).toEqual([200]);expect(output()).toContain('Saved and confirmed');expect(f.events).toHaveLength(1);
 await supplier('B');await supplier('A');await value('Synthetic A purchased quantity','1');expect(input('Synthetic A actual unit cost').props.value).toBe('');
 const saved=structuredClone(f.docs.get(`bar-purchases:${property}:2026-11`).state.purchases);expect(saved).toHaveLength(1);expect(saved[0]).toMatchObject({amount:50,supplier:{uuid:'supplier-A'},lines:[{uuid:'item-A',quantity:2,unitCost:25}]});
 await act(async()=>{await button('Reload saved list').props.onClick()});await act(async()=>tree!.unmount());tree=undefined;await mount();
 expect(output()).toContain('Supplier A');expect(f.docs.get(`bar-purchases:${property}:2026-11`).state.purchases).toEqual(saved);expect(f.posts).toHaveLength(1);
});

function outstanding(){
 const snapshot=f.docs.get('parrot-inventory-apapacho').state,thresholds=f.docs.get(`bar-inventory-standard:${property}`).state.published.thresholds;
 const lines=barOrderLines(snapshot.items,thresholds,'LIVE',emptyBarOrderIndex());
 f.docs.set(`bar-order:${property}:2026-11-17`,{revision:4,state:{id:'2026-11-17',deliveryDate:'2026-11-17',status:'ORDERED',sourceAsOf:snapshot.asOf,sourceFreshness:'LIVE',standardRevision:1,createdAt:'2026-11-16T18:00:00Z',lines,sales:{startDate:'2026-11-16',endDate:'2026-11-16',units:null,confirmedDays:0,requiredDays:1,warning:'Synthetic coverage'},history:[{operationId:'synthetic-original-order',intent:'synthetic',type:'ORDER',at:'2026-11-16T18:00:00Z',actor:{actorUserId:'synthetic-owner',actorName:'Synthetic owner'}}]}});
 f.docs.set(`bar-order-index:${property}`,{revision:7,state:{schemaVersion:1,open:[{id:'2026-11-17',deliveryDate:'2026-11-17',lines:lines.map(l=>({uuid:l.uuid,unit:l.purchaseUnit,quantity:l.purchaseQuantity,received:0}))}],receipts:[]}});
}
async function selectOrder(){await act(async()=>{await button('2026-11-17').props.onClick()})}
it('shows the actual outstanding-order rejection inside the purchase form, preserves inputs and commits nothing',async()=>{
 outstanding();await mount();await selectOrder();await value('Synthetic A purchased quantity','1');await supplier('A');await value('Synthetic A actual unit cost','25');
 const before=structuredClone([...f.docs]);await act(async()=>{await button('Save actual purchase').props.onClick()});
 expect(f.posts.map(p=>p.status)).toEqual([409]);expect([...f.docs]).toEqual(before);expect(f.events).toHaveLength(0);
 const form=tree!.root.findByType(BarStandalonePurchase),feedback=form.findByProps({'aria-label':'Purchase save feedback'});
 expect(feedback.findByProps({role:'alert'}).children.join('')).toContain('outstanding order');expect(form.findByProps({'aria-label':'Synthetic A purchased quantity'}).props.value).toBe('1');
 expect(input('Synthetic A actual unit cost').props.value).toBe(25);expect(output()).not.toContain('Saved and confirmed');
});
it('records a delivery against the selected November 17 order, then reopens it from the next-week default for a second authorized reader',async()=>{
 outstanding();await mount();expect(input('Tuesday delivery').props.value).toBe('2026-11-24');await selectOrder();await value('Synthetic A received now','2');
 const inventory=structuredClone(f.docs.get('parrot-inventory-apapacho'));await act(async()=>{await button('Save actual delivery').props.onClick()});
 expect(f.posts.map(p=>p.status)).toEqual([200]);expect(f.docs.get(`bar-order-index:${property}`).state.open[0].lines.find((l:any)=>l.uuid==='item-A').received).toBe(2);
 expect(f.docs.get('parrot-inventory-apapacho')).toEqual(inventory);expect(f.events).toHaveLength(1);expect(f.events[0].eventType).toBe('BAR_ORDER_RECEIVE');expect(f.events[0].payload.actorUserId).toBe('synthetic-bar');
 expect(output()).toContain('Saved and confirmed');expect(input('Synthetic A received now').props.value).toBe('');
 await act(async()=>{await button('Reload saved list').props.onClick()});expect(output()).toContain('2');await act(async()=>tree!.unmount());tree=undefined;f.actor='synthetic-second';await mount();await selectOrder();
 expect(output()).toContain('PART RECEIVED');expect(f.posts).toHaveLength(1);expect(f.docs.get(`bar-order:${property}:2026-11-17`).state.history.at(-1).quantities).toEqual({'item-A':2});
});
it('independently confirms a lost delivery response and replays only the original intent without duplicating receipt or audit',async()=>{
 outstanding();await mount();await selectOrder();await value('Synthetic A received now','2');f.lost=true;await act(async()=>{await button('Save actual delivery').props.onClick()});
 expect(output()).toContain('independently confirmed');expect(input('Synthetic A received now').props.value).toBe('');expect(f.events).toHaveLength(1);
 const original=f.posts[0].body,replay=await POST(new Request(`https://synthetic.invalid/api/bar/replenishment?propertyId=${property}`,{method:'POST',body:JSON.stringify(original)}));expect(replay.status).toBe(200);expect(f.events).toHaveLength(1);expect(f.docs.get(`bar-order-index:${property}`).state.open[0].lines[0].received).toBe(2);
});
it('retains a failed purchase intent and visible feedback beside Save, then retry confirms once',async()=>{
 await mount();await value('Synthetic A purchased quantity','1');await supplier('A');await value('Synthetic A actual unit cost','25');f.unavailable=true;await act(async()=>{await button('Save actual purchase').props.onClick()});
 const form=tree!.root.findByType(BarStandalonePurchase);expect(form.findByProps({'aria-label':'Purchase save feedback'}).findByProps({role:'alert'}).children.join('')).toContain('Synthetic connection unavailable');expect(input('Synthetic A purchased quantity').props.value).toBe('1');expect(input('Synthetic A actual unit cost').props.value).toBe(25);expect(f.events).toHaveLength(0);
 f.unavailable=false;await act(async()=>{await button('Retry same saved intent').props.onClick()});expect(f.posts.map(p=>p.status)).toEqual([200]);expect(f.events).toHaveLength(1);expect(form.findByProps({'aria-label':'Purchase save feedback'}).findByProps({role:'status'}).children.join('')).toContain('Saved and confirmed');
});
it('preserves a concurrent order change, rejects the stale receipt visibly and does not fabricate a save',async()=>{
 outstanding();await mount();await selectOrder();await value('Synthetic A received now','1');f.docs.get(`bar-order:${property}:2026-11-17`).revision++;
 const before=structuredClone([...f.docs]);await act(async()=>{await button('Save actual delivery').props.onClick()});expect(f.posts.map(p=>p.status)).toEqual([409]);expect([...f.docs]).toEqual(before);expect(f.events).toHaveLength(0);expect(output()).toContain('Order changed elsewhere');expect(input('Synthetic A received now').props.value).toBe('1');
});
it('recovers a lost purchase response beside its own Save control and independently rereads the same purchase after reopening',async()=>{
 await mount();await value('Synthetic A purchased quantity','1');await supplier('A');await value('Synthetic A actual unit cost','25');f.lost=true;
 await act(async()=>{await button('Save actual purchase').props.onClick()});const feedback=tree!.root.findByType(BarStandalonePurchase).findByProps({'aria-label':'Purchase save feedback'});
 expect(feedback.findByProps({role:'status'}).children.join('')).toContain('independently confirmed');expect(f.events).toHaveLength(1);const original=f.posts[0].body;
 await act(async()=>tree!.unmount());tree=undefined;f.actor='synthetic-second';await mount();expect(output()).toContain('25.00');expect(f.docs.get(`bar-purchases:${property}:2026-11`).state.purchases).toHaveLength(1);
 f.actor='synthetic-bar';const replay=await POST(new Request(`https://synthetic.invalid/api/bar/replenishment?propertyId=${property}`,{method:'POST',body:JSON.stringify(original)}));expect(replay.status).toBe(200);expect(f.events).toHaveLength(1);
});
