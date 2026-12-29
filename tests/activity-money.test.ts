import {expect,it} from 'vitest';
import {activityMoney} from '@/domain/activity-money';
import {eventPerformanceRows} from '@/domain/event-performance';
import type {CalendarEvent,EventActualFact,EventPerformance,EventPlan,EventSuccessMeasure} from '@/domain/tools';

const event:CalendarEvent={id:'a',title:'Karaoke',type:'ACTIVITY',status:'PUBLISHED',date:'2026-12-29',
  start:'20:00',end:'23:00',owner:'Activities',location:'Bar',guestFacing:true};
const plan=(performance:EventPerformance,eventId='a'):EventPlan=>({
  id:'plan-'+eventId,eventId,status:'PUBLISHED',performance,intention:'',guestPromise:'',dependencies:[],
  contingencies:[],contentCapture:[],closeConditions:[],notes:'Private notes',
});
const fact:EventActualFact={value:1200,verification:'VERIFIED_MANUAL',source:'Event receipts',
  actor:'Private name',recordedAt:'2026-12-29T22:00:00Z'};

it('uses only the selected occurrence and subtracts commission once from general event income',()=>{
  const selected=plan({eventRevenue:1000.20,commissionAmount:100.14,spotsSold:20,ticketPrice:120,
    facts:{EVENT_ATTRIBUTED_BAR_REVENUE:fact,FULL_NIGHT_BAR_REVENUE:{...fact,value:40000}}});
  const rows=[plan({eventRevenue:8000,commissionAmount:500},'another'),selected];
  const result=activityMoney(event,rows);
  expect(result).toEqual({status:'RECORDED',eventRevenue:1000.20,commissionAmount:100.14,netAfterCommission:900.06,
    eventBarRevenue:1200,barSalesBasis:null,ticketPrice:120,spotsSold:20,totalRevenue:null,actualCosts:null,profit:null,profitBasis:null});
  expect(result.netAfterCommission).toBe(eventPerformanceRows([event],rows)[0].netRevenue);
  expect(JSON.stringify(result)).not.toContain('Private');
});

it('preserves zero, negative net and missing amounts independently',()=>{
  const zero=activityMoney(event,[plan({eventRevenue:0,commissionAmount:0,ticketPrice:0,spotsSold:0,
    facts:{EVENT_ATTRIBUTED_BAR_REVENUE:{...fact,value:0,revenueSalesBasis:'NET_FINISHED_ORDER_SALES'}}})]);
  expect(zero).toMatchObject({status:'RECORDED',eventRevenue:0,commissionAmount:0,netAfterCommission:0,eventBarRevenue:0,
    barSalesBasis:'NET_FINISHED_ORDER_SALES',ticketPrice:0,spotsSold:0,profit:null,actualCosts:null});
  expect(activityMoney(event,[plan({eventRevenue:0,commissionAmount:10})]).netAfterCommission).toBe(-10);
  expect(activityMoney(event,[plan({eventRevenue:75})])).toMatchObject({commissionAmount:null,netAfterCommission:null});
});

it('does not convert tickets, planning targets, a full night or free text into actual income, costs or profit',()=>{
  const row=plan({spotsSold:10,ticketPrice:300,commissionAmount:150,notes:'Costs 2000',facts:{FULL_NIGHT_BAR_REVENUE:fact}});
  row.successMeasures=[{id:'m',name:'Total cost',metric:'manual',target:5000,actual:2500,unit:'MXN',explanation:''}];
  row.closeoutCompletedAt='2026-12-30T06:00:00Z';
  expect(activityMoney(event,[row])).toMatchObject({eventBarRevenue:null,eventRevenue:null,commissionAmount:150,
    netAfterCommission:null,actualCosts:null,profit:null});
});

it('requires valid attribution and retains the actual sales basis',()=>{
  const calculate=(patch:Partial<EventActualFact>)=>activityMoney(event,[plan({facts:{
    EVENT_ATTRIBUTED_BAR_REVENUE:{...fact,revenueSalesBasis:'GROSS_BEFORE_DISCOUNTS',...patch},
  }})]);
  for(const patch of [{actor:''},{source:' '},{verification:'UNKNOWN' as const},{recordedAt:'bogus'},{value:-1}]){
    expect(calculate(patch)).toMatchObject({eventBarRevenue:null,barSalesBasis:null,status:'NO_RESULTS'});
  }
  expect(calculate({verification:'VERIFIED_SOURCE',actor:undefined})).toMatchObject({
    eventBarRevenue:1200,barSalesBasis:'GROSS_BEFORE_DISCOUNTS',netAfterCommission:null});
});

