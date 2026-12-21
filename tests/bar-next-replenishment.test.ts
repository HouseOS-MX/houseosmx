import {describe,it,vi,expect,beforeEach} from 'vitest';
import {readReplenishmentWeek} from '@/server/bar-replenishment';
import {savedReplacement} from '@/domain/bar-weekly-replacement';
const f=vi.hoisted(()=>({doc:vi.fn(),closed:vi.fn(),current:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:f.doc}));
vi.mock('@/server/bar-weekly-sales',()=>({savedServiceWeek:f.closed,currentServiceWeek:f.current}));
const property='8335835769864192',date='2026-12-22';
const sales={startDate:'2026-12-14',endDate:'2026-12-20',unmappedProducts:['Unmapped cocktail']};
const line={uuid:'abc',name:'Synthetic',purchaseQuantity:2,purchaseUnit:'boxes',purchaseAmount:450,soldUnits:25};
const state={id:date,deliveryDate:date,history:[{note:'private'}],sales,calculationBasis:'WEEKLY_SALES',lines:[line]};
const read=(local:string)=>readReplenishmentWeek(property,new Date(local+'-06:00'));
beforeEach(()=>{vi.clearAllMocks();f.doc.mockResolvedValue({state});f.closed.mockResolvedValue(sales);f.current.mockResolvedValue({products:[]})});
describe('Next replenishment uses the sales behind the next delivery',()=>{
 it.each(['2026-12-21T07:00','2026-12-21T21:15','2026-12-22T23:59'])('retains the saved weekly quantities at %s',async local=>{
  const result=await read(local);
  expect(f.doc).toHaveBeenCalledWith('bar-order:'+property+':'+date);
  expect(result).toMatchObject({...sales,deliveryDate:date,savedLines:[line]});
  expect(result).not.toHaveProperty('history');
  expect(savedReplacement(result)).toMatchObject({subtotal:450,unmatched:[{name:'Unmapped cocktail'}]});
  expect(f.current).not.toHaveBeenCalled();
 });
 it('uses the week that closed Sunday before the draft is available',async()=>{
  f.doc.mockResolvedValue(null);
  expect(await read('2026-12-21T07:01')).toMatchObject(sales);
  expect(f.closed).toHaveBeenCalledWith('2026-12-20',expect.any(Date));
 });
 it.each([['2026-12-21T06:59',date],['2026-12-23T00:00','2026-12-29']])('shows the running week at %s',async(local,deliveryDate)=>{
  expect(await read(local)).toMatchObject({deliveryDate});expect(f.current).toHaveBeenCalledOnce();expect(f.doc).not.toHaveBeenCalled();
 });
 it('never turns missing prices into zero or uses another delivery',async()=>{
  f.doc.mockResolvedValue({state:{...state,lines:[{...line,purchaseAmount:null}]}});
  expect(savedReplacement(await read('2026-12-21T12:00'))?.subtotal).toBeNull();
  f.doc.mockResolvedValue({state:{...state,deliveryDate:'2026-12-15'}});
  await expect(read('2026-12-21T12:00')).rejects.toThrow('dates');
 });
});
