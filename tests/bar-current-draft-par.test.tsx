import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {barLiveDraft,barOrderLines,barParReviewEstimate,barDraftSourceKey,emptyBarOrderIndex,type BarSupply,type BarDraftSource,type BarOrder} from '@/domain/bar-replenishment';
import {changeBarReplenishment,readBarReplenishment} from '@/server/bar-replenishment';
import {BarReplenishmentPanel} from '@/components/BarReplenishmentPanel';
import {BarAlcoholDynamicCost} from '@/components/BarAlcoholDynamicCost';
import {APAPACHO_PARROT_SUPPLY_CENTER} from '@/server/parrot';
import {createHash} from 'node:crypto';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),audits:[] as any[],conflict:false,lost:false,posts:[] as any[],network:vi.fn()}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-manager'}})}));
vi.mock('@/server/bar-weekly-sales',()=>({savedServiceWeek:async()=>({units:2,products:[{name:'Unknown cocktail',category:'Cocktails',quantity:2}],missingDates:[],confirmedDays:8,requiredDays:8})}));
vi.mock('@/server/house-store',()=>({
 getSharedDocument:async(key:string)=>structuredClone(f.docs.get(key)||null),
 getSharedDocumentsRaw:async(keys:string[])=>new Map(keys.filter(key=>f.docs.has(key)).map(key=>[key,structuredClone(f.docs.get(key))])),
 saveSharedDocument:vi.fn(()=>{throw Error('No generic writes permitted')}),
 commitBarOrderDocuments:vi.fn(async(_property:string,writes:any[],audit:any)=>{if(f.conflict||writes.some(w=>(f.docs.get(w.scope)?.revision||0)!==w.expectedRevision))return{ok:false};for(const w of writes)if(!w.assertOnly)f.docs.set(w.scope,{scope:w.scope,revision:w.expectedRevision+1,state:structuredClone(w.state)});f.audits.push(structuredClone(audit));if(f.lost){f.lost=false;throw Error('Isolated uncertain response')}return{ok:true}}),
}));
const property='8335835769864192',date='2026-11-24',now='2026-11-23T13:01:00Z',asOf='2026-11-23T13:00:59Z',orderScope=`bar-order:${property}:${date}`,indexScope=`bar-order-index:${property}`;
const actor={actorUserId:'synthetic-manager',actorName:'Synthetic Manager',actorRole:'Bar',actorUserCode:'XX'},profile={id:'synthetic-profile',label:'Bar',mode:'USER' as const,permissions:['BAR_STOCK_VIEW','BAR_STOCK_COUNT'] as any,properties:[property]};
const items:BarSupply[]=[{uuid:'synthetic-a',name:'Synthetic tequila',category:'Tequila',currentCountPresentation:12.17,stockConfirmed:true,presentationName:'bottle',presentationUnit:'UNIT',price:100,priceWithTaxes:100,lastCountDate:null,supplier:'Synthetic supplier',supplierUuid:'synthetic-supplier'},{uuid:'synthetic-b',name:'Synthetic vodka',category:'Vodka',currentCountPresentation:14.96,stockConfirmed:true,presentationName:'bottle',presentationUnit:'UNIT',price:200,priceWithTaxes:200,lastCountDate:null,supplier:'Synthetic supplier',supplierUuid:'synthetic-supplier'}];
const thresholds=items.map((row,i)=>({supplyUuid:row.uuid,supplyId:null,name:row.name,unitLabel:'bottle',minimum:2,ideal:i===0?32:20,updatedAt:asOf}));
const index=()=>({schemaVersion:1 as const,open:[{id:'2026-11-17',deliveryDate:'2026-11-17',lines:items.map((row,i)=>({uuid:row.uuid,unit:'bottle',quantity:i===0?26:19,received:0}))}],receipts:items.map(row=>({uuid:row.uuid,at:'2026-11-20T18:00:00Z',orderId:'2026-11-17'}))});
function source():BarDraftSource{return{items,thresholds,asOf,freshness:'LIVE',truncated:false,standardRevision:4,index:index(),indexRevision:3}}
function legacy():BarOrder{return{id:date,deliveryDate:date,status:'DRAFT',sourceAsOf:'2026-11-22T20:00:00Z',sourceFreshness:'STALE',standardRevision:2,createdAt:'2026-11-22T20:00:00Z',lines:barOrderLines(items,thresholds,'LIVE',index()),sales:{startDate:'2026-11-16',endDate:'2026-11-22',units:null,confirmedDays:0,requiredDays:7,asOf:null,warning:'No synthetic consumption inferred.'},history:[{type:'GENERATE',operationId:'original-human-review',intent:'original',at:'2026-11-22T20:00:00Z',actor}]}}
const command=(action:string,patch:Record<string,unknown>={})=>({action,operationId:'current-draft-intent-'+action,expectedRevision:1,deliveryDate:date,...patch});
let tree:ReactTestRenderer|undefined;
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(now));vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);f.docs.clear();f.audits=[];f.conflict=false;f.lost=false;f.posts=[];f.network.mockReset().mockImplementation(()=>{throw Error('No provider request permitted')});
 for(const [key,revision,state] of [[orderScope,1,legacy()],[indexScope,3,index()],['parrot-inventory-apapacho',10,{ok:true,source:'parrot',asOf,freshness:'LIVE',supplyCenter:APAPACHO_PARROT_SUPPLY_CENTER,coverage:{truncated:false},items}],['bar-inventory-standard:'+property,4,{published:{status:'PUBLISHED',version:1,thresholds},draft:null,history:[]}]] as const)f.docs.set(key,{scope:key,revision,state:structuredClone(state)});
 vi.stubGlobal('fetch',f.network);
});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;vi.useRealTimers();vi.unstubAllGlobals()});

