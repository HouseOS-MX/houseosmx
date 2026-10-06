import {describe,it,expect,vi,afterEach} from 'vitest';
import {applyPaymentAction} from '@/server/payment-action';
import {paymentPolicy,paymentStages} from '@/domain/payment-governance';
import {paymentReport,financialCalendarDate} from '@/domain/payment-reporting';
import {sharedMoneyDenial} from '@/server/shared-money-authorization';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import type {AccessProfile} from '@/config/access/permissions';
import type {PaymentRecord} from '@/domain/types';
const controller:AccessProfile={id:'c',label:'Synthetic',mode:'USER',permissions:['MONEY_CONTROL'],properties:['8335835769864192']},requester={...controller,id:'r',permissions:['PAYMENT_REQUEST_CREATE']} as AccessProfile;
const draft={action:'CREATE',vendor:'Synthetic vendor',purpose:'Synthetic only',amount:10.25,due:'2026-09-01'};
const advance=(p:PaymentRecord)=>({action:'ADVANCE',paymentId:p.id,expectedStatus:p.status,verificationConfirmed:true});
afterEach(()=>vi.useRealTimers());
describe('durable financial governance',()=>{
 it('retains facts, separate transitions, actor IDs and verification meaning',()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-09-08T16:00:00Z'));
  let result=applyPaymentAction({payments:[],auditTrail:[]},draft,requester,'Requester','r-id');
  const original=result.payment;
  result=applyPaymentAction(result.state,{action:'CLASSIFY',paymentId:original.id,expectedStatus:'REQUESTED',category:expenseTaxonomy[0],bucket:'HOSTEL_OPERATING'},controller,'Controller','c-id');
  result=applyPaymentAction({...result.state,paymentBudgets:[{id:'budget',propertyId:'8335835769864192',period:'2026-09',bucket:'HOSTEL_OPERATING',amount:100,revision:1,history:[]}]},{action:'APPROVE',paymentId:original.id,expectedStatus:'REVIEWED',period:'2026-09'},controller,'Controller','c-id');
  result=applyPaymentAction(result.state,{action:'SCHEDULE',paymentId:original.id,expectedStatus:'APPROVED',scheduledPaymentDate:'2026-09-08'},controller,'Controller','c-id');
  result=applyPaymentAction(result.state,{action:'ADD_EVIDENCE',paymentId:original.id,expectedStatus:'SCHEDULED',kind:'INVOICE',reference:'Invoice 001',note:''},controller,'Controller','c-id');
  result=applyPaymentAction(result.state,{action:'RECORD_PAYMENT',paymentId:original.id,expectedStatus:'SCHEDULED',paidAmount:10.25,paidDate:'2026-09-08'},controller,'Controller','c-id');
  result=applyPaymentAction(result.state,advance(result.payment),controller,'Controller','c-id');
  expect(result.payment).toMatchObject({createdAt:original.createdAt,requester:{id:'r-id'},vendor:original.vendor,amount:original.amount,paidAt:'2026-09-08',verification:{actor:{id:'c-id'},bankReconciled:false,independentVerifierRequired:false,policyVersion:paymentPolicy.version}});
  expect(result.payment.history).toHaveLength(7);
  expect(original.status).toBe('REQUESTED');
 });
 it('requires explicit verification confirmation and cannot skip stages',()=>{
  const p={id:'p',status:'PAID',amount:10,vendor:'Synthetic'} as PaymentRecord,s={payments:[p]};
  expect(()=>applyPaymentAction(s,{...advance(p),verificationConfirmed:false},controller,'C')).toThrow(/Confirm/);
  expect(()=>applyPaymentAction(s,{...advance(p),status:'VERIFIED'},controller,'C')).toThrow(/Unsupported/);
  expect(p.status).toBe('PAID');
 });
 it('retains typed references without changing verification or fabricating old timestamps',()=>{
  const p={id:'legacy',status:'PAID',vendor:'Synthetic',amount:1} as PaymentRecord;
  const e={action:'ADD_EVIDENCE',paymentId:p.id,expectedStatus:p.status,kind:'INVOICE',reference:'SYNTHETIC-INVOICE-1',note:'Synthetic only'};
  expect(()=>applyPaymentAction({payments:[p]},e,requester,'R')).toThrow(/MONEY_CONTROL/);
  const r=applyPaymentAction({payments:[p]},e,controller,'C','c-id');
  expect(r.payment.createdAt).toBeUndefined();expect(r.payment.paidAt).toBeUndefined();expect(r.payment.status).toBe('PAID');
  expect(r.payment.evidence?.[0]).toMatchObject({reference:e.reference,actor:{id:'c-id'},provenance:'OPERATOR_REFERENCE'});
  expect(()=>applyPaymentAction(r.state,e,controller,'C')).toThrow(/already/);
 });
 it('payment history survives the general audit cap',()=>{
  const p=applyPaymentAction({payments:[],auditTrail:Array.from({length:250},()=>({}))},draft,requester,'R');
  const r=applyPaymentAction(p.state,{action:'CLASSIFY',paymentId:p.payment.id,expectedStatus:'REQUESTED',category:expenseTaxonomy[0],bucket:'HOSTEL_OPERATING'},controller,'C');
  expect(r.state.auditTrail).toHaveLength(250);expect(r.payment.history).toHaveLength(2);
 });
 it('generic shared writes cannot rewrite facts or bypass transition history, even for controller',()=>{
  const s={payments:[{id:'p',status:'REQUESTED'}]};
  for(const profile of [requester,controller])expect(sharedMoneyDenial(s,{payments:[{id:'p',status:'VERIFIED'}]},profile)).toMatch(/governed/);
  expect(sharedMoneyDenial(s,structuredClone(s),controller)).toBeNull();
 });
});
describe('financial reporting is a pure calendar projection',()=>{
 const rows:PaymentRecord[]=[{id:'a',vendor:'A',purpose:'x',amount:10.25,owner:'R',due:'2026-09-07',status:'REQUESTED',createdAt:'2026-09-08T05:59:00Z'},{id:'b',vendor:'B',purpose:'x',amount:20.15,owner:'R',due:'2026-09-07',status:'PAID',createdAt:'2026-09-08T06:01:00Z',paidAt:'2026-09-08T14:00:00Z'},{id:'legacy',vendor:'C',purpose:'x',amount:5,owner:'R',due:'Today',status:'VERIFIED'}];
 const filter={period:'ALL',basis:'CREATED',status:'ALL',category:''} as const;
 it('does not conflate request totals with paid totals or fabricate legacy dates',()=>{const original=JSON.stringify(rows),r=paymentReport(rows,filter,'2026-09-08T15:00:00Z');expect(r.requestsTotal).toBe(35.4);expect(r.recordedPaidTotal).toBe(25.15);expect(r.unknownDateCount).toBe(1);expect(JSON.stringify(rows)).toBe(original)});
 it('uses local calendar midnight rather than hotel 07:00',()=>{expect(financialCalendarDate(rows[0].createdAt!)).toBe('2026-09-07');expect(paymentReport(rows,{...filter,period:'TODAY'},'2026-09-08T15:00:00Z').rows.map(p=>p.id)).toEqual(['b'])});
 it('supports overdue, paid, category and custom periods without treating bare Today as a deadline',()=>{expect(paymentReport(rows,{...filter,status:'OVERDUE'},'2026-09-08T15:00:00Z').rows.map(p=>p.id)).toEqual(['a']);expect(paymentReport(rows,{...filter,status:'PAID',category:'Unclassified',period:'CUSTOM',from:'2026-09-08',to:'2026-09-08'},'2026-09-08T15:00:00Z').requestsTotal).toBe(20.15)});
});
