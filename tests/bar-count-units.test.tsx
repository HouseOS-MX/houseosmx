import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it,vi} from 'vitest';
import {barUnitConfirmationTargets,barConfirmedUnit,type BarUnitConfirmation} from '@/domain/bar-count-units';
import {alcoholParReplenishment} from '@/domain/bar-alcohol-purchasing';
import {barOrderLines,emptyBarOrderIndex,type BarSupply,type BarOrder} from '@/domain/bar-replenishment';
import {supplierOrderExport} from '@/domain/bar-purchases';
import {BarAlcoholDynamicCost} from '@/components/BarAlcoholDynamicCost';
import {BarInventoryThresholdPanel} from '@/components/BarInventoryThresholdPanel';
import {BarSupplierOrder} from '@/components/BarSupplierOrder';
import {normalizeBarInventoryStandard,saveBarInventoryThreshold,type BarInventoryThreshold} from '@/domain/bar-inventory-standard';
import {BarStockParBar} from '@/components/BarStockParBar';
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-reader',role:'Bar',active:true},profile:{permissions:['BAR_STOCK_VIEW','BAR_STANDARDS_EDIT'],properties:['8335835769864192']},verification:'AUTHENTICATED'})}));
const actor={actorUserId:'isolated-owner',actorName:'Synthetic Owner',actorUserCode:'XX',actorRole:'Owner'};
it('keeps the exact Owner-confirmed Madrilena bottle quantity separate from unknown price basis',()=>{
 const uuid='0b40af88-3bcd-4a40-8895-bd54553cf893',{item,threshold}=fixture(uuid,27.02,35,false);
 Object.assign(item,{name:'Synthetic exact syrup',category:'Jarabe',currentCountRecipe:27020,recipeUnit:'MILLILITER',presentationToRecipeMultiplier:1000,price:63,priceWithTaxes:63});threshold.minimum=20;
 const source=structuredClone(item),standard=structuredClone(threshold),pending=emptyBarOrderIndex();
 const line=barOrderLines([item],[threshold],'LIVE',pending,'PARROT_STOCK_TO_PAR')[0];
 expect(line).toMatchObject({current:27.02,par:35,quantity:7.98,unit:'bottles',purchaseQuantity:8,purchaseUnit:'bottles',purchaseAmount:null,estimatedAmount:null,costUnitConfirmed:false});
 expect(line.reason).toContain('Price per bottle unconfirmed');expect(line.presentation).toMatchObject({unit:'MILLILITER',recipeUnit:'MILLILITER',multiplier:1000});
 const html=renderToStaticMarkup(<BarStockParBar item={item} threshold={threshold} standardAvailable freshness="LIVE"/>);
 expect(html).toContain('77.2% PAR');expect(html).toContain('data-band="green"');expect(html).toContain('Count required');
 expect(renderToStaticMarkup(<BarStockParBar item={item} threshold={{...threshold,unitConfirmation:undefined}} standardAvailable freshness="LIVE"/>)).toContain('Unit unconfirmed');
 expect(item).toEqual(source);expect(threshold).toEqual(standard);expect(pending).toEqual(emptyBarOrderIndex());
});
const bottle='3ceb24b2-01a5-4970-8644-af8b21f96651',box='68946f30-c548-40f8-b9b4-e7f740730be4';
function fixture(uuid=bottle,stock=3.44,par=4,priceConfirmed=true){
 const target=barUnitConfirmationTargets[uuid],item:BarSupply&{supplyId:string;lastCountDate:null}={uuid,supplyId:target.supplyId,name:'Synthetic supply',category:'Beer',currentCountPresentation:stock,presentationName:null,presentationUnit:target.unit==='BOX'?'UNIT':'MILLILITER',price:uuid===box?233.16:173,priceWithTaxes:uuid===box?233.16:173,lastCountDate:null,stockConfirmed:true,supplierUuid:'synthetic-supplier',supplier:'Synthetic supplier'};
 const unitConfirmation:BarUnitConfirmation={unit:target.unit,confirmedAt:'2026-11-12T18:00:00Z',actor,rawPresentationName:null,rawPresentationUnit:item.presentationUnit,pricePerUnitConfirmed:priceConfirmed};
 const threshold:BarInventoryThreshold={supplyUuid:uuid,supplyId:target.supplyId,name:item.name,unitLabel:item.presentationUnit!,minimum:1,ideal:par,updatedAt:'2026-11-01T12:00:00Z',unitConfirmation};return{item,threshold};
}
it('preserves numeric/raw evidence and rounds a positive bottle shortage upward, with aligned saved supplier export',()=>{
 const {item,threshold}=fixture(),before=structuredClone(item),row=barOrderLines([item],[threshold],'LIVE',emptyBarOrderIndex())[0];
 expect(row).toMatchObject({unit:'bottles',current:3.44,par:4,quantity:0.56,suggestedQuantity:1,purchaseUnit:'bottles',purchaseQuantity:1,unitCost:173,purchaseAmount:173,estimatedAmount:173,warnings:['PHYSICAL COUNT REQUIRED']});expect(item).toEqual(before);
 const output=supplierOrderExport({deliveryDate:'2026-11-17',status:'DRAFT',sourceAsOf:'2026-11-12T18:00:00Z',sourceFreshness:'LIVE',lines:[row]} as BarOrder,'id:synthetic-supplier');expect(output.text).toContain('\t1\tbottles\t173\t173');expect(row.presentation?.unit).toBe('MILLILITER');
});
it('uses whole boxes for the confirmed beer count, price and estimate without inventing bottles per box',()=>{const {item,threshold}=fixture(box,3.25,16),r=barOrderLines([item],[threshold],'LIVE',emptyBarOrderIndex())[0];expect(r).toMatchObject({unit:'boxes',quantity:12.75,purchaseQuantity:13,purchaseUnit:'boxes',unitCost:233.16,purchaseAmount:3031.08,estimatedAmount:3031.08});expect(r.presentation?.multiplier).toBeNull();});
it('keeps above-PAR zero truthful and isolates an unconfirmed price basis from a known quantity',()=>{const above=fixture(bottle,6.6,4,false),missing=fixture(bottle,3.44,4,false);expect(alcoholParReplenishment([above.item],[above.threshold],'LIVE').rows[0]).toMatchObject({quantity:0,suggestedQuantity:0,estimatedAmount:0});const r=barOrderLines([missing.item],[missing.threshold],'LIVE',emptyBarOrderIndex())[0];expect(r).toMatchObject({quantity:0.56,purchaseQuantity:1,unitCost:173,purchaseAmount:null,estimatedAmount:null});expect(r.reason).toContain('Price per bottle unconfirmed');});
it('limits confirmation to seventeen exact identities and invalidates identity or raw-unit drift',()=>{expect(Object.values(barUnitConfirmationTargets).filter(t=>t.unit==='BOX')).toHaveLength(7);expect(Object.values(barUnitConfirmationTargets).filter(t=>t.unit==='BOTTLE')).toHaveLength(10);const {item,threshold}=fixture();expect(barConfirmedUnit({...item,supplyId:'other'},threshold)).toBeNull();expect(barConfirmedUnit({...item,presentationUnit:'LITER'},threshold)).toBeNull();expect(barOrderLines([{...item,uuid:'unconfirmed-syrup',category:'Liquor'}],[{...threshold,supplyUuid:'unconfirmed-syrup'}],'LIVE',emptyBarOrderIndex())[0].purchaseUnit).toBeNull();});
it.each([
 ['013d9140-2f80-4251-a726-452b228d5597','IN-1793223891877',2.48,4,412.65,2,825.3],
 ['1a139bef-7b91-427f-b7d7-d8c4c337ef34','IN-1793224639622',8.69,12,418.95,4,1675.8],
 ['e54ada26-04c2-47f9-93ac-014599b1a965','IN-1793224693224',27.27,17,136,0,0],
 ['5948da28-eb23-43c1-b166-a78ac1c3b0c1','IN-1793224231206',8.34,10,177.45,2,354.9],
] as const)('uses the confirmed bottle basis consistently across live view, saved draft and export for %s',(uuid,supplyId,stock,par,price,quantity,amount)=>{
 expect(barUnitConfirmationTargets[uuid]).toEqual({supplyId,unit:'BOTTLE'});const {item,threshold}=fixture(uuid,stock,par);item.price=item.priceWithTaxes=price;
 const row=barOrderLines([item],[threshold],'LIVE',emptyBarOrderIndex())[0];expect(row).toMatchObject({purchaseUnit:'bottles',purchaseQuantity:quantity,purchaseAmount:amount,estimatedAmount:amount});
 const before=structuredClone(row),order={deliveryDate:'2026-11-17',status:'DRAFT',sourceAsOf:'2026-11-12T18:00:00Z',sourceFreshness:'LIVE',lines:[row]} as BarOrder;
 const exported=supplierOrderExport(order,'id:synthetic-supplier');expect(exported.text).toContain(`\t${quantity}\tbottles\t${price}\t${amount}`);
 const html=renderToStaticMarkup(<BarAlcoholDynamicCost items={[item]} thresholds={[threshold]} freshness="LIVE" truncated={false}/>);expect(html).toContain(`${quantity} bottles`);expect(html).not.toContain('Price unit unconfirmed');expect(row).toEqual(before);expect(row.presentation?.unit).toBe('MILLILITER');
});
it('formats a retained unconfirmed gap without changing its arithmetic, snapshot or export',()=>{
 const {item,threshold}=fixture('1a139bef-7b91-427f-b7d7-d8c4c337ef34',8.69,12);delete threshold.unitConfirmation;
 const row=barOrderLines([item],[threshold],'LIVE',emptyBarOrderIndex())[0],before=structuredClone(row),order={deliveryDate:'2026-11-17',status:'DRAFT',sourceAsOf:'2026-11-12T18:00:00Z',sourceFreshness:'LIVE',lines:[row]} as BarOrder;
 expect(row.quantity).toBe(12-8.69);const html=renderToStaticMarkup(<BarSupplierOrder order={order} received={{}} quantities={{}} setQuantity={()=>{}} disabled={false} canManage={true}/>);
 expect(html).toContain('Known PAR gap: 3.31 presentations');expect(html).not.toContain('3.3100000000000005');expect(row).toEqual(before);expect(row.purchaseUnit).toBeNull();
 expect(supplierOrderExport(order,'id:synthetic-supplier').text).toContain('Unconfirmed');
});
it('normalization, another MIN/PAR edit and history preserve the original unit attribution',()=>{const {threshold}=fixture(),state=normalizeBarInventoryStandard({published:{version:1,status:'PUBLISHED',thresholds:[threshold],createdAt:'old',updatedAt:'old'},draft:null,history:[]});expect(state.published?.thresholds[0].unitConfirmation).toEqual(threshold.unitConfirmation);const result=saveBarInventoryThreshold(state,{...threshold,ideal:5},'8335835769864192','Other editor','2026-11-13');expect(result.ok).toBe(true);if(result.ok){expect(result.state.published?.thresholds[0].unitConfirmation).toEqual(threshold.unitConfirmation);expect(result.state.history[0].thresholds[0]).toEqual(threshold);}});
it('renders explicit units, separate gap and whole suggested purchase while retaining unconfirmed-price warnings',()=>{const {item,threshold}=fixture(bottle,3.44,4,false);const html=renderToStaticMarkup(<BarAlcoholDynamicCost items={[item]} thresholds={[threshold]} freshness="LIVE" truncated={false}/>);expect(html).toContain('3.44 bottles');expect(html).toContain('4 bottles');expect(html).toContain('0.56 bottles');expect(html).toContain('1 bottles');expect(html).toContain('Price unit unconfirmed');expect(html).not.toContain('PHYSICAL COUNT REQUIRED');expect(html).not.toContain('3.44 presentations');});
it('read-only users get the same unit labels without confirmation controls',()=>{const {item,threshold}=fixture(),standard={state:{published:{version:1,thresholds:[threshold]}},sync:{status:'SYNCED'},permissions:{edit:false}} as any;const html=renderToStaticMarkup(<BarInventoryThresholdPanel items={[item as any]} standard={standard}/>);expect(html).toContain('bottles');expect(html).not.toContain('Save unit confirmation');});

it('keeps existing staff unit/cost controls available while numeric thresholds remain locked',()=>{const {item,threshold}=fixture(),standard={propertyId:'8335835769864192',state:{published:{version:1,thresholds:[threshold]}},sync:{status:'SYNCED'},permissions:{edit:true,thresholdEdit:false}} as any;const html=renderToStaticMarkup(<BarInventoryThresholdPanel items={[item as any]} standard={standard}/>);expect(html).toContain('Save unit confirmation');expect(html).toContain('price is per confirmed unit');expect(html).not.toContain('Unlock MIN/PAR');expect(html).not.toContain('type="number"');});
