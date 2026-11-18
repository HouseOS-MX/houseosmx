import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {barStockCheck} from '@/domain/bar-stock-check';
import {barOrderLines,emptyBarOrderIndex,type BarOrder,type BarOrderIndex,type BarSupply} from '@/domain/bar-replenishment';
import {barUnitConfirmationTargets} from '@/domain/bar-count-units';
import type {BarInventoryThreshold} from '@/domain/bar-inventory-standard';
import type {BarPurchase} from '@/domain/bar-purchases';
import {BarStockCheck} from '@/components/BarStockCheck';
import {BarAlcoholDynamicCost} from '@/components/BarAlcoholDynamicCost';

const session=vi.hoisted(()=>({id:'synthetic-owner'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:session.id}})}));
import {BarReplenishmentPanel} from '@/components/BarReplenishmentPanel';
const property='8335835769864192',uuid='68946f30-c548-40f8-b9b4-e7f740730be4';
const at='2026-11-18T21:50:00Z',actor={actorUserId:'synthetic-owner',actorName:'Synthetic Owner',actorRole:'Owner',actorUserCode:'XX'};
function fixture(){
 const item:BarSupply={uuid,supplyId:barUnitConfirmationTargets[uuid].supplyId,name:'Synthetic lager',category:'Beer',currentCountPresentation:3.25,stockConfirmed:true,presentationName:null,presentationUnit:'UNIT',recipeUnit:'UNIT',presentationToRecipeMultiplier:24,price:240,priceWithTaxes:240,lastCountDate:null};
 const threshold:BarInventoryThreshold={supplyUuid:uuid,supplyId:item.supplyId!,name:item.name,minimum:4,ideal:16,unitLabel:'UNIT',updatedAt:at,unitConfirmation:{unit:'BOX',confirmedAt:at,actor,rawPresentationName:null,rawPresentationUnit:'UNIT',pricePerUnitConfirmed:true}};
 return{propertyId:property,items:[item],thresholds:[threshold],index:emptyBarOrderIndex(),asOf:at,freshness:'LIVE' as const,truncated:false,now:Date.parse(at)};
}
function order(input=fixture()):BarOrder{return{id:'synthetic-order',deliveryDate:'2026-11-17',status:'ORDERED',sourceAsOf:'2026-11-16T21:05:00Z',sourceFreshness:'LIVE',standardRevision:1,lines:barOrderLines(input.items,input.thresholds,'LIVE',input.index),sales:{startDate:'2026-11-16',endDate:'2026-11-17',units:12,confirmedDays:2,requiredDays:2,asOf:at,warning:'Synthetic item observations; recipe use unavailable',consumption:'UNAVAILABLE'},createdAt:at,history:[]};}
function receipt(quantity=2){return{operationId:'synthetic-receipt',intent:'same-receipt',type:'RECEIVE' as const,at,actor,quantities:{[uuid]:quantity}};}
function purchase():BarPurchase{return{id:'invoice',operationId:'invoice-operation',intent:'invoice',recordedAt:at,purchaseDate:'2026-11-18',currency:'MXN',supplier:{uuid:null,name:null},invoiceReference:null,orderId:null,sourceAsOf:at,lines:[{uuid,name:'Synthetic lager',unit:'boxes',quantity:8,unitCost:240,amount:1920}],amount:1920,actor};}

