import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({permissions:['BAR_VIEW','BAR_STOCK_VIEW','HOUSE_OVERVIEW_VIEW'],properties:'ALL' as string|string[],manage:true,sourceState:'LIVE',financialFailure:false,confirmedAt:'2026-11-02T19:59:45Z',purchases:100,discounts:220,net:2000,posts:[] as any[],requests:[] as string[],saved:[] as any[]}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-owner'},profile:{id:'fixture',label:'Fixture',mode:'USER',permissions:f.permissions,properties:f.properties}})}));
import {BarDashboardPurchasing} from '@/components/BarDashboardPurchasing';
import {monthlyBarDiscounts} from '@/domain/bar-monthly-discounts';
let r:ReactTestRenderer|undefined;
const props={propertyId:'8335835769864192',items:[],thresholds:[],freshness:'LIVE' as const,truncated:false,asOf:'2026-11-02T19:59:45Z'};
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime('2026-11-02T20:00:00Z');vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval:()=>{throw Error('Main summary must not add a polling timer')},clearInterval:vi.fn()});vi.stubGlobal('sessionStorage',{getItem:()=>null,setItem:vi.fn(),removeItem:vi.fn()});f.permissions=['BAR_VIEW','BAR_STOCK_VIEW','HOUSE_OVERVIEW_VIEW'];f.properties='ALL';f.manage=true;f.sourceState='LIVE';f.financialFailure=false;f.confirmedAt='2026-11-02T19:59:45Z';f.purchases=100;f.discounts=220;f.net=2000;f.posts=[];f.requests=[];f.saved=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{f.requests.push(url);if(url.startsWith('/api/bar/replenishment')){if(init?.method==='POST'){const p=JSON.parse(String(init.body));f.posts.push(p);f.purchases+=p.amount;f.saved.push({...p,id:p.operationId,recordingBasis:'MANUAL_TOTAL_ONLY',actor:{actorUserId:'synthetic-owner'}})}return Response.json({propertyId:props.propertyId,purchaseMonth:'2026-11',purchaseRevision:f.saved.length,purchases:f.saved,purchaseFact:{amount:f.purchases,period:'2026-11',status:'PARTIAL',source:'HOUSE_OS_PURCHASES',reason:'Recorded ledger only'},permissions:{manage:f.manage}})}if(f.financialFailure)return Response.json({error:'Synthetic saved source unavailable'},{status:503});const series=[{date:'2026-11-01',value:f.net/2,discounts:f.discounts/2,state:'COMPLETE'},{date:'2026-11-02',value:f.net/2,discounts:f.discounts/2,state:'LIVE'}];return Response.json({bar:{confirmedAt:f.confirmedAt,periods:[{key:'MONTH',amount:f.net,state:f.sourceState,source:'Saved Parrot',coverage:{available:2,required:2,label:'2/2 dates'},series,monthlyDiscounts:monthlyBarDiscounts('2026-11-02',series,{stale:f.sourceState==='STALE'})}]}})}));
});
afterEach(async()=>{if(r)await act(async()=>r!.unmount());r=undefined;vi.useRealTimers();vi.unstubAllGlobals()});
const mount=async()=>act(async()=>{r=create(<BarDashboardPurchasing {...props}/>)});
const text=()=>JSON.stringify(r!.toJSON());
const button=(name:string)=>r!.root.findAllByType('button').find(b=>b.children.join('')===name)!;
it('shows one compact six-metric summary and existing purchase action without an inventory table or duplicate form',async()=>{await mount();for(const t of ['Alcohol purchased this month','Bar sales this month','Recorded purchases / Bar sales','Next replenishment','Total monthly discounts','Discounts / net Bar sales','11%','Above 10%'])expect(text()).toContain(t);expect(r!.root.findAllByType('table')).toHaveLength(0);expect(r!.root.findAllByProps({'aria-label':'Dynamic alcohol cost'})).toHaveLength(1);expect(r!.root.findAllByType('button').filter(b=>b.children.join('')==='Add alcohol purchase')).toHaveLength(1);expect(r!.root.findAllByType('b').filter(b=>String(b.props.className||'').includes('discountAlert'))).toHaveLength(2);expect(f.requests.filter(url=>url.includes('financial-pulse'))).toHaveLength(1);expect(f.posts).toHaveLength(0)});
it('keeps exactly ten percent normal, and never assesses zero net sales',async()=>{f.discounts=200;await mount();expect(text()).toContain('10%');expect(r!.root.findAllByType('b').filter(b=>String(b.props.className||'').includes('discountAlert'))).toHaveLength(0);await act(async()=>r!.unmount());r=undefined;f.net=0;await mount();expect(text()).toContain('No assessment');expect(text()).toContain('Unavailable')});
it('reflects one confirmed amount-only purchase through the existing form without changing sales or posting twice',async()=>{await mount();await act(async()=>button('Add alcohol purchase').props.onClick());await act(async()=>r!.root.findByProps({'aria-label':'Alcohol purchase total MXN'}).props.onChange({target:{value:'140'}}));await act(async()=>button('Save purchase').props.onClick());expect(f.posts).toHaveLength(1);expect(f.posts[0]).toMatchObject({action:'PURCHASE_TOTAL',amount:140,purchaseDate:'2026-11-02'});expect(text()).toContain('240.00');expect(text()).toContain('12%');expect(text()).toContain('11%');expect(text()).toContain('Saved and confirmed')});
it('does not request restricted financial sources and preserves a read-only purchase action boundary',async()=>{f.permissions=['BAR_VIEW','BAR_STOCK_VIEW'];f.manage=false;await mount();expect(f.requests.every(url=>url.startsWith('/api/bar/replenishment'))).toBe(true);expect(text()).toContain('RESTRICTED');expect(button('Add alcohol purchase')).toBeUndefined();expect(text()).not.toContain('2,000')});
it('does not read any summary source without existing property inventory access',async()=>{f.properties=['another-property'];await mount();expect(f.requests).toHaveLength(0);expect(text()).toContain('RESTRICTED')});
it('clears financial values immediately when the authorized context is replaced by a restricted profile',async()=>{await mount();expect(text()).toContain('2,000');f.permissions=['BAR_VIEW','BAR_STOCK_VIEW'];const before=f.requests.filter(u=>u.includes('financial-pulse')).length;await act(async()=>r!.update(<BarDashboardPurchasing {...props}/>));expect(text()).not.toContain('2,000');expect(f.requests.filter(u=>u.includes('financial-pulse'))).toHaveLength(before)});
it('reuses the existing source refresh without another timer and preserves entered purchase values',async()=>{await act(async()=>{r=create(<BarDashboardPurchasing {...props} refreshKey="1"/>)});await act(async()=>button('Add alcohol purchase').props.onClick());await act(async()=>r!.root.findByProps({'aria-label':'Alcohol purchase total MXN'}).props.onChange({target:{value:'77'}}));f.purchases=240;f.discounts=100;await act(async()=>r!.update(<BarDashboardPurchasing {...props} asOf="2026-11-02T20:00:00Z" refreshKey="2"/>));expect(text()).toContain('240.00');expect(text()).toContain('5%');expect(r!.root.findByProps({'aria-label':'Alcohol purchase total MXN'}).props.value).toBe('77');expect(f.requests.filter(u=>u.includes('financial-pulse'))).toHaveLength(2);expect(f.posts).toHaveLength(0)});
it('does not carry the previous month into the new CDMX month while awaiting its saved source',async()=>{await mount();expect(text()).toContain('2,000');vi.setSystemTime('2026-12-01T06:01:00Z');await act(async()=>r!.update(<BarDashboardPurchasing {...props} asOf="2026-12-01T06:01:00Z"/>));expect(text()).not.toContain('2,000');expect(text()).not.toContain('11%');expect(text()).toContain('2026-12');expect(text()).toContain('No assessment');expect(f.posts).toHaveLength(0)});

