import {describe,it,expect} from 'vitest';
import {alcoholParReplenishment,alcoholPurchaseRatio,unavailableAlcoholPurchases,type PurchasingFact,type AlcoholReplenishmentSupply} from '@/domain/bar-alcohol-purchasing';
import type {BarInventoryThreshold} from '@/domain/bar-inventory-standard';
const item:AlcoholReplenishmentSupply={uuid:'beer',name:'Beer',category:'Cerveza',currentCountPresentation:4,presentationName:null,presentationUnit:'UNIT',price:20,priceWithTaxes:23.2,lastCountDate:'2026-10-01'};
const threshold:BarInventoryThreshold={supplyUuid:'beer',supplyId:'canonical',name:'Beer',unitLabel:'UNIT',minimum:2,ideal:10,updatedAt:'2026-10-01'};
const position=(patch:Partial<AlcoholReplenishmentSupply>={},target:Partial<BarInventoryThreshold>={})=>alcoholParReplenishment([{...item,...patch}],[{...threshold,...target}],'LIVE');
const fact=(source:PurchasingFact['source'],amount:number):PurchasingFact=>({source,amount,period:'2026-10',status:'COMPLETE',reason:'Trusted canonical source'});
describe('A6 dynamic alcohol purchasing truth',()=>{
 it('Monday replenishment uses saved PAR minus usable current presentation stock and the same canonical presentation cost',()=>expect(position()).toMatchObject({status:'COMPLETE',total:139.2,rows:[{quantity:6,unitCost:23.2,estimatedAmount:139.2}]}));
 it('never orders below zero, including an explicit zero PAR',()=>{expect(position({currentCountPresentation:12}).rows[0].quantity).toBe(0);expect(position({}, {ideal:0}).total).toBe(0);});
 it('PAR is the primary target even when current stock remains above MIN',()=>expect(position({currentCountPresentation:5}).rows[0].quantity).toBe(5));
 it('falls back only to canonical price when tax-inclusive price is absent',()=>expect(position({priceWithTaxes:null}).total).toBe(120));
 it('does not match an unrelated supply by identical name or invent a PAR',()=>expect(alcoholParReplenishment([item],[{...threshold,supplyUuid:'other'}],'LIVE')).toMatchObject({total:null,rows:[{quantity:null,reason:'PAR not defined'}]}));
 it.each([{lastCountDate:null},{currentCountPresentation:-1},{currentCountPresentation:NaN},{presentationUnit:'MILLILITER'}])('keeps unusable stock or mismatched presentation unavailable %j',patch=>expect(position(patch).total).toBeNull());
 it('does not turn missing costs into zero or guess pack sizes',()=>{expect(position({price:null,priceWithTaxes:null})).toMatchObject({total:null,rows:[{quantity:6,estimatedAmount:null}]});expect(position({currentCountPresentation:4.25}).rows[0].quantity).toBe(5.75);});
 it('a non-alcohol mixer is excluded, without editing stock/MIN/PAR',()=>{const items=[item,{...item,uuid:'mixer',category:'Mixer'}],targets=[threshold],before=structuredClone({items,targets});expect(alcoholParReplenishment(items,targets,'LIVE').rows).toHaveLength(1);expect({items,targets}).toEqual(before);});
 it('only a clearly labelled known subtotal survives incomplete rows or truncation',()=>{const result=alcoholParReplenishment([item,{...item,uuid:'missing'}],[threshold],'LIVE');expect(result).toMatchObject({status:'PARTIAL',total:null,knownSubtotal:139.2});expect(alcoholParReplenishment([item],[threshold],'LIVE',true).total).toBeNull();});
 it('stale or unavailable source cannot be described as a current order estimate',()=>{expect(alcoholParReplenishment([item],[threshold],'STALE').total).toBeNull();expect(alcoholParReplenishment([item],[threshold],'UNAVAILABLE').total).toBeNull();});
 it('missing purchase ledger remains unavailable, never inferred from payment, depletion or sales',()=>expect(unavailableAlcoholPurchases('2026-10')).toMatchObject({amount:null,status:'UNAVAILABLE',source:'NONE'}));
 it('ratio is actual purchasing divided by matching-period complete canonical Bar sales',()=>expect(alcoholPurchaseRatio(fact('PARROT_PURCHASES',62000),fact('PARROT_SALES',250000))).toBe(24.8));
 it('no purchasing/payment-source mixture or false complete ratio is allowed',()=>{
  expect(alcoholPurchaseRatio(unavailableAlcoholPurchases('2026-10'),fact('PARROT_SALES',250000))).toBeNull();
  expect(alcoholPurchaseRatio(fact('PARROT_SALES',62000),fact('PARROT_SALES',250000))).toBeNull();
  expect(alcoholPurchaseRatio({...fact('PARROT_PURCHASES',62000),status:'PARTIAL'},fact('PARROT_SALES',250000))).toBeNull();
  expect(alcoholPurchaseRatio(fact('PARROT_PURCHASES',62000),{...fact('PARROT_SALES',250000),period:'2026-11'})).toBeNull();
  expect(alcoholPurchaseRatio(fact('PARROT_PURCHASES',62000),fact('PARROT_SALES',0))).toBeNull();
 });
});
