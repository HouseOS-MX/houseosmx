import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),posts:[] as any[],events:[] as any[]}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-bar'}})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>({permissions:['BAR_STOCK_VIEW','BAR_STOCK_COUNT'],properties:['8335835769864192']})}));
vi.mock('@/server/human-attribution-context',()=>({withHumanAttribution:(fn:unknown)=>fn,currentHumanAttribution:async()=>({actorUserId:'synthetic-bar',actorName:'Synthetic Bar',actorRole:'Bar',actorUserCode:'XX'})}));
vi.mock('@/server/house-store',()=>({
 sessionUser:async()=>({id:'synthetic-bar',displayName:'Synthetic Bar'}),
 getSharedDocument:async(scope:string)=>structuredClone(f.docs.get(scope)||null),
 getSharedDocumentsRaw:async(scopes:string[])=>new Map(scopes.filter(s=>f.docs.has(s)).map(s=>[s,structuredClone(f.docs.get(s))])),
 commitBarOrderDocuments:async(_property:string,writes:any[],event:any)=>{if(writes.some(w=>(f.docs.get(w.scope)?.revision||0)!==w.expectedRevision))return{ok:false};for(const w of writes)if(!w.assertOnly)f.docs.set(w.scope,{scope:w.scope,state:structuredClone(w.state),revision:w.expectedRevision+1});f.events.push(structuredClone(event));return{ok:true}},
}));
import {BarReplenishmentPanel} from '@/components/BarReplenishmentPanel';
import {GET,POST} from '@/app/api/bar/replenishment/route';
import {normalizeParrotInventory,APAPACHO_PARROT_SUPPLY_CENTER} from '@/server/parrot';
const property='8335835769864192';
let tree:ReactTestRenderer|undefined;
const input=(name:string)=>tree!.root.findByProps({'aria-label':name});
const button=(name:string)=>tree!.root.findAllByType('button').find(n=>n.children.join('')===name)!;
const output=()=>JSON.stringify(tree!.toJSON());
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-18T16:00:00Z'));f.docs.clear();f.posts=[];f.events=[];
 const rows=['A','B'].map(id=>({uuid:`item-${id}`,name:`Synthetic ${id}`,supplierName:`Supplier ${id}`,supplierUuid:`supplier-${id}`,supplyCategory:'Beer',currentCountPresentation:4,presentationName:'bottle',presentationUnit:'UNIT',price:20,priceWithTaxes:23.2,supplyCenterUuid:APAPACHO_PARROT_SUPPLY_CENTER.uuid}));
 const snapshot=normalizeParrotInventory({asOf:new Date().toISOString(),rows,truncated:false,rateLimitRemaining:10});
 f.docs.set('parrot-inventory-apapacho',{revision:1,state:snapshot});
 f.docs.set(`bar-inventory-standard:${property}`,{revision:1,state:{published:{version:1,status:'PUBLISHED',thresholds:rows.map(r=>({supplyUuid:r.uuid,name:r.name,unitLabel:'bottle',minimum:2,ideal:8,updatedAt:snapshot.asOf}))},draft:null,history:[]}});
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{const request=new Request(new URL(url,'https://synthetic.invalid'),init);if(init?.method==='POST'){const response=await POST(request);f.posts.push({body:JSON.parse(String(init.body)),status:response.status});return response}return GET(request)}));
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