it('trusts the normal API LIVE classification without inventing a client five-minute expiry',async()=>{vi.setSystemTime('2026-11-02T20:10:00Z');await mount();expect(text()).toContain('11%');expect(text()).toContain('5%');expect(text()).not.toContain('LAST CONFIRMED');expect(text()).toContain('1:59 PM');});
it('preserves valid amounts and original confirmation but removes assessments after a failed read',async()=>{await mount();f.financialFailure=true;await act(async()=>r!.update(<BarDashboardPurchasing {...props} asOf="2026-11-02T20:01:00Z"/>));expect(text()).toContain('2,000');expect(text()).toContain('LAST CONFIRMED');expect(text()).toContain('No assessment');expect(text()).not.toContain('11%');expect(text()).toContain('1:59 PM');});
it('does not claim current assessment with a malformed source timestamp',async()=>{f.confirmedAt='not-a-timestamp';await mount();expect(text()).toContain('LAST CONFIRMED');expect(text()).toContain('No assessment');expect(text()).not.toContain('11%');});

it('keeps canonical API STALE explicit and suppresses both assessments without changing source time',async()=>{f.sourceState='STALE';await mount();expect(text()).toContain('LAST CONFIRMED');expect(text()).toContain('2,000');expect(text()).not.toContain('11%');expect(text()).toContain('No assessment');expect(text()).toContain('1:59 PM');});
it('rechecks saved month and purchases on the shared refresh key while the inventory timestamp is unchanged',async()=>{await act(async()=>{r=create(<BarDashboardPurchasing {...props} refreshKey="1"/>)});f.purchases=210;await act(async()=>r!.update(<BarDashboardPurchasing {...props} refreshKey="2"/>));expect(text()).toContain('210.00');expect(f.requests.filter(u=>u.includes('financial-pulse'))).toHaveLength(2);expect(f.posts).toHaveLength(0)});

