import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {ArchivedParrotDay} from '@/server/parrot-history-read';
import {overnightSales} from '@/server/bar-overnight-sales';
import {parrotLiveScope} from '@/server/parrot-live-population';
import {closedNightSales} from '@/server/activity-night-sales';

const read=vi.hoisted(()=>vi.fn());
vi.mock('@/server/house-store',()=>({readSharedDocumentFieldsMany:read}));
const date='2026-12-31',next='2027-01-01';
const store='fff7b098-dea1-435b-9e98-0fbe4ca677df';
function archive(day=date,currencyCode='MXN',storeUuid=store):ArchivedParrotDay{
 const order=(uuid:string,time:string,total:number,status='FINISHED')=>({
  uuid,storeUuid,status,createdAt:day+'T'+time+'-06:00',finishedAt:day+'T'+time+'-06:00',total,totalPrice:total+5,totalDiscounts:5,
 });
 const orders=day===date?[
  order('private-previous-night','06:59:59',1600),order('private-open','07:00:00',10),
  order('private-before','19:29:59',300),order('private-first','19:30:00',42.5),
  order('private-cancelled','20:00:00',700,'CANCELLED'),order('private-last','20:59:59',77.5),
  order('private-end','21:00:00',500),
 ]:[
  order('private-midnight','00:00:00',100),order('private-late','06:59:59',20),
  order('private-next-night','07:00:00',3000),
 ];
 const items=orders.filter(o=>o.status==='FINISHED').map(o=>({
  uuid:o.uuid+'-item',orderUuid:o.uuid,itemStatus:'ACTIVE',quantity:1,currencyCode,total:o.total,
 }));
 const revenue=items.reduce((sum,item)=>sum+item.total,0),count=items.length;
 return {date:day,revenue,grossSales:revenue+5*count,discounts:5*count,orders:count,itemsSold:count,averageOrder:revenue/count,
  customers:count,orderRows:orders.length,itemRows:count,lastSyncAt:(day===date?next:'2027-01-02')+'T07:00:00Z',hourlyRevenue:[],revenueThrough:()=>revenue,
  itemDetail:{orders,items}};
}
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2027-01-03T18:00:00Z'));
 read.mockReset().mockResolvedValue(new Map());
});
afterEach(()=>vi.useRealTimers());

describe('Owner EOM · last service night of the month',()=>{
 it('includes 07:00 through 06:59 across the year boundary once, excluding cancelled checks',async()=>{
  const days=new Map([[date,archive()],[next,archive(next)]]);
  expect(await closedNightSales(days,[date,date],next)).toEqual(new Map([[date,1050]]));
  expect(await closedNightSales(days,[date],date)).toEqual(new Map());
  expect(read).not.toHaveBeenCalled();
 });
 it('allows the verified morning receipt only when the second archive is absent',async()=>{
  const receipt=overnightSales(next,next+'T08:00:00-06:00',archive(next).itemDetail!,true);
  read.mockResolvedValue(new Map([[parrotLiveScope(next),{state:{overnightSales:receipt}}]]));
  expect(await closedNightSales(new Map([[date,archive()]]),[date],next)).toEqual(new Map([[date,1050]]));
  expect(read).toHaveBeenCalledWith([parrotLiveScope(next)],['overnightSales']);
  const conflict={...archive(next),revenue:999999};
  expect(await closedNightSales(new Map([[date,archive()],[next,conflict]]),[date],next)).toEqual(new Map());
  expect(read).toHaveBeenCalledTimes(1);
 });
 it('withholds partial or conflicting records without turning them into zero',async()=>{
  const first=archive();
  for(const days of [new Map([[date,first]]),new Map([[date,{...first,orders:42}],[next,archive(next)]]),
    new Map([[date,first],[next,archive(next,'USD')]])]){
   expect(await closedNightSales(days,[date],next)).toEqual(new Map());
  }
 });
});
