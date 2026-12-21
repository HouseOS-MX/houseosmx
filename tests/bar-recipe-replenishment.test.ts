import {serviceProductParts} from '@/server/bar-service-products';
import {it,expect,describe} from 'vitest';
import {parSalesCheck,attachRecipes,compareWeeklyStock,weeklyReplacement} from '@/domain/bar-weekly-replacement';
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
 it('uses the specific shot choice once per parent unit, never an old generic pour for another week',()=>{
  const option={name:'Vodka 60mL',sku:'AR-1747773232817'};
  const order={uuid:'abc',createdAt:'2026-01-05T19:00:00-06:00',total:100,status:'FINISHED',storeUuid:'fff7b098-dea1-435b-9e98-0fbe4ca677df'};
  const addon={sku:option.sku,itemName:option.name,itemStatus:'ACTIVE',quantity:1};
  const item={itemName:'Shots 60mL',categoryName:'Shots',quantity:2,currencyCode:'MXN',itemStatus:'ACTIVE',orderUuid:'abc'};
  const products=serviceProductParts('2026-01-05',{orders:[order],items:[
   {...item,addons:[addon]},{...item,addons:[{...addon,itemStatus:'CANCELLED'}]},
   {...item,addons:[{...addon,sku:'changed'}]},{...item,addons:[addon,addon]}
  ]})!.late;
  expect(products).toHaveLength(3);
  const old={...recipes[0],name:item.itemName,from:'2025-12-29',through:'2026-01-04'};
  const next=attachRecipes({...sales,products},[old]);
  expect(next.recipes).toHaveLength(1);
  const stock={...supply,uuid:'5948da28-eb23-43c1-b166-a78ac1c3b0c1',supplyId:'IN-1793224231206'};
  expect(weeklyReplacement([stock],[],next).lines).toMatchObject([{soldUnits:120}]);
  expect(weeklyReplacement([stock],[],next).unmatched).toHaveLength(2);
  expect(weeklyReplacement([{...stock,supplyId:'different'}],[],next).lines).toHaveLength(0);
 });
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

it('separates the money alert from drink mapping and refuses incomplete or zero denominators',()=>{
 const full={...sales,closedNet:1000,unmappedProducts:['Unlinked']};
 expect(parSalesCheck(300,full)).toEqual({percent:30,above:false});
 expect(parSalesCheck(300.01,full)?.above).toBe(true);
 expect(parSalesCheck(null,full)).toBeNull();
 for(const patch of [{closedNet:0},{closedNet:null},{missingDates:['2026-01-05']},{confirmedDays:7}])
  expect(parSalesCheck(150,{...full,...patch})).toBeNull();
});