it('projects a legacy draft to the full gap with whole buying units and separate pending orders, preserving its saved snapshot',()=>{const old=legacy(),before=structuredClone(old),view=barLiveDraft(old,source());expect(view).toMatchObject({calculationBasis:'PARROT_STOCK_TO_PAR',sourceAsOf:asOf,lines:[{purchaseQuantity:20,outstanding:26,warnings:[],purchaseWarning:null},{purchaseQuantity:6,outstanding:19,warnings:[],purchaseWarning:null}]});expect(old).toEqual(before);expect(view.history).toEqual(old.history);expect(f.audits).toEqual([])});
it('header and current draft costs use identical whole-unit quantities from identical saved inputs',()=>{const header=barParReviewEstimate(items,thresholds,'LIVE'),draft=barLiveDraft(legacy(),source());expect(header.rows.map(row=>row.suggestedQuantity)).toEqual(draft.lines.map(row=>row.purchaseQuantity));expect(header.total).toBe(draft.lines.reduce((sum,line)=>sum+line.purchaseAmount!,0));expect(header.rows.every(row=>row.warnings.length===0)).toBe(true);const html=renderToStaticMarkup(<BarAlcoholDynamicCost canReadSales={false} items={items} thresholds={thresholds} freshness="LIVE" truncated={false} asOf={asOf}/>);expect(html).not.toContain('PHYSICAL COUNT REQUIRED');expect(f.network).not.toHaveBeenCalled()});
it.each(['ORDERED','PART_RECEIVED','RECEIVED','SHORT_DELIVERY'] as const)('never recalculates a frozen %s snapshot',status=>{const prior={...legacy(),status},original=structuredClone(prior);expect(barLiveDraft(prior,source())).toBe(prior);expect(prior).toEqual(original)});
it('preserves the original saved quantities on refresh and rejects an old tab showing a different stock projection',async()=>{
 const original=structuredClone(f.docs.get(orderScope));
 const refreshed=await changeBarReplenishment(property,profile,actor,command('GENERATE',{refresh:true}));
 expect(refreshed.order).toEqual(original.state);
 await expect(changeBarReplenishment(property,profile,actor,command('ORDER',{acknowledgeEstimate:true,reviewSource:barDraftSourceKey(source())}))).rejects.toThrow('Reload');
 expect(f.docs.get(orderScope)).toEqual(original);expect(f.audits).toEqual([]);
});
it('does not order a whole bottle for a sale without an ingredient conversion',async()=>{
 f.docs.delete(orderScope);
 await expect(changeBarReplenishment(property,profile,actor,command('GENERATE',{expectedRevision:0}))).rejects.toThrow();
 expect(f.docs.has(orderScope)).toBe(false);expect(f.audits).toEqual([]);
});
it('keeps the previous placed order and prevents generating the next week before Sunday closes',async()=>{
 vi.setSystemTime(new Date('2026-11-25T16:00:00Z'));f.docs.get(orderScope).state.status='ORDERED';
 const before=structuredClone([...f.docs]);
 await expect(changeBarReplenishment(property,profile,actor,{action:'GENERATE',operationId:'future-week-order',expectedRevision:0,deliveryDate:'2026-12-01'})).rejects.toThrow('week is still open');
 expect([...f.docs]).toEqual(before);expect(f.audits).toEqual([]);
});
it.each(['unknown-unit','unknown-stock','negative-stock','missing-PAR','truncated'])('keeps %s unconfirmed instead of guessing a zero or purchasing unit',kind=>{let rows=structuredClone(items),targets=structuredClone(thresholds),src=source();if(kind==='unknown-unit'){rows=rows.map(row=>({...row,presentationName:null,presentationUnit:'MILLILITER'}));targets=targets.map(row=>({...row,unitLabel:'MILLILITER'}))}if(kind==='unknown-stock')rows=rows.map(row=>({...row,stockConfirmed:false,currentCountPresentation:0}));if(kind==='negative-stock')rows=rows.map(row=>({...row,currentCountPresentation:-1}));if(kind==='missing-PAR')targets=[];if(kind==='truncated')src.truncated=true;src={...src,items:rows,thresholds:targets};const draft=barLiveDraft(legacy(),src);expect(draft.lines.every(row=>row.purchaseQuantity===null&&row.purchaseAmount===null)).toBe(true);expect(f.audits).toEqual([])});
it('the actual current-draft screen preserves a selected past draft and disables placing it as a current order',async()=>{const past={...legacy(),id:'2026-11-10',deliveryDate:'2026-11-10'},scope=`bar-order:${property}:2026-11-10`;f.docs.set(scope,{scope,revision:2,state:past});const original=structuredClone(past);vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{expect(init?.method).not.toBe('POST');const delivery=new URL(url,'https://isolated.invalid').searchParams.get('deliveryDate')!;return Response.json({...await readBarReplenishment(property,delivery),permissions:{read:true,manage:true}})}));await act(async()=>{tree=create(<BarReplenishmentPanel liveDraft sourceAsOf={asOf} sourceFreshness="LIVE" standardRevision={4} items={items} thresholds={thresholds}/>)});await act(async()=>tree!.root.findByProps({'aria-label':'Tuesday delivery'}).props.onChange({target:{value:past.deliveryDate}}));expect(JSON.stringify(tree!.toJSON())).toContain('Historical draft snapshot');expect(tree!.root.findAllByType('button').find(node=>node.children.join('')==='Mark this order as placed')!.props.disabled).toBe(true);expect(f.docs.get(scope).state).toEqual(original);expect(f.audits).toEqual([])});
it('retains the saved order and audit after a conflict and recovers a committed placement exactly once',async()=>{
 const doc=f.docs.get(orderScope);
 doc.state.lines=barLiveDraft(doc.state,source()).lines;
 const original=structuredClone(doc.state.lines),before=structuredClone([...f.docs]);
 const body=command('ORDER',{acknowledgeEstimate:true});
 f.conflict=true;
 await expect(changeBarReplenishment(property,profile,actor,body)).rejects.toThrow('concurrently');
 expect([...f.docs]).toEqual(before);
 f.conflict=false; f.lost=true;
 await expect(changeBarReplenishment(property,profile,actor,body)).rejects.toThrow('uncertain');
 const saved=await changeBarReplenishment(property,profile,actor,body);
 expect(saved.order!.lines).toEqual(original);
 expect(saved.index.open[1].lines.map(line=>line.quantity)).toEqual(original.map((line:{purchaseQuantity:number})=>line.purchaseQuantity));
 expect(f.audits).toHaveLength(1);
});

