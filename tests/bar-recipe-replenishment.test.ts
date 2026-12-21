import {it,expect,describe} from 'vitest';
import {attachRecipes,compareWeeklyStock,weeklyReplacement} from '@/domain/bar-weekly-replacement';
import {emptyBarOrderIndex,type BarSupply,type BarSalesContext,type ParrotRecipe} from '@/domain/bar-replenishment';

const supply:BarSupply={name:'House spirit',category:'Mezcal',uuid:'one',supplyId:'S1',stockConfirmed:true,recipeUnit:'MILLILITER',presentationName:'bottle',presentationUnit:'MILLILITER',presentationToRecipeMultiplier:700,currentCountPresentation:5.13,lastCountDate:null,price:415,priceWithTaxes:415};
const mixer={...supply,uuid:'two',supplyId:'S2',category:'Syrup',name:'House syrup',presentationToRecipeMultiplier:1000,priceWithTaxes:100};
const supplies=[supply,mixer];
const thresholds=supplies.map(s=>({name:s.name,supplyUuid:s.uuid,supplyId:s.supplyId!,minimum:3,ideal:8,unitLabel:'bottle',updatedAt:'2026-01-01'}));
const sales:BarSalesContext={startDate:'2026-01-05',endDate:'2026-01-11',confirmedDays:8,requiredDays:8,units:41,asOf:null,warning:'',products:[
 {name:'Spirit',category:'Shots',quantity:38},{name:'Cocktail',category:'Drinks',quantity:2},{name:'Spirit',category:'Other',quantity:1}]};
const ingredient={uuid:'one',supplyId:'S1',unit:'MILLILITER',amount:60};
const recipes:ParrotRecipe[]=[{name:'Spirit',category:'Shots',from:sales.startDate,ingredients:[ingredient]},
 {name:'Cocktail',category:'Drinks',from:sales.startDate,ingredients:[ingredient,{uuid:'two',supplyId:'S2',unit:'MILLILITER',amount:20}]}];
const run=(book=recipes)=>weeklyReplacement(supplies,thresholds,attachRecipes(sales,book));
describe('Bar sales and inventory comparison',()=>{
 it('combines multiple products before rounding once and includes mixers',()=>{
  const result=run();
  expect(result.lines).toMatchObject([{soldUnits:2400,purchaseQuantity:4,purchaseAmount:1660},{soldUnits:40,purchaseQuantity:1,purchaseAmount:100}]);
  expect(result.subtotal).toBe(1760);
  expect(result.unmatched).toEqual([sales.products![2]]);
  expect(sales).not.toHaveProperty('recipes');
 });
 it('shows all PAR gaps independently from usage and historic outstanding quantities',()=>{
  const index=emptyBarOrderIndex();
  index.open=[{id:'prev',deliveryDate:'2025-12-30',lines:[{uuid:'one',unit:'bottle',quantity:6,received:1}]}];
  expect(compareWeeklyStock(supplies,thresholds,index,run([recipes[0]]).lines,true)).toMatchObject([
   {gap:3,saved:{soldUnits:2280,purchaseQuantity:4},row:{outstanding:5},warning:'Check outstanding order'},
   {gap:3,saved:undefined,warning:'Count required'}]);
  expect(compareWeeklyStock([supply],thresholds,index,[],false)[0].warning).toBe('Last reading only');
  expect(compareWeeklyStock([{...supply,stockConfirmed:false}],thresholds,index,[],true)[0].gap).toBeNull();
 });
 it('rejects duplicate or partially invalid recipes and future changes',()=>{
  for(const book of [[recipes[0],recipes[0]],[{...recipes[0],from:'2026-01-06'}],[{...recipes[0],ingredients:[ingredient,ingredient]}]]){
   expect(run(book).lines).toEqual([]);
  }
 });
 it.each([{supplyId:'mismatch'},{uuid:'other'},{unit:'UNIT'},{amount:-1},{amount:NaN},{amount:0}])('fails closed on a changed or invalid ingredient %o',patch=>{
  const result=run([{...recipes[1],ingredients:[{...ingredient,...patch},recipes[1].ingredients[1]]}]);
  expect(result.lines).toEqual([]);expect(result.subtotal).toBeNull();
 });
});