it('shows the saved replacement subtotal and sales dates after rollover, independently of manual purchases',async()=>{
 const original=globalThis.fetch;
 const week={deliveryDate:'2026-11-03',startDate:'2026-10-26',endDate:'2026-11-01',unmappedProducts:['Other','Unknown'],
  savedLines:[{uuid:'a',purchaseQuantity:2,purchaseAmount:350.75},{uuid:'b',purchaseQuantity:1,purchaseAmount:35.12},{uuid:'c',purchaseQuantity:0,purchaseAmount:110}]};
 vi.stubGlobal('fetch',(url:string,init?:RequestInit)=>url.endsWith('?view=week')?Promise.resolve(Response.json(week)):original(url,init));
 await mount();
 expect(text()).toContain('385.87');
 expect(text()).toContain('Tue Nov 3');
 expect(text()).toContain('Sales Oct 26 – Nov 1');
 expect(text()).toContain('Partial');
 expect(text()).toContain('100.00');
 f.permissions=['BAR_VIEW','BAR_STOCK_VIEW'];
 await act(async()=>r!.update(<BarDashboardPurchasing {...props}/>));
 expect(text()).not.toContain('385.87');
 expect(text()).not.toContain('Oct 26');
 expect(f.posts).toHaveLength(0);
});
it('qualifies a known PAR subtotal and keeps replacement sales out of the 30% test',async()=>{
 const original=globalThis.fetch;
 const week={startDate:'2026-10-26',endDate:'2026-11-01',requiredDays:8,confirmedDays:8,closedNet:1200,
  savedLines:[{uuid:'a',purchaseQuantity:2,purchaseAmount:150}],unmappedProducts:['Unmapped lager']};
 vi.stubGlobal('fetch',(url:string,init?:RequestInit)=>url.endsWith('?view=week')?Promise.resolve(Response.json(week)):original(url,init));
 const items=['a','b'].map(uuid=>({uuid,name:'Beer '+uuid,category:'Beer',presentationName:'bottle',presentationUnit:'bottle',price:50,priceWithTaxes:50,currentCountPresentation:2,lastCountDate:'2026-11-01'}));
 const thresholds=[{supplyUuid:'a',supplyId:'a',unitLabel:'bottle',minimum:4,ideal:10,name:'Beer a',updatedAt:'2026-11-01'}];
 await act(async()=>{r=create(<BarDashboardPurchasing {...props} items={items} thresholds={thresholds}/>)});
 for(const label of ['Provisional subtotal','400.00','8 bottle','PAR not defined','30% check pending','150.00','Unmapped lager'])expect(text()).toContain(label);
 expect(text()).toContain('Subtotal only · 33.33% of weekly net sales');
 expect(text()).not.toMatch(/Within 30%|above 30%/);
 await act(async()=>r!.update(<BarDashboardPurchasing {...props} items={items} thresholds={thresholds} freshness="STALE"/>));
 expect(text()).toContain('last confirmed');
 expect(text()).not.toContain('33.33%');
 await act(async()=>r!.update(<BarDashboardPurchasing {...props} items={items} thresholds={thresholds} truncated/>));
 expect(text()).not.toContain('33.33%');
 await act(async()=>r!.update(<BarDashboardPurchasing {...props} items={items.slice(0,1)} thresholds={thresholds}/>));
 expect(text()).toContain('Review · above 30% · 33.33% of sales');
 expect(text()).not.toContain('Provisional subtotal');
 expect(f.posts).toHaveLength(0);
});
