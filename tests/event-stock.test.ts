import {describe,expect,it} from 'vitest';
import {eventStockGoal,forecastStock} from '@/domain/event-stock';
import type {BarSalesContext,BarSupply,ParrotRecipe} from '@/domain/bar-replenishment';
import type {EventSuccessMeasure} from '@/domain/tools';

const spirit:BarSupply={name:'House spirit',uuid:'one',supplyId:'S1',category:'Rum',presentationName:'Bottle',presentationUnit:'UNIT',recipeUnit:'MILLILITER',presentationToRecipeMultiplier:750,currentCountPresentation:1,stockConfirmed:true,price:null,priceWithTaxes:null,lastCountDate:null};
const sales:BarSalesContext={startDate:'2026-12-21',endDate:'2026-12-27',confirmedDays:8,requiredDays:8,units:20,asOf:null,warning:'',products:['Mix A','Mix B'].map(name=>({name,category:'Cocktails',quantity:10}))};
const recipes:ParrotRecipe[]=sales.products!.map(({name,category})=>({name,category,from:'2026-12-01',ingredients:[{uuid:'one',supplyId:'S1',amount:40,unit:'MILLILITER'}]}));
const inventory={items:[spirit],current:true,asOf:'2026-12-30T00:00:00Z'},week={sales,net:1000};
describe('event supply check',()=>{
 it('uses the single saved whole-night override and avoids double counting',()=>{
  const measure:EventSuccessMeasure={id:'n',metric:'eventRevenue',name:'Night',explanation:'Net sales',unit:'MXN',measurementScope:'FULL_NIGHT_BAR',numerator:'FULL_NIGHT_BAR_REVENUE',target:123000};
  const day='2026-12-31';
  expect(eventStockGoal(day,[])).toBe(24000);
  expect(eventStockGoal(day,[measure,measure])).toBe(123000);
  expect(eventStockGoal(day,[measure,{...measure,target:456}])).toBeNull();
 });
 it('combines pours before counting bottles even without PAR and reports short units',()=>{
  const result=forecastStock(1000,week,inventory,recipes,[]);
  expect(result).toMatchObject({gaps:1,partial:false,unknown:[],lines:[{onHand:1,shortage:1}]});
  expect(forecastStock(500,week,inventory,recipes,[])).toMatchObject({gaps:0,partial:false});
 });
 it('isolates missing and conflicting recipes instead of guessing',()=>{
  expect(forecastStock(1050,week,inventory,[...recipes,recipes[1]],[])).toMatchObject({partial:true,unknown:[{name:'Mix B',servings:11}]});
  expect(forecastStock(1000,week,inventory,[],[])).toMatchObject({partial:true,lines:[]});
 });
 it('distinguishes no stock from unconfirmed stock and incomplete sales',()=>{
  expect(forecastStock(1000,week,{...inventory,items:[{...spirit,stockConfirmed:false}]},recipes,[])).toMatchObject({partial:true,lines:[{shortage:null}]});
  expect(forecastStock(1000,week,{...inventory,current:false},recipes,[])).toMatchObject({partial:true});
  expect(forecastStock(1000,{...week,net:null},inventory,recipes,[])).toHaveProperty('error');
  expect(forecastStock(null,week,inventory,recipes,[])).toHaveProperty('error');
 });
});
