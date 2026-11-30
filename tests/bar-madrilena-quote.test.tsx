import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it} from 'vitest';
import {barLiveDraft,barOrderLines,emptyBarOrderIndex,type BarOrder,type BarSupply} from '@/domain/bar-replenishment';
import {normalizeBarInventoryStandard,type BarInventoryThreshold} from '@/domain/bar-inventory-standard';
import {BarSupplierOrder} from '@/components/BarSupplierOrder';
import {supplierOrderExport} from '@/domain/bar-purchases';
const item:BarSupply={uuid:'0b40af88-3bcd-4a40-8895-bd54553cf893',supplyId:'IN-1793224742914',name:'Synthetic syrup',category:'Jarabe',presentationName:null,presentationUnit:'MILLILITER',recipeUnit:'MILLILITER',presentationToRecipeMultiplier:1000,currentCountPresentation:11.96,stockConfirmed:true,lastCountDate:null,price:63,priceWithTaxes:63,supplier:'Synthetic supplier',supplierUuid:'synthetic-supplier'};
const at='2026-11-30T15:00:00Z',actor={actorUserId:'synthetic',actorName:'Synthetic Owner',actorRole:'Owner',actorUserCode:'SYNTHETIC'};
const threshold:BarInventoryThreshold={supplyUuid:item.uuid,supplyId:item.supplyId!,name:item.name,unitLabel:'MILLILITER',minimum:20,ideal:35,updatedAt:at,unitConfirmation:{unit:'BOTTLE',confirmedAt:at,actor,rawPresentationName:null,rawPresentationUnit:'MILLILITER',pricePerUnitConfirmed:false,bottleQuote:{amount:64.05,currency:'MXN',evidence:'Synthetic confirmed supplier quote'}}};
const lines=()=>barOrderLines([item],[threshold],'LIVE',emptyBarOrderIndex(),'PARROT_STOCK_TO_PAR');
const order=():BarOrder=>({id:'2026-12-01',deliveryDate:'2026-12-01',status:'DRAFT',sourceAsOf:at,sourceFreshness:'LIVE',standardRevision:2,lines:lines(),sales:{startDate:'2026-11-23',endDate:'2026-11-29',confirmedDays:0,requiredDays:7,units:null,asOf:null,warning:'Unavailable synthetic sales'},createdAt:at,history:[],calculationBasis:'PARROT_STOCK_TO_PAR'});
it('quotes 24 whole bottles at 64.05 as 1537.20 while retaining raw count, PAR and original source price',()=>{
 const before=structuredClone({item,threshold});expect(lines()[0]).toMatchObject({quantity:23.04,purchaseQuantity:24,unitCost:64.05,purchaseAmount:1537.2,costUnitConfirmed:true,priceBasis:'HOUSE_OS_BOTTLE_QUOTE'});expect({item,threshold}).toEqual(before);
 const html=renderToStaticMarkup(<BarSupplierOrder order={order()} received={{}} quantities={{}} setQuantity={()=>{}} disabled canManage={false}/>);expect(html).toContain('1,537.20');expect(html).toContain('64.05');expect(html).toContain('Confirmed House OS bottle quote');expect(supplierOrderExport(order(),'id:synthetic-supplier').text).toContain('1537.2');
});
it('normalizes saved quote across reopen without treating the Parrot price as confirmed',()=>{
 const state=normalizeBarInventoryStandard(JSON.parse(JSON.stringify({published:{version:2,status:'PUBLISHED',createdAt:at,updatedAt:at,thresholds:[threshold]},draft:null,history:[]})));
 expect(state.published!.thresholds[0].unitConfirmation).toEqual(threshold.unitConfirmation);expect(item.price).toBe(63);
});
it.each(['ORDERED','PART_RECEIVED','RECEIVED','SHORT_DELIVERY'] as const)('does not reprice frozen %s orders',status=>{
 const saved={...order(),status,lines:[{...lines()[0],unitCost:63,purchaseAmount:1512,priceBasis:undefined}]},before=structuredClone(saved);
 expect(barLiveDraft(saved,{items:[item],thresholds:[threshold],asOf:at,freshness:'LIVE',truncated:false,standardRevision:3,index:emptyBarOrderIndex(),indexRevision:0})).toBe(saved);expect(saved).toEqual(before);
});
it('invalidates quote on changed supply/presentation and retains unavailable inventory qualification',()=>{
 expect(barOrderLines([{...item,presentationUnit:'UNIT'}],[threshold],'LIVE',emptyBarOrderIndex())[0].priceBasis).toBeUndefined();
 expect(barOrderLines([{...item,presentationToRecipeMultiplier:750}],[threshold],'LIVE',emptyBarOrderIndex())[0]).toMatchObject({unitCost:63,costUnitConfirmed:false,purchaseAmount:null});
 expect(barOrderLines([{...item,supplyId:'wrong'}],[threshold],'LIVE',emptyBarOrderIndex())).toEqual([]);
 expect(barOrderLines([item],[threshold],'UNAVAILABLE',emptyBarOrderIndex())[0]).toMatchObject({purchaseAmount:null,reason:'Current inventory/cost source unavailable'});
});
