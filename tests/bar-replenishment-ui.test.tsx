import {it,expect,vi,beforeEach,afterEach} from 'vitest';
import * as React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
const f=vi.hoisted(()=>({userId:'synthetic-bar',view:null as any,calls:[] as any[],fail:false,lost:false,readFailure:false,delay:null as null|(()=>void)}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:f.userId}})}));
import {startTestDraftSession} from './helpers/staff-draft-session';
import {BarReplenishmentPanel} from '@/components/BarReplenishmentPanel';
import {emptyBarOrderIndex} from '@/domain/bar-replenishment';
import {BarAlcoholDynamicCost} from '@/components/BarAlcoholDynamicCost';
import {renderToStaticMarkup} from 'react-dom/server';
let renderer:ReactTestRenderer|undefined;
const actor=()=>({actorUserId:f.userId,actorName:'Synthetic Bar',actorRole:'Bar',actorUserCode:'XX'});
const seed=()=>({propertyId:'8335835769864192',deliveryDate:'2026-11-17',revision:0,order:null,openOrders:[],alarms:[],alarmAsOf:null,permissions:{read:true,manage:true}});
// The saved view is the November 17 delivery. Open it the day before delivery.
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});
 vi.setSystemTime(new Date('2026-11-16T18:00:00Z'));
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);f.userId='synthetic-bar';f.view=seed();f.calls=[];f.fail=false;f.lost=false;f.readFailure=false;f.delay=null;
 vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>{
  f.calls.push(init?.method||'GET');
  if(!init?.method){if(f.readFailure)throw Error('Synthetic read failure');return Response.json(structuredClone(f.view));}
  const body=JSON.parse(String(init.body));if(f.fail)return Response.json({error:'Synthetic save failure'},{status:503});
  if(body.action==='RECEIVE'&&!Object.values(body.quantities||{}).some(n=>Number(n)>0)&&!body.final)return Response.json({error:'Enter the actual received quantities.'},{status:400});
  if(f.delay)await new Promise<void>(resolve=>{f.delay=resolve;});
  if(body.action==='PURCHASE'){const amount=Object.entries(body.quantities).reduce((sum,[id,n])=>sum+Number(n)*body.invoice.costs[id],0);f.view.purchaseRevision=(f.view.purchaseRevision||0)+1;f.view.purchaseMonth=body.invoice.purchaseDate.slice(0,7);f.view.purchases=[...(f.view.purchases||[]),{id:body.operationId,operationId:body.operationId,purchaseDate:body.invoice.purchaseDate,supplier:{uuid:null,name:null},amount,actor:actor(),recordedAt:'2026-11-12T18:00:00Z',lines:[],invoiceReference:body.invoice.reference}];f.view.purchaseFact={amount,period:f.view.purchaseMonth,status:'PARTIAL',source:'HOUSE_OS_PURCHASES'};if(f.lost){f.lost=false;throw Error('Synthetic lost response');}return Response.json(structuredClone(f.view));}
  f.view.revision++;if(body.action==='GENERATE')f.view.order={id:'2026-11-17',deliveryDate:'2026-11-17',status:'DRAFT',sourceAsOf:'2026-11-16T15:00:00Z',sourceFreshness:'STALE',standardRevision:1,lines:[{uuid:'synthetic-supply',name:'Synthetic beer',current:4.83,par:12,quantity:7.17,unit:'bottle',unitCost:23.2,estimatedAmount:166.34,purchaseQuantity:8,purchaseAmount:185.6,purchaseUnit:'bottle',outstanding:0,warnings:['PHYSICAL COUNT REQUIRED'],reason:null,purchaseWarning:null}],sales:{startDate:'2026-11-09',endDate:'2026-11-15',units:100,confirmedDays:7,requiredDays:7,asOf:'2026-11-16T14:00:00Z',warning:'Sales are not subtracted again.'},createdAt:'2026-11-16T15:00:00Z',history:[]};
  if(body.action==='ORDER')f.view.order.status='ORDERED';if(body.action==='RECEIVE')f.view.order.status=body.final?'SHORT_DELIVERY':'PART_RECEIVED';
  f.view.order.history.push({operationId:body.operationId,type:body.action,intent:'fixture',at:'2026-11-16T15:00:00Z',actor:actor(),quantities:body.quantities,note:body.note});
  if(f.lost){f.lost=false;throw Error('Synthetic lost response');}return Response.json(structuredClone(f.view));
 }));
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals();vi.useRealTimers();});
const text=()=>JSON.stringify(renderer!.toJSON()),button=(label:string)=>renderer!.root.findAllByType('button').find(row=>row.children.join('')===label)!;
async function mount(){await act(async()=>{renderer=create(<BarReplenishmentPanel/>);});}
it('shows a blank-delivery rejection beside the delivery action with a route to quantity fields, without recording a receipt',async()=>{
 await mount();await act(async()=>{await button('Generate order').props.onClick();});
 await act(async()=>{renderer!.root.findAllByType('input').find(row=>row.props.type==='checkbox')!.props.onChange({target:{checked:true}});});await act(async()=>{await button('Confirm already ordered').props.onClick();});
 expect(renderer!.root.findAllByProps({'aria-label':'Delivery save feedback'})).toHaveLength(0);
 const jump=renderer!.root.findByProps({href:'#delivery-quantities'});expect(jump.children.join('')).toContain('Actual received now');expect(renderer!.root.findByProps({id:'delivery-quantities'})).toBeTruthy();
 await act(async()=>{await button('Save actual delivery').props.onClick();});
 const feedback=renderer!.root.findByProps({'aria-label':'Delivery save feedback'});expect(feedback.findByProps({role:'alert'}).children.join('')).toContain('Enter the actual received quantities.');
 expect(renderer!.root.findAllByProps({'aria-label':'Order save feedback'})).toHaveLength(0);expect(f.view.order.history.filter((event:any)=>event.type==='RECEIVE')).toHaveLength(0);
 const rendered=text();expect(rendered.indexOf('Save actual delivery')).toBeLessThan(rendered.indexOf('Delivery save feedback'));
});
it('automatically aligns a stale draft with saved stock/PAR, clears prior acknowledgement and exports the visible estimate without an automatic write',async()=>{
 await mount();await act(async()=>{await button('Generate order').props.onClick();});
 f.view.index=emptyBarOrderIndex();f.view.indexRevision=1;
 const item={uuid:'synthetic-supply',name:'Synthetic beer',category:'Beer',currentCountPresentation:10,presentationName:'bottle',presentationUnit:'UNIT',price:435,priceWithTaxes:435,lastCountDate:null};
 const threshold={supplyUuid:item.uuid,supplyId:null,name:item.name,unitLabel:'bottle',minimum:20,ideal:30,updatedAt:'2026-11-16'};
 const props={liveDraft:true,sourceAsOf:new Date().toISOString(),sourceFreshness:'LIVE' as const,standardRevision:134,items:[item],thresholds:[threshold]};
 await act(async()=>{renderer!.update(<BarReplenishmentPanel {...props}/>);});
 expect(text()).toContain('Current Parrot stock to full PAR gap');expect(text()).toContain('8,700.00');
 await act(async()=>{await button('Show copyable order').props.onClick();});
 expect(renderer!.root.findByProps({'aria-label':'Supplier order text'}).props.value).toContain('\t20\tbottle\t435\t8700');
 await act(async()=>{renderer!.root.findAllByType('input').find(row=>row.props.type==='checkbox')!.props.onChange({target:{checked:true}});});
 await act(async()=>{renderer!.update(<BarReplenishmentPanel {...props} standardRevision={135} thresholds={[{...threshold,ideal:35}]}/>);});
 expect(text()).toContain('10,875.00');expect(renderer!.root.findAllByType('input').find(row=>row.props.type==='checkbox')!.props.checked).toBe(false);
 expect(renderer!.root.findAllByProps({'aria-label':'Supplier order text'})).toHaveLength(0);
 expect(f.calls.filter(x=>x==='POST')).toHaveLength(1);
 await act(async()=>renderer!.unmount());renderer=undefined;f.userId='second-authorized';
 await act(async()=>{renderer=create(<BarReplenishmentPanel {...props} standardRevision={135} thresholds={[{...threshold,ideal:35}]}/>);});
 expect(text()).toContain('10,875.00');expect(f.calls.filter(x=>x==='POST')).toHaveLength(1);
});
it('blocks draft export and confirmation when the shared current source is unavailable; placed quantities remain accessible',async()=>{
 await mount();await act(async()=>{await button('Generate order').props.onClick();});
 await act(async()=>{renderer!.update(<BarReplenishmentPanel liveDraft/>);});
 expect(text()).toContain('Current draft estimate unavailable');expect(button('Download Excel').props.disabled).toBe(true);expect(button('Confirm already ordered').props.disabled).toBe(true);
 f.view.order.status='ORDERED';await act(async()=>{await button('Reload saved list').props.onClick();});
 expect(text()).toContain('Original placed-order snapshot');expect(text()).toContain('185.60');expect(button('Download Excel').props.disabled).toBe(false);
});
it('one initial bounded read, visible canonical save feedback, refresh and reopened saved list',async()=>{
 await mount();expect(f.calls).toEqual(['GET']);await act(async()=>{await button('Generate order').props.onClick();});expect(text()).toContain('Saved and confirmed in House OS.');expect(text()).toContain('LAST CONFIRMED estimate');expect(text()).toContain('Synthetic beer');expect(text()).toContain('185.60');expect(text()).toContain('PHYSICAL COUNT REQUIRED');
 await act(async()=>{await button('Reload saved list').props.onClick();});expect(text()).toContain('Synthetic beer');await act(async()=>renderer!.unmount());renderer=undefined;await mount();expect(text()).toContain('Synthetic beer');expect(f.calls.filter(x=>x==='POST')).toHaveLength(1);
});
it('lost save response is independently confirmed and does not resubmit or duplicate',async()=>{await mount();f.lost=true;await act(async()=>{await button('Generate order').props.onClick();});expect(text()).toContain('independently confirmed');expect(f.calls.filter(x=>x==='POST')).toHaveLength(1);expect(text()).not.toContain('Retry same saved intent');});
it('a committed partial receipt with a lost POST response clears confirmed inputs and cannot replay its quantities',async()=>{
 await mount();await act(async()=>{await button('Generate order').props.onClick();});await act(async()=>{renderer!.root.findAllByType('input').find(row=>row.props.type==='checkbox')!.props.onChange({target:{checked:true}});});await act(async()=>{await button('Confirm already ordered').props.onClick();});
 await act(async()=>{renderer!.root.findByProps({'aria-label':'Synthetic beer received now'}).props.onChange({target:{value:'3'}});renderer!.root.findByProps({'aria-label':'Delivery note'}).props.onChange({target:{value:'Synthetic real partial receipt'}});});f.lost=true;
 await act(async()=>{await button('Save actual delivery').props.onClick();});expect(text()).toContain('independently confirmed');expect(text()).toContain('PART RECEIVED');expect(renderer!.root.findByProps({'aria-label':'Synthetic beer received now'}).props.value).toBe('');expect(renderer!.root.findByProps({'aria-label':'Delivery note'}).props.value).toBe('');expect(renderer!.root.findAllByType('input').find(row=>row.props.type==='checkbox')!.props.checked).toBe(false);expect(text()).not.toContain('Retry same saved intent');
 await act(async()=>{await button('Save actual delivery').props.onClick();});const receipts=f.view.order.history.filter((event:any)=>event.type==='RECEIVE');expect(receipts).toHaveLength(1);expect(receipts[0].quantities).toEqual({'synthetic-supply':3});expect(text()).toContain('Enter the actual received quantities.');
});
it('ambiguous failure retains the same retry intent and receipt input',async()=>{
 await mount();await act(async()=>{await button('Generate order').props.onClick();});await act(async()=>{renderer!.root.findAllByType('input').find(row=>row.props.type==='checkbox')!.props.onChange({target:{checked:true}});});await act(async()=>{await button('Confirm already ordered').props.onClick();});
 await act(async()=>{renderer!.root.findByProps({'aria-label':'Synthetic beer received now'}).props.onChange({target:{value:'3'}});renderer!.root.findByProps({'aria-label':'Delivery note'}).props.onChange({target:{value:'Synthetic delivery note'}});});f.fail=true;
 await act(async()=>{await button('Save actual delivery').props.onClick();});expect(renderer!.root.findByProps({'aria-label':'Synthetic beer received now'}).props.value).toBe('3');expect(text()).toContain('Synthetic delivery note');expect(text()).toContain('Retry same saved intent');expect(text()).not.toContain('Saved and confirmed');f.fail=false;
 expect(renderer!.root.findByProps({'aria-label':'Delivery save feedback'}).findAllByType('button').map(b=>b.children.join(''))).toContain('Retry same saved intent');
 await act(async()=>{await button('Retry same saved intent').props.onClick();});expect(text()).toContain('PART RECEIVED');expect(text()).toContain('Saved and confirmed');
 expect(renderer!.root.findByProps({'aria-label':'Delivery save feedback'}).findByProps({role:'status'}).children.join('')).toContain('Saved and confirmed');
});
it('read-only user sees saved truth without mutation controls',async()=>{f.view.permissions.manage=false;await mount();expect(text()).toContain('Read-only stock access');expect(button('Generate order')).toBeUndefined();expect(f.calls.every(call=>call==='GET')).toBe(true);});
it('another authorized account sees saved state; denied account cannot retain another user data',async()=>{
 await mount();await act(async()=>{await button('Generate order').props.onClick();});f.userId='second-authorized';await act(async()=>renderer!.update(<BarReplenishmentPanel/>));expect(text()).toContain('Synthetic beer');f.userId='denied';f.readFailure=true;await act(async()=>renderer!.update(<BarReplenishmentPanel/>));expect(text()).not.toContain('Synthetic beer');expect(text()).toContain('Synthetic read failure');
});
it('stale purchasing fields remain populated with a truthful original timestamp and qualified total',()=>{
 const item={uuid:'s',name:'Synthetic bottle',category:'Beer',currentCountPresentation:4,presentationName:'bottle',presentationUnit:'UNIT',price:20,priceWithTaxes:23.2,lastCountDate:null},threshold={supplyUuid:'s',supplyId:null,name:item.name,unitLabel:'bottle',minimum:2,ideal:10,updatedAt:'2026-11-01'};
 const html=renderToStaticMarkup(<BarAlcoholDynamicCost items={[item]} thresholds={[threshold]} freshness="STALE" truncated={false} asOf="2026-11-10T18:00:00Z"/>);expect(html).toContain('LAST CONFIRMED purchasing estimate');expect(html).toContain('6 presentations');expect(html).toContain('$139.20');expect(html).toContain('PHYSICAL COUNT REQUIRED');expect(html).toContain('Nov 10');
});
it('standalone actual-purchase input survives an unconfirmed save and clears after canonical lost-response recovery',async()=>{
 const item={uuid:'synthetic-purchase',name:'Synthetic purchase bottle',category:'Beer',currentCountPresentation:4,presentationName:'bottle',presentationUnit:'UNIT',price:10,priceWithTaxes:11.6,lastCountDate:null};
 await act(async()=>{renderer=create(<BarReplenishmentPanel items={[item]} sourceAsOf="2026-11-12T18:00:00Z"/>);});
 const input=(name:string)=>renderer!.root.findByProps({'aria-label':name});
 await act(async()=>{input('Synthetic purchase bottle purchased quantity').props.onChange({target:{value:'2'}});});
 await act(async()=>{input('Synthetic purchase bottle actual unit cost').props.onChange({target:{value:'25'}});});
 f.fail=true;await act(async()=>{await button('Save actual purchase').props.onClick();});expect(input('Synthetic purchase bottle purchased quantity').props.value).toBe('2');expect(input('Synthetic purchase bottle actual unit cost').props.value).toBe(25);expect(text()).toContain('Retry same saved intent');
 f.fail=false;f.lost=true;await act(async()=>{await button('Retry same saved intent').props.onClick();});expect(text()).toContain('independently confirmed');expect(input('Synthetic purchase bottle purchased quantity').props.value).toBe('');expect(f.view.purchases).toHaveLength(1);expect(f.view.purchaseFact.amount).toBe(50);expect(f.view.order).toBeNull();
});
it('shows a recorded-purchase ratio only against complete matching month-to-date Bar sales',async()=>{
 vi.stubGlobal('window',{setInterval,clearInterval});
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),period=date.slice(0,7);
 const payload={bar:{confirmedAt:new Date().toISOString() as string|undefined,periods:[{key:'MONTH',amount:1500,state:'LIVE',source:'Retained Parrot',coverage:{available:1,required:1,label:'1/1'},series:[{date,value:1500}]}]}};
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json(payload)));
 await act(async()=>{renderer=create(<BarAlcoholDynamicCost items={[]} thresholds={[]} freshness="LIVE" truncated={false} purchases={{period,amount:75,status:'PARTIAL',source:'HOUSE_OS_PURCHASES',reason:'Recorded invoices only'}}/>);});
 expect(text()).toContain('5%');expect(text()).toContain('recorded only');expect(text()).toContain('Recorded invoices only');
 await act(async()=>renderer!.unmount());renderer=undefined;payload.bar.confirmedAt=undefined;
 await act(async()=>{renderer=create(<BarAlcoholDynamicCost items={[]} thresholds={[]} freshness="LIVE" truncated={false} purchases={{period,amount:75,status:'PARTIAL',source:'HOUSE_OS_PURCHASES',reason:'Recorded invoices only'}}/>);});
 expect(text()).not.toContain('5%');expect(text()).toContain('LAST CONFIRMED');expect(text()).toContain('Unavailable');expect(text()).toContain('1,500');
});
it('backdated invoice confirmation resets to the current date and matching month revision before the next save',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-12T18:00:00Z'));
 const months:Record<string,{revision:number;purchases:any[]}>={'2026-10':{revision:2,purchases:[]},'2026-11':{revision:4,purchases:[]}},commands:any[]=[];
 const fact=(month:string)=>({period:month,amount:months[month].purchases.reduce((n,p)=>n+p.amount,0),status:'PARTIAL',source:'HOUSE_OS_PURCHASES'});
 const view=(month:string)=>({...seed(),purchaseMonth:month,purchaseRevision:months[month].revision,purchases:structuredClone(months[month].purchases),purchaseFact:fact(month),currentPurchaseFact:fact('2026-11'),...(month!=='2026-11'?{currentPurchaseState:{purchaseMonth:'2026-11',purchaseRevision:months['2026-11'].revision,purchases:structuredClone(months['2026-11'].purchases),purchaseFact:fact('2026-11')}}:{})});
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{if(!init?.method)return Response.json(view(new URL(url,'https://isolated.test').searchParams.get('purchaseMonth')!));const command=JSON.parse(String(init.body));commands.push(command);const month=command.invoice.purchaseDate.slice(0,7);if(command.expectedPurchaseRevision!==months[month].revision)return Response.json({error:'Wrong month revision'},{status:409});months[month].revision++;months[month].purchases.push({id:command.operationId,operationId:command.operationId,purchaseDate:command.invoice.purchaseDate,supplier:{uuid:null,name:null},amount:command.quantities['synthetic-purchase']*command.invoice.costs['synthetic-purchase'],actor:actor(),recordedAt:'2026-11-12T18:00:00Z',lines:[]});return Response.json(view(month));}));
 const item={uuid:'synthetic-purchase',name:'Synthetic invoice bottle',category:'Beer',currentCountPresentation:4,presentationName:'bottle',presentationUnit:'UNIT',price:10,priceWithTaxes:11.6,lastCountDate:null};
 try{
  await act(async()=>{renderer=create(<BarReplenishmentPanel items={[item]} sourceAsOf="2026-11-12T18:00:00Z"/>);});const input=(name:string)=>renderer!.root.findByProps({'aria-label':name});
  await act(async()=>{input('Actual purchase date').props.onChange({target:{value:'2026-10-31'}});});await act(async()=>{input('Synthetic invoice bottle purchased quantity').props.onChange({target:{value:'2'}});});await act(async()=>{input('Synthetic invoice bottle actual unit cost').props.onChange({target:{value:'25'}});});await act(async()=>{await button('Save actual purchase').props.onClick();});
  expect(commands[0].invoice.purchaseDate).toBe('2026-10-31');expect(text()).toContain('Actual invoice 2026-10-31');expect(input('Actual purchase date').props.value).toBe('2026-11-12');expect(months['2026-10'].purchases[0].amount).toBe(50);
  await act(async()=>{input('Synthetic invoice bottle purchased quantity').props.onChange({target:{value:'1'}});});await act(async()=>{input('Synthetic invoice bottle actual unit cost').props.onChange({target:{value:'30'}});});await act(async()=>{await button('Save actual purchase').props.onClick();});await act(async()=>{await button('Reload saved list').props.onClick();});
  expect(commands.map(c=>c.expectedPurchaseRevision)).toEqual([2,4]);expect(months['2026-10'].purchases).toHaveLength(1);expect(months['2026-11'].purchases).toHaveLength(1);expect(text()).toContain('Saved and confirmed');expect(text()).not.toContain('Wrong month revision');
 }finally{vi.useRealTimers();}
});