it('reports ambiguous plan identities and ignores ineligible or malformed values',()=>{
  const a=plan({eventRevenue:100}),other=plan({eventRevenue:400},'b');
  expect(activityMoney(event,[a,{...a,id:'other'}]).status).toBe('AMBIGUOUS');
  expect(activityMoney(event,[a,{...other,id:a.id}]).status).toBe('AMBIGUOUS');
  expect(activityMoney(event,[other]).status).toBe('NO_RESULTS');
  expect(activityMoney({...event,status:'ARCHIVED'},[a]).eventRevenue).toBeNull();
  expect(activityMoney(event,[{...a,status:'ARCHIVED'}]).eventRevenue).toBeNull();
  expect(activityMoney(event,[plan({eventRevenue:Infinity,ticketPrice:10.123,spotsSold:1.5,commissionAmount:-1})]).status).toBe('NO_RESULTS');
});

const result=(name:string,actual:number):EventSuccessMeasure=>({
  id:'measure-'+name,name,metric:'manual',measurementScope:'OCCURRENCE',unit:'MXN',target:10000,actual,
  actualSource:'Event Command manual entry',actualActor:'Private lead',actualVerification:'VERIFIED_MANUAL',
  actualRecordedAt:'2026-12-30T06:00:00.000Z',explanation:'Private notes',
});
const revenue=result('Total event revenue',1000.20);
const costs=result('Total event costs',1100.35);
const profit=result('Event profit',-100.15);
const calculate=(...successMeasures:EventSuccessMeasure[])=>activityMoney(event,[{...plan({}),performance:undefined,successMeasures}]);

it('uses verified occurrence totals including a loss, independently of legacy fields, tickets, commission and attributed Bar sales',()=>{
  const row=plan({eventRevenue:500,commissionAmount:80,spotsSold:42,ticketPrice:10,facts:{EVENT_ATTRIBUTED_BAR_REVENUE:fact}});
  row.successMeasures=[revenue,costs];
  const result=activityMoney(event,[row]);
  expect(result).toMatchObject({status:'RECORDED',totalRevenue:1000.2,actualCosts:1100.35,
    profit:-100.15,profitBasis:'CALCULATED',netAfterCommission:420,eventBarRevenue:1200});
  expect(JSON.stringify(result)).not.toContain('Private');
});

it('accepts a verified standalone profit and explicit zero without assuming costs or income',()=>{
  expect(calculate(profit)).toMatchObject({profit:-100.15,profitBasis:'RECORDED',totalRevenue:null,actualCosts:null});
  expect(calculate(revenue,costs,profit)).toMatchObject({profit:-100.15,profitBasis:'RECORDED'});
  expect(calculate({...profit,actual:0})).toMatchObject({status:'RECORDED',profit:0,profitBasis:'RECORDED'});
  expect(calculate({...revenue,actual:0},{...costs,actual:0})).toMatchObject({profit:0,profitBasis:'CALCULATED'});
  expect(calculate(revenue)).toMatchObject({totalRevenue:1000.2,actualCosts:null,profit:null,profitBasis:null});
  expect(calculate(costs)).toMatchObject({totalRevenue:null,actualCosts:1100.35,profit:null,profitBasis:null});
});

it('never accepts fuzzy names, targets, non-MXN or mixed definitions, unverified amounts or incomplete provenance',()=>{
  for(const patch of [
    {name:'Estimated total event costs'},{name:'Event costs'},{actual:undefined},{actual:-1},{actual:0.005},
    {metric:undefined},{metric:'eventRevenue' as const},{unit:'USD'},{measurementScope:undefined},
    {measurementScope:'FULL_NIGHT_BAR' as const},{numerator:'EVENT_ATTRIBUTED_BAR_REVENUE' as const},
    {actualVerification:'UNKNOWN' as const},{actualSource:' '},{actualRecordedAt:'yesterday'},{actualRecordedAt:'2026-02-31T08:00:00Z'},{actualActor:''},
  ]){
    expect(calculate(revenue,{...costs,...patch})).toMatchObject({profit:null,actualCosts:null});
  }
});

it('suppresses profit when measurements disagree, identifiers are duplicated or an inclusive cost is below commission',()=>{
  for(const rows of [
    [revenue,costs,{...profit,actual:50}],[revenue,costs,{...costs,name:' TOTAL EVENT COSTS ',id:'duplicate'}],
    [revenue,{...costs,id:revenue.id}],[revenue,{...profit,actual:1200}],
  ])expect(calculate(...rows)).toMatchObject({status:'AMBIGUOUS',profit:null,profitBasis:null});
  const row=plan({commissionAmount:1200});
  row.successMeasures=[revenue,costs];
  expect(activityMoney(event,[row])).toMatchObject({status:'AMBIGUOUS',profit:null,profitBasis:null});
});