describe('partial stock review preserves canonical quantities and unknowns',()=>{
 it('shows strict whole-package headroom separately from existing round-up policy',()=>{
  const input=fixture(),before=structuredClone(input),r=barStockCheck(input).rows[0];
  expect(r).toMatchObject({current:3.25,minimum:4,par:16,gap:12.75,cap:12,legacyRounded:13,rounding:0.25,overPAR:0.25,grossRounded:13,grossRounding:0.25});
  expect(input).toEqual(before);expect(barOrderLines(input.items,input.thresholds,'LIVE',input.index)[0].purchaseQuantity).toBe(13);
 });
 it('deducts only the same-unit saved outstanding balance without subtracting sales again',()=>{
  const input=fixture();input.index.open=[{id:'prior',deliveryDate:'2026-11-17',lines:[{uuid,unit:'boxes',quantity:10,received:2}]}];
  expect(barStockCheck({...input,order:order(input)}).rows[0]).toMatchObject({current:3.25,outstanding:8,cap:4,legacyRounded:5,overPAR:0.25,grossRounded:13});
 });
 it('never rewrites a placed fractional gap, whole order quantity, receipts or history',()=>{
  const input=fixture(),saved=order(input);saved.lines[0].quantity=12.75;saved.lines[0].purchaseQuantity=13;saved.history=[receipt()];
  const before=structuredClone(saved);barStockCheck({...input,order:saved});expect(saved).toEqual(before);
 });
 it('does not call an order or an invoice an arrival, or no receipt a confirmed zero',()=>{
  const input=fixture(),result=barStockCheck({...input,order:order(input),purchases:[purchase()]});
  expect(result).toMatchObject({receiptRecords:0,purchaseRecords:1,expectedClosing:null,variance:null});expect(result.rows[0].recorded).toBeNull();
 });
 it('counts a replayed receipt once and withholds conflicting replay evidence and caps',()=>{
  const input=fixture(),saved=order(input);saved.history=[receipt(),receipt()];
  expect(barStockCheck({...input,order:saved})).toMatchObject({receiptRecords:1,receiptConflict:false,rows:[{recorded:2}]});
  saved.history.push(receipt(4));expect(barStockCheck({...input,order:saved})).toMatchObject({receiptConflict:true,rows:[{recorded:null,cap:null}]});
 });
 it('does not sum receipt units after a purchasing-unit change',()=>{
  const input=fixture(),saved=order(input);saved.lines[0].purchaseUnit='bottles';saved.history=[receipt()];
  expect(barStockCheck({...input,order:saved}).rows[0].recorded).toBeNull();
 });
 it('distinguishes a recorded zero-delivery observation from absent receipt evidence',()=>{
  const input=fixture(),saved=order(input);saved.history=[receipt(0)];
  expect(barStockCheck({...input,order:saved})).toMatchObject({receiptRecords:1,rows:[{recorded:0}],expectedClosing:null,variance:null});
 });
 it('withholds malformed receipt quantities rather than silently treating them as zero',()=>{
  const input=fixture(),saved=order(input);saved.history=[receipt(-1)];
  expect(barStockCheck({...input,order:saved})).toMatchObject({receiptConflict:true,rows:[{recorded:null,cap:null}]});
 });
 it('never derives consumption or a clean variance from paid/free item totals or book snapshots',()=>{
  const input=fixture(),saved=order(input);saved.sales.units=500;
  expect(barStockCheck({...input,order:saved})).toMatchObject({status:'UNVERIFIED',openingPhysical:null,closingPhysical:null,paidUse:null,complimentaryUse:null,wasteAndOtherUse:null,expectedClosing:null,variance:null,reference:{kind:'SAVED_BOOK_STOCK',at:saved.sourceAsOf}});
 });
 it('retains saved package conversion semantics without claiming a sold-product recipe',()=>{
  const input=fixture();expect(barStockCheck(input).rows[0].conversion).toEqual({quantity:24,unit:'UNIT'});
  input.items[0].recipeUnit='MILLILITER';input.items[0].presentationToRecipeMultiplier=750;
  expect(barStockCheck(input).rows[0].conversion).toEqual({quantity:750,unit:'MILLILITER'});
  input.items[0].presentationToRecipeMultiplier=null;expect(barStockCheck(input).rows[0].conversion).toBeNull();
 });
 it.each([
  ['stale flag',{freshness:'STALE'}],['expired snapshot',{now:Date.parse(at)+300001}],['future snapshot',{now:Date.parse(at)-1}],['invalid date',{asOf:'unknown'}],['incomplete inventory',{truncated:true}],['unconfirmed read',{readConfirmed:false}],['missing index',{index:undefined}],
 ])('withholds ceiling limits for %s',(_name,patch)=>{expect(barStockCheck({...fixture(),...patch} as Parameters<typeof barStockCheck>[0]).rows.every(r=>r.cap===null)).toBe(true);});
 it.each([undefined,false])('withholds cap when stock confirmation is %s',(stockConfirmed)=>{
  const input=fixture();input.items[0].stockConfirmed=stockConfirmed;expect(barStockCheck(input).rows[0]).toMatchObject({cap:null,current:null});
 });
 it('retains negative stock visibly without issuing a cap or silently fixing the count',()=>{
  const input=fixture();input.items[0].currentCountPresentation=-2;expect(barStockCheck(input).rows[0]).toMatchObject({current:-2,cap:null});
 });
 it('does not present conflicting supply or PAR identities as current quantities',()=>{
  for(const duplicate of ['items','thresholds'] as const){const input=fixture();if(duplicate==='items')input.items.push({...input.items[0]});else input.thresholds.push({...input.thresholds[0],ideal:20});
   expect(barStockCheck(input).rows).toMatchObject([{current:null,minimum:null,par:null,cap:null,outstanding:null,grossRounded:null}]);}
 });
 it('withholds cap after unit drift or unreconciled receipt, rather than ignoring the balance',()=>{
  const input=fixture();input.index.open=[{id:'prior',deliveryDate:'2026-11-17',lines:[{uuid,unit:'bottles',quantity:10,received:0}]}];
  expect(barStockCheck(input).rows[0]).toMatchObject({cap:null,outstanding:null});
  input.index.open=[];input.index.receipts=[{uuid,at,orderId:'prior'}];expect(barStockCheck(input).rows[0].cap).toBeNull();
 });
 it('isolates property scope, including source references and purchase/receipt metadata',()=>{
  const input=fixture(),r=barStockCheck({...input,propertyId:'other',order:order(input),purchases:[purchase()]});
  expect(r).toMatchObject({rows:[],asOf:null,reference:null,orderDates:[],purchaseRecords:0,receiptRecords:0,live:false});
 });
 it('does not turn missing inventory into zero',()=>{expect(barStockCheck({...fixture(),items:[]})).toMatchObject({rows:[],expectedClosing:null,variance:null,status:'UNVERIFIED'});});
 it('qualifies a mid-day book reference and preserves gross arithmetic behind corrected labels',()=>{
  const input=fixture(),html=renderToStaticMarkup(<BarStockCheck {...input} order={order(input)}/>);
  expect(html).toContain('16 Nov 2026, 15:05');expect(html).toContain('not an independent opening physical count');expect(html).toContain('saved package-to-recipe conversions');expect(html).toContain('24 UNIT');expect(html).toContain('recipe link unverified');
  const gross=renderToStaticMarkup(<BarAlcoholDynamicCost items={input.items} thresholds={input.thresholds} freshness="LIVE" truncated={false}/>);
  expect(gross).toContain('Gross gap to PAR');expect(gross).toContain('before orders');expect(gross).toContain('3,120');
 });
});