it('restores quantities, notes and the original submission after refresh with a lost response',async()=>{
 startTestDraftSession();await mount();
 await act(async()=>button('Generate order').props.onClick());
 await act(async()=>renderer!.root.findAllByType('input').find(row=>row.props.type==='checkbox')!.props.onChange({target:{checked:true}}));
 await act(async()=>button('Confirm already ordered').props.onClick());
 const quantity=()=>renderer!.root.findByProps({'aria-label':'Synthetic beer received now'});
 const note=()=>renderer!.root.findByProps({'aria-label':'Delivery note'});
 await act(async()=>{quantity().props.onChange({target:{value:'2'}});note().props.onChange({target:{value:'Two sealed cases'}});});
 f.fail=true;await act(async()=>button('Save actual delivery').props.onClick());
 const posted=()=>vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='POST').map(([,init])=>JSON.parse(String(init?.body)));
 const original=posted().at(-1);expect(original.quantities['synthetic-supply']).toBe(2);
 await act(async()=>renderer!.unmount());renderer=undefined;f.fail=false;await mount();
 expect(quantity().props.value).toBe('2');expect(note().props.value).toBe('Two sealed cases');
 await act(async()=>button('Retry same saved intent').props.onClick());
 expect(posted().at(-1)).toEqual(original);expect(f.view.order.history.filter((event:any)=>event.type==='RECEIVE')).toHaveLength(1);
});
