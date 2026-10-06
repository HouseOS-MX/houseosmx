import {describe,it,expect} from 'vitest';
import {applyPaymentAction,applyPaymentBudgetAction} from '@/server/payment-action';
import {paymentBudgetPosition,monthlyBudgetPosition,defaultAllocationMonth,type PaymentBucket} from '@/domain/payment-budget';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import type {AccessProfile} from '@/config/access/permissions';
import type {PaymentRecord} from '@/domain/types';
const propertyId='8335835769864192',period='2026-10',category=expenseTaxonomy[0],barCategory=expenseTaxonomy.find(c=>c.level3==='DJ')!;
const profile:AccessProfile={id:'actor',label:'Manager with ALL',mode:'USER',properties:[propertyId],permissions:'ALL'};
const owner={propertyId,isOwner:true},manager={propertyId,isOwner:false};
const row=(id='request',bucket:PaymentBucket='HOSTEL_OPERATING',amount=23000):PaymentRecord=>({id,propertyId,budgetControlVersion:2,budgetBucket:bucket,allocationMonth:period,category:bucket==='BAR_FIXED'?barCategory:category,amount,owner:'Requester',vendor:'Payee',purpose:'Expense',due:'2026-10-20',status:'REVIEWED',requester:{id:'requester',name:'Requester'}});
const budget=(bucket:'HOSTEL_OPERATING'|'BAR_FIXED',amount=300000)=>({id:bucket,propertyId,period,bucket,amount,revision:1,history:[]});
const approved=(id:string,bucket:PaymentBucket,amount:number,status:PaymentRecord['status']='APPROVED')=>{const p=row(id,bucket,amount);return {...p,status,approval:{actor:{id:'actor',name:'Actor'},at:'2026-10-01',policyVersion:'monthly-v2',position:paymentBudgetPosition([], [budget('HOSTEL_OPERATING'),budget('BAR_FIXED')],p,propertyId,period,propertyId)}};};
const act=(p:PaymentRecord,body:Record<string,unknown>,isOwner=false,others:PaymentRecord[]=[])=>applyPaymentAction({payments:[p,...others],paymentBudgets:[budget('HOSTEL_OPERATING'),budget('BAR_FIXED')]},{paymentId:p.id,expectedStatus:p.status,...body},profile,'Actor','actor',{propertyId,isOwner});
describe('A6 approved two-budget monthly model',()=>{
 it.each(['HOSTEL_OPERATING','BAR_FIXED'] as const)('Owner establishes only the %s monthly budget with before/after history',bucket=>{
  const command={action:'SET_BUDGET',period,bucket,amount:50000,reason:'Approved policy'},state={payments:[]};
  expect(()=>applyPaymentBudgetAction(state,command,profile,'Manager','actor',manager)).toThrow(/authority/);
  const first=applyPaymentBudgetAction(state,command,profile,'Owner','actor',owner),second=applyPaymentBudgetAction(first.state,{...command,amount:60000,reason:'Revised policy'},profile,'Owner','actor',owner);
  expect(second.budget).toMatchObject({bucket,period,amount:60000,revision:2});expect(second.budget.history[1]).toMatchObject({beforeAmount:50000,amount:60000,actor:{id:'actor'},reason:'Revised policy'});
 });
 it.each(['BAR_ALCOHOL_DYNAMIC','OUTSIDE_NORMAL','Electricity'])('does not create a third fixed/category budget for %s',bucket=>expect(()=>applyPaymentBudgetAction({payments:[]},{action:'SET_BUDGET',period,bucket,amount:50000,reason:'Unsupported'},profile,'Owner','actor',owner)).toThrow());
 it.each(['budgetBucket','bucket','allocationMonth','period','exceptionConfirmed'])('requester cannot choose review field %s',field=>expect(()=>applyPaymentAction({payments:[]},{action:'CREATE',vendor:'Payee',amount:10,due:'2026-10-20',purpose:'Request',[field]:'injected'},profile,'A')).toThrow(/Unsupported/));
 it('review explicitly assigns bucket and taxonomy, defaults month from due date, and can revise it before approval',()=>{
  const p={...row(),budgetBucket:undefined,allocationMonth:undefined,category:undefined};
  expect(defaultAllocationMonth(p)).toBe('2026-10');
  const first=act(p,{action:'CLASSIFY',category,bucket:'HOSTEL_OPERATING'}).payment;
  expect(first).toMatchObject({category,budgetBucket:'HOSTEL_OPERATING',allocationMonth:'2026-10',status:'REVIEWED',requester:{id:'requester',name:'Requester'}});
  const second=act(first,{action:'CLASSIFY',category,bucket:'BAR_FIXED',period:'2026-11'}).payment;
  expect(second).toMatchObject({budgetBucket:'BAR_FIXED',allocationMonth:'2026-11'});expect(second.history?.at(-1)).toMatchObject({budgetBucket:'BAR_FIXED',allocationMonth:'2026-11',actor:{id:'actor'}});
 });
 it('classification without an explicit bucket cannot be approved',()=>expect(()=>act({...row(),budgetBucket:undefined},{action:'APPROVE',period})).toThrow(/budget bucket/));
 it('Hostel budget combines categories, never requires category limits, and projects the approved business example',()=>{
  const paid={...approved('paid','HOSTEL_OPERATING',185000,'PAID'),paidAmount:185000},commit=approved('commit','HOSTEL_OPERATING',40000);
  const position=paymentBudgetPosition([paid,{...commit,category:expenseTaxonomy[1]},approved('bar','BAR_FIXED',30000)], [budget('HOSTEL_OPERATING')],row(),propertyId,period,propertyId);
  expect(position).toMatchObject({actual:185000,committed:40000,request:23000,projected:248000,remainingAfter:52000,result:'WITHIN_BUDGET'});
 });
 it('Bar Fixed projects independently and excludes dynamic alcohol purchases',()=>{
  const alcohol=approved('beer','BAR_ALCOHOL_DYNAMIC',62000,'PAID'),bar=approved('bar','BAR_FIXED',30000);
  expect(paymentBudgetPosition([alcohol,bar,approved('hostel','HOSTEL_OPERATING',100000)],[budget('BAR_FIXED',50000)],row('request','BAR_FIXED',1000),propertyId,period,propertyId)).toMatchObject({actual:0,committed:30000,projected:31000,remainingAfter:19000});
 });
 it('dynamic alcohol uses normal permitted approval without pretending a fixed budget exists',()=>{
  const p={...row('beer','BAR_ALCOHOL_DYNAMIC',100),category:expenseTaxonomy.find(c=>c.level3==='Beer')!},result=act(p,{action:'APPROVE',period});
  expect(result.payment).toMatchObject({status:'APPROVED',approval:{position:{result:'DYNAMIC_COST',budget:null,bucket:'BAR_ALCOHOL_DYNAMIC'}}});expect(result.payment.approval?.exception).toBeUndefined();
 });
 it('alcohol cannot be smuggled into Bar Fixed; CAPEX stays outside operating budgets and needs Owner exception',()=>{
  expect(()=>act(row(),{action:'CLASSIFY',category:expenseTaxonomy.find(c=>c.level3==='Beer'),bucket:'BAR_FIXED',period})).toThrow(/Alcohol/);
  const capex=expenseTaxonomy.find(c=>c.level1==='Capital Expenditures')!;
  expect(()=>act(row(),{action:'CLASSIFY',category:capex,bucket:'HOSTEL_OPERATING',period})).toThrow(/CAPEX/);
  const p={...row('capex','OUTSIDE_NORMAL'),category:capex};expect(()=>act(p,{action:'APPROVE',period,exceptionConfirmed:true,exceptionReason:'Approved renovation'})).toThrow(/Owner/);
  expect(act(p,{action:'APPROVE',period,exceptionConfirmed:true,exceptionReason:'Approved renovation'},true).payment.approval?.position.result).toBe('OUTSIDE_NORMAL');
 });
 it('approval freezes allocation and a late payment stays in the original bucket/month',()=>{
  const p=act(row(),{action:'APPROVE',period}).payment;
  expect(()=>act(p,{action:'CLASSIFY',category,bucket:'BAR_FIXED',period:'2026-11'})).toThrow(/frozen/);
  expect(()=>act(p,{action:'APPROVE',period:'2026-11'})).toThrow(/REVIEWED/);
  const paid={...p,status:'PAID' as const,paidAmount:22000,paidAt:'2026-11-20'};
  expect(monthlyBudgetPosition([paid],[budget('HOSTEL_OPERATING')],propertyId,period,'HOSTEL_OPERATING')).toMatchObject({actual:22000,committed:0});
  expect(monthlyBudgetPosition([paid],[budget('HOSTEL_OPERATING')],propertyId,'2026-11','HOSTEL_OPERATING').actual).toBe(0);
 });
 it('the original three unallocated statuses remain untouched and do not consume budget retrospectively',()=>{
  const records=['REQUESTED','REVIEWED','APPROVED'].map((status,index)=>({...row(`legacy-${index}`),status:status as PaymentRecord['status'],budgetControlVersion:undefined,budgetBucket:undefined,allocationMonth:undefined})),before=structuredClone(records);
  const result=monthlyBudgetPosition(records,[budget('HOSTEL_OPERATING')],propertyId,period,'HOSTEL_OPERATING');
  expect(result).toMatchObject({actual:0,committed:0,incompletePaymentIds:['legacy-2']});expect(records).toEqual(before);
 });
 it('Owner can explicitly allocate an existing approved legacy record without rewriting original fields or its old history',()=>{
  const p={...row('legacy'),budgetBucket:undefined,allocationMonth:undefined,budgetControlVersion:undefined,status:'APPROVED' as const},before=structuredClone(p);
  expect(()=>act(p,{action:'APPROVE',period,bucket:'BAR_ALCOHOL_DYNAMIC',category:barCategory,legacyAllocationReason:'Evidence reviewed'})).toThrow(/Owner/);
  const result=act(p,{action:'APPROVE',period,bucket:'BAR_ALCOHOL_DYNAMIC',category:barCategory,legacyAllocationReason:'Evidence reviewed'},true).payment;
  expect(result.approval).toMatchObject({legacyAllocationReason:'Evidence reviewed',position:{bucket:'BAR_ALCOHOL_DYNAMIC',period,category:barCategory}});for(const [key,value] of Object.entries(before))expect(result[key as keyof PaymentRecord]).toEqual(value);
 });
});
