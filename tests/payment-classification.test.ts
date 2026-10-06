import {describe,it,expect} from 'vitest';
import {applyPaymentAction} from '@/server/payment-action';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import type {AccessProfile} from '@/config/access/permissions';
const requester:AccessProfile={id:'r',label:'Requester',mode:'USER',properties:['8335835769864192'],permissions:['PAYMENT_REQUEST_CREATE']};
const controller:AccessProfile={...requester,id:'c',permissions:['MONEY_CONTROL']};
const draft={action:'CREATE',vendor:'Synthetic',purpose:'Preview only',amount:42,due:'2026-09-20'};
const create=()=>applyPaymentAction({payments:[],auditTrail:[]},draft,requester,'Requester');
describe('reviewer-owned payment classification',()=>{
 it('creates an unclassified request and rejects requester classification injection',()=>{
  expect(create().payment.category).toBeUndefined();
  expect(()=>applyPaymentAction({payments:[]},{...draft,category:expenseTaxonomy[0]},requester,'R')).toThrow(/Money Control/);
 });
 it('restricts classification to Money Control and retains amount, stage and requester',()=>{
  const original=create(),before=structuredClone(original.state),body={action:'CLASSIFY',paymentId:original.payment.id,expectedStatus:'REQUESTED',category:expenseTaxonomy[0],bucket:'HOSTEL_OPERATING'};
  expect(()=>applyPaymentAction(original.state,body,requester,'R')).toThrow(/MONEY_CONTROL/);
  const saved=applyPaymentAction(original.state,body,controller,'Controller');
  expect(saved.payment).toMatchObject({amount:42,status:'REVIEWED',requester:original.payment.requester,category:expenseTaxonomy[0]});
  expect(saved.payment.history?.at(-1)).toMatchObject({action:'CLASSIFY',actor:{id:'c'},categoryAfter:expenseTaxonomy[0]});
  expect(original.state).toEqual(before);
  expect(()=>applyPaymentAction(saved.state,{...body,expectedStatus:'REVIEWED'},controller,'C')).toThrow(/already recorded/);
 });
 it('retains old classification in history and rejects invalid or stale actions',()=>{
  const original=create(),body={action:'CLASSIFY',paymentId:original.payment.id,expectedStatus:'REQUESTED',category:expenseTaxonomy[0],bucket:'HOSTEL_OPERATING'};
  const first=applyPaymentAction(original.state,body,controller,'C');
  const next=applyPaymentAction(first.state,{...body,expectedStatus:'REVIEWED',category:expenseTaxonomy[1]},controller,'C');
  expect(next.payment.history?.at(-1)).toMatchObject({categoryBefore:expenseTaxonomy[0],categoryAfter:expenseTaxonomy[1]});
  expect(()=>applyPaymentAction(next.state,{...body,expectedStatus:'APPROVED'},controller,'C')).toThrow(/changed/);
  expect(()=>applyPaymentAction(next.state,{...body,expectedStatus:'REVIEWED',category:{level1:'invented'}},controller,'C')).toThrow(/valid expense category/);
 });
});