it('converts only the reviewed upcoming sales draft to PAR, preserving old lines and the exact receipt',async()=>{
 const doc=f.docs.get(orderScope);
 doc.state.calculationBasis='WEEKLY_SALES';
 doc.state.lines=[{...doc.state.lines[1],purchaseQuantity:1,soldUnits:60}];
 const before=structuredClone(doc.state),reviewSource='par2:'+barDraftSourceKey(source());
 const projected=barLiveDraft(before,source());
 expect(projected.lines.map(l=>l.purchaseQuantity)).toEqual([20,6]);
 expect(projected.lines[1].outstanding).toBe(19);
 const unreviewed=command('ORDER',{acknowledgeEstimate:true});
 await expect(changeBarReplenishment(property,profile,actor,unreviewed)).rejects.toThrow('Reload');
 expect(doc.state).toEqual(before);
 const reviewed={...unreviewed,reviewSource};
 const saved=await changeBarReplenishment(property,profile,actor,reviewed);
 expect(saved.order?.lines).toEqual(projected.lines);
 expect(saved.order?.history.at(-1)?.previousReview?.lines).toEqual(before.lines);
 expect(saved.order?.status).toBe('ORDERED');
 expect(saved.index.open.at(-1)?.lines.map(l=>l.quantity)).toEqual([20,6]);
 expect(f.docs.get('parrot-inventory-apapacho').revision).toBe(10);
 expect(f.docs.get('bar-inventory-standard:'+property).revision).toBe(4);
 expect((await changeBarReplenishment(property,profile,actor,reviewed)).order).toEqual(saved.order);
 expect(f.audits).toHaveLength(1);
});