describe('authorized read-only integration',()=>{
 let renderer:ReactTestRenderer|undefined;
 beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('React',React);session.id='synthetic-owner';});
 afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals();});
 const view=(read=true,manage=false)=>({propertyId:property,deliveryDate:new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City'}).format(new Date()),revision:0,index:emptyBarOrderIndex(),order:null,openOrders:[],alarms:[],alarmAsOf:null,purchases:[],permissions:{read,manage}});
 async function mount(read=true,manage=false){
  const fetch=vi.fn(async(url:string)=>{const date=new URL(url,'https://isolated.invalid').searchParams.get('deliveryDate');return Response.json({...view(read,manage),deliveryDate:date});});vi.stubGlobal('fetch',fetch);
  const input=fixture();await act(async()=>{renderer=create(<BarReplenishmentPanel sourceAsOf={new Date().toISOString()} sourceFreshness="LIVE" items={input.items} thresholds={input.thresholds}/>);});return{fetch,input};
 }
 it('uses the existing saved GET only; expanding and rereading do not create provider/write requests',async()=>{
  const {fetch}=await mount();expect(fetch).toHaveBeenCalledTimes(1);expect(renderer!.root.findAllByProps({'aria-label':'Monday stock reconciliation'})).toHaveLength(1);
  const reload=renderer!.root.findAllByType('button').find(b=>b.children.join('')==='Reload saved list')!;await act(async()=>reload.props.onClick());
  expect(fetch).toHaveBeenCalledTimes(2);expect(fetch.mock.calls.every(([url])=>url.startsWith('/api/bar/replenishment?'))).toBe(true);
 });
 it('shows the same evidence to another authorized read-only user without mutation controls',async()=>{
  await mount();const before=renderer!.root.findByType(BarStockCheck).props;session.id='synthetic-reader';await act(async()=>renderer!.update(<BarReplenishmentPanel sourceAsOf={at} sourceFreshness="LIVE" items={fixture().items} thresholds={fixture().thresholds}/>));
  const after=renderer!.root.findByType(BarStockCheck).props;expect(after.items).toEqual(before.items);expect(after.index).toEqual(before.index);expect(renderer!.root.findAllByType('button').some(b=>b.children.join('')==='Generate order')).toBe(false);
 });
 it('does not render the reconciliation for an unauthorized saved view',async()=>{await mount(false);expect(renderer!.root.findAllByType(BarStockCheck)).toHaveLength(0);});
 it('withholds caps after a saved read fails while retaining qualified visible observations',async()=>{
  const {fetch}=await mount();fetch.mockRejectedValueOnce(Error('Synthetic saved-state read failure'));const reload=renderer!.root.findAllByType('button').find(b=>b.children.join('')==='Reload saved list')!;await act(async()=>reload.props.onClick());
  expect(renderer!.root.findByType(BarStockCheck).props.readConfirmed).toBe(false);expect(renderer!.root.findAllByProps({role:'alert'})).toHaveLength(1);
 });
});
