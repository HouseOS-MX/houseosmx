import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it} from 'vitest';
import Excel from 'exceljs';
import {barLiveDraft,barOrderLines,barParReviewEstimate,emptyBarOrderIndex,type BarOrder,type BarSupply} from '@/domain/bar-replenishment';
import {alcoholParReplenishment,alcoholPurchaseRatio} from '@/domain/bar-alcohol-purchasing';
import {calculateAlcoholEconomics} from '@/domain/bar-alcohol';
import {supplierOrderExport} from '@/domain/bar-purchases';
import {supplierOrderWorkbook} from '@/domain/bar-supplier-excel';
import {BarSupplierOrder} from '@/components/BarSupplierOrder';
import {BarAlcoholDynamicCost} from '@/components/BarAlcoholDynamicCost';
const syrup:BarSupply={uuid:'0b40af88-3bcd-4a40-8895-bd54553cf893',supplyId:'IN-1793224742914',name:'Jarabe Madrileña',category:'Jarabe',currentCountPresentation:27.02,stockConfirmed:true,presentationName:null,presentationUnit:'MILLILITER',recipeUnit:'MILLILITER',presentationToRecipeMultiplier:1000,price:63,priceWithTaxes:63,lastCountDate:null,supplier:'Synthetic supplier',supplierUuid:'synthetic-supplier'};
const beer:BarSupply={...syrup,uuid:'synthetic-beer',supplyId:'synthetic-beer-id',name:'Synthetic beer',category:'Beer',currentCountPresentation:4,presentationName:'case',presentationUnit:'UNIT',price:20,priceWithTaxes:20};
const threshold=(item:BarSupply,ideal=35)=>({supplyUuid:item.uuid,supplyId:item.supplyId!,name:item.name,unitLabel:item.presentationName||item.presentationUnit!,minimum:2,ideal,updatedAt:'2026-11-25T16:00:00Z'});
const items=[beer,syrup],thresholds=[threshold(beer,10),threshold(syrup)],asOf='2026-11-25T16:00:00Z';
const order=():BarOrder=>({id:'2026-12-01',deliveryDate:'2026-12-01',status:'DRAFT',sourceAsOf:asOf,sourceFreshness:'STALE',standardRevision:7,lines:barOrderLines(items,thresholds,'STALE',emptyBarOrderIndex(),'PARROT_STOCK_TO_PAR'),sales:{startDate:'2026-11-23',endDate:'2026-11-25',confirmedDays:0,requiredDays:3,units:null,asOf:null,warning:'Synthetic saved sales unavailable; consumption not inferred.'},createdAt:asOf,history:[],calculationBasis:'PARROT_STOCK_TO_PAR'});
it('includes exactly the canonical syrup pair and leaves other syrups, mixers and same-name identities excluded',()=>{
 const other=[{...syrup,uuid:'another-syrup'},{...syrup,supplyId:'another-id'},{...syrup,supplyId:null},{...syrup,uuid:'mixer',category:'Mixer'}],before=structuredClone({items,thresholds,other});
 expect(alcoholParReplenishment([...items,...other],thresholds,'LIVE').rows.map(row=>row.uuid)).toEqual(items.map(row=>row.uuid));expect({items,thresholds,other}).toEqual(before);
});
it('keeps the existing alcohol row byte-identical and does not classify syrup as alcohol sales/COGS or alter the purchase ratio',()=>{
 const alcoholOnly=barOrderLines([beer],[thresholds[0]],'LIVE',emptyBarOrderIndex(),'PARROT_STOCK_TO_PAR');
 expect(barOrderLines(items,thresholds,'LIVE',emptyBarOrderIndex(),'PARROT_STOCK_TO_PAR')[0]).toEqual(alcoholOnly[0]);
 expect(calculateAlcoholEconomics({items:[{name:syrup.name,category:'Jarabe',quantity:12,revenue:120}],supplies:[],costSource:{status:'CURRENT',asOf,message:'Synthetic'}}).alcohol).toMatchObject({sales:0,units:0});
 expect(alcoholPurchaseRatio({amount:10,period:'2026-11',source:'PARROT_PURCHASES',status:'COMPLETE',reason:'Synthetic'},{amount:100,period:'2026-11',source:'PARROT_SALES',status:'COMPLETE',reason:'Synthetic'})).toBe(10);
});
it('retains the raw source-unit gap and supplier without treating multiplier1000 or source price as a confirmed buying unit',()=>{
 const row=order().lines[1];expect(row).toMatchObject({current:27.02,par:35,unit:'MILLILITER',purchaseUnit:null,purchaseQuantity:null,purchaseAmount:null,purchaseWarning:'Purchasing presentation unconfirmed; no bottle or pack size inferred.',supplier:{uuid:'synthetic-supplier',name:'Synthetic supplier'},presentation:{name:null,unit:'MILLILITER',recipeUnit:'MILLILITER',multiplier:1000}});expect(row.quantity).toBeCloseTo(7.98);
});
it.each(['LIVE','STALE','UNAVAILABLE'] as const)('keeps header/draft/export inclusion and incomplete cost coverage consistent for %s source',freshness=>{
 const header=barParReviewEstimate(items,thresholds,freshness),draft=barLiveDraft(order(),{items,thresholds,asOf,freshness:freshness==='UNAVAILABLE'?'STALE':freshness,truncated:false,standardRevision:7,index:emptyBarOrderIndex(),indexRevision:0});
 expect(header.rows.map(row=>row.uuid)).toEqual(draft.lines.map(row=>row.uuid));expect(header.total).toBeNull();expect(header.rows[1].estimatedAmount).toBeNull();expect(draft.lines[1].purchaseQuantity).toBeNull();
 const exported=supplierOrderExport(draft,'id:synthetic-supplier');for(const value of [exported.text,exported.csv]){expect(value).toContain(syrup.name);expect(value).toContain(syrup.supplyId!);expect(value).toContain('Purchasing presentation unconfirmed');expect(value).toContain('Unavailable');expect(value).toContain(asOf);if(freshness!=='LIVE')expect(value).toContain('LAST CONFIRMED');}
});
it('exports syrup as review needed in Excel, never as a payable bottle/pack line or complete supplier total',async()=>{
 const output=await supplierOrderWorkbook(order(),'id:synthetic-supplier'),book=new Excel.Workbook();await book.xlsx.load(output.bytes as any);
 const rows:string[]=[];book.worksheets[0].eachRow(row=>rows.push(JSON.stringify(row.values)));const text=rows.join('\n');expect(text).toContain(syrup.name);expect(text).toContain('REVIEW NEEDED');expect(text).toContain('Purchasing presentation unconfirmed');expect(text).toContain('KNOWN SUBTOTAL · INCOMPLETE ESTIMATE');expect(text).not.toContain('ESTIMATED SUPPLIER TOTAL');
});
it('shows the source-unit gap and unconfirmed price basis in the actual existing supplier and header presenters',()=>{
 const html=renderToStaticMarkup(<BarSupplierOrder order={order()} received={{}} quantities={{}} setQuantity={()=>{}} disabled={false} canManage={false}/>);
 expect(html).toContain('Known PAR gap: 7.98 MILLILITER');expect(html).toContain('source price · unit unconfirmed');expect(html).toContain('Purchasing presentation unconfirmed');expect(html).not.toContain('7.98 presentations');
 const header=renderToStaticMarkup(<BarAlcoholDynamicCost items={items} thresholds={thresholds} freshness="STALE" truncated={false} asOf={asOf} canReadSales={false}/>);expect(header).toContain(syrup.name);expect(header).toContain('27.02 MILLILITER');expect(header).toContain('7.98 MILLILITER');expect(header).not.toContain('27.02 presentations');
});
it.each(['ORDERED','PART_RECEIVED','RECEIVED','SHORT_DELIVERY'] as const)('preserves every original %s row and source/history instead of injecting syrup into a placed order',status=>{
 const saved={...order(),status,lines:[order().lines[0]]},before=structuredClone(saved);expect(barLiveDraft(saved,{items,thresholds,asOf,freshness:'LIVE',truncated:false,standardRevision:7,index:emptyBarOrderIndex(),indexRevision:0})).toBe(saved);expect(saved).toEqual(before);
});
