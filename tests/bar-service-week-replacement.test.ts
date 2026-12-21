import {describe,expect,it,vi} from 'vitest';
import {weeklyReplacement} from '@/domain/bar-weekly-replacement';
import {serviceProductParts} from '@/server/bar-service-products';
import {operatingDateFor} from '@/domain/operating-day';
import {closedServiceComparison,savedServiceWeek} from '@/server/bar-weekly-sales';
import type {BarSalesContext} from '@/domain/bar-replenishment';
const f=vi.hoisted(()=>({archives:vi.fn(),doc:vi.fn()}));
vi.mock('@/server/parrot-history-read',()=>({getArchivedParrotDays:f.archives}));
vi.mock('@/server/house-store',()=>({getSharedDocument:f.doc}));
const uuid='68946f30-c548-40f8-b9b4-e7f740730be4',supplyId='IN-1788282289422';
const item={uuid,supplyId,category:'Beer',name:'Cerveza Corona',presentationUnit:'UNIT',presentationName:null,recipeUnit:'UNIT',presentationToRecipeMultiplier:24,currentCountPresentation:0,price:240,priceWithTaxes:240,lastCountDate:null};
const threshold={supplyUuid:uuid,supplyId,unitLabel:'UNIT',ideal:151,minimum:8,name:item.name,updatedAt:'2026-12-01',unitConfirmation:{unit:'BOX' as const,confirmedAt:'2026-12-01',actor:{actorUserId:'tester',actorName:'Tester',actorRole:'Bar',actorUserCode:'T'},rawPresentationName:null,rawPresentationUnit:'UNIT',pricePerUnitConfirmed:true}};
const sales:BarSalesContext={startDate:'2026-12-07',endDate:'2026-12-08',confirmedDays:2,requiredDays:2,asOf:null,warning:'',units:32,products:[{name:'Corona',category:'Beer-wine',quantity:25},{name:'Mezcalita',category:'Cocktails',quantity:7}]};
const day=(date:string,early:number,late:number)=>{
 const orders=[1,8].map((h,i)=>({uuid:'row'+i,createdAt:date+'T'+(h===1?'01':'08')+':00:00-06:00',total:100,status:'FINISHED',storeUuid:'fff7b098-dea1-435b-9e98-0fbe4ca677df'}));
 return {orders,items:[early,late].map((n,i)=>({itemName:'Corona',categoryName:'Beer-wine',quantity:n,currencyCode:'MXN',itemStatus:'ACTIVE',orderUuid:'row'+i}))};
};
describe('weekly replenishment',()=>{
 it('buys whole boxes from sales independent of inventory and reports missing recipes',()=>{
  const result=weeklyReplacement([item],[threshold],sales);
  expect(result.lines[0]).toMatchObject({soldUnits:25,purchaseQuantity:2,purchaseAmount:480});
  expect(result.unmatched).toEqual([sales.products![1]]);
  expect(weeklyReplacement([{...item,currentCountPresentation:200}],[threshold],sales)).toMatchObject({subtotal:480});
 });
 it('never counts ambiguous sales or an unconfirmed conversion as an order',()=>{
  expect(weeklyReplacement([item,item],[threshold],sales).subtotal).toBeNull();
  expect(weeklyReplacement([{...item,presentationToRecipeMultiplier:null}],[threshold],sales).lines[0].purchaseQuantity).toBeNull();
 });
 it('starts on Monday morning and counts each finished sale once',async()=>{
  const monday='2026-12-07',tuesday='2026-12-08',detail=day(monday,4,10);
  expect(operatingDateFor(new Date(monday+'T06:59:59-06:00'))).toBe('2026-12-06');
  f.archives.mockResolvedValue(new Map([[monday,{lastSyncAt:tuesday+'T08:00:00Z',itemDetail:detail}]]));
  f.doc.mockResolvedValue({state:{coordinatedVersion:1,propertyId:'8335835769864192',date:tuesday,coverage:{itemsComplete:true,truncated:false},asOf:tuesday+'T16:00:00Z',serviceProducts:serviceProductParts(tuesday,day(tuesday,3,7))}});
  expect(await savedServiceWeek(tuesday,new Date(tuesday+'T17:00:00Z'))).toMatchObject({units:20,missingDates:[]});
  f.doc.mockResolvedValue(null);
  expect(await savedServiceWeek(tuesday,new Date(tuesday+'T17:00:00Z'))).toMatchObject({units:10,missingDates:[tuesday]});
 });
});
it('closes the preceding week with Monday overnight sales and excludes Monday daytime',async()=>{
 const monday='2026-12-07',sunday='2026-12-06';
 const days=Array.from({length:7},(_,i)=>{
  const date=new Date(Date.parse('2026-11-30T12:00Z')+86400000*i).toISOString().slice(0,10);
  return [date,{lastSyncAt:monday+'T12:00Z',itemDetail:day(date,2,10)}] as const;
 });
 f.archives.mockResolvedValue(new Map(days));
 const through=monday+'T07:01:00-06:00';
 const part={coordinatedVersion:1,propertyId:'8335835769864192',date:monday,asOf:through,coverage:{itemsComplete:true,truncated:false},serviceProducts:serviceProductParts(monday,day(monday,3,200))};
 f.doc.mockResolvedValue({state:{...part,overnightSales:{version:1,date:monday,through,hours:Array.from({length:7},()=>({net:0,checks:0,positiveChecks:0,zeroChecks:0}))}}});vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(through));
 try{
  expect(await savedServiceWeek(sunday,new Date(through))).toMatchObject({units:85,missingDates:[]});
  const checked=await closedServiceComparison(sunday,new Date(through));
  expect(checked.net).toBe(1300);
  expect(checked.sales).not.toHaveProperty('net');
  f.doc.mockResolvedValue({state:part});
  expect(await savedServiceWeek(sunday,new Date(through))).toMatchObject({units:82,missingDates:[monday]});
 }finally{vi.useRealTimers();}
});
