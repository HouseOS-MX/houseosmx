import {afterEach,describe,it,expect,vi} from 'vitest';
import * as React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {PaymentBudgetReview} from '@/components/PaymentBudgetReview';
import {MonthlyPaymentBudgets} from '@/components/MonthlyPaymentBudgets';
import {PaymentRequestForm} from '@/components/PaymentRequestForm';
import {PaymentRecordDetails} from '@/components/PaymentRecordDetails';
import {paymentAuthority} from '@/domain/payment-authority';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import {paymentBudgetPosition} from '@/domain/payment-budget';
import type {PaymentRecord} from '@/domain/types';
import type {AccessProfile} from '@/config/access/permissions';
const propertyId='8335835769864192',period='2026-10',category=expenseTaxonomy[0];
const profile:AccessProfile={id:'c',label:'C',mode:'USER',properties:[propertyId],permissions:['MONEY_CONTROL']};
const payment:PaymentRecord={id:'request',amount:23000,status:'REVIEWED',vendor:'CFE',purpose:'October bill',owner:'Requester',requester:{id:'requester',name:'Requester'},due:'2026-10-20',category,propertyId,budgetBucket:'HOSTEL_OPERATING',allocationMonth:period};
const budget={id:'b',propertyId,period,bucket:'HOSTEL_OPERATING' as const,amount:20000,revision:1,history:[]};
const actions={busy:false,classify:vi.fn(async()=>true),approve:vi.fn(async()=>true),setBudget:vi.fn(async()=>true),schedule:vi.fn(async()=>true),recordPayment:vi.fn(async()=>true)};
vi.stubGlobal('React',React);
afterEach(()=>vi.clearAllMocks());
const render=(isOwner=false,p=payment,budgets=[budget])=>renderToStaticMarkup(React.createElement(PaymentBudgetReview,{payment:p,payments:[p],propertyId,budgets,authority:paymentAuthority(profile,isOwner),actorId:'c',actions}));
const monthly=(owner:boolean,budgets=[budget])=>renderToStaticMarkup(React.createElement(MonthlyPaymentBudgets,{payments:[payment],budgets,propertyId,authority:paymentAuthority(profile,owner),actions}));

describe('D-M1 simple payment operating UI',()=>{
 it('offers the existing two budget forms to an explicitly delegated manager without Owner exceptions',()=>{const authority=paymentAuthority({...profile,permissions:['MONEY_CONTROL','PAYMENT_BUDGET_MANAGE'] as AccessProfile['permissions']});const html=renderToStaticMarkup(React.createElement(MonthlyPaymentBudgets,{payments:[payment],budgets:[budget],propertyId,authority,actions}));expect(authority).toMatchObject({manageBudget:true,ownerException:false});expect((html.match(/Save monthly budget/g)||[]).length).toBe(2);expect(actions.setBudget).not.toHaveBeenCalled();});
 it('retains the historical budget snapshot and its financial audit fields',()=>{
  const position=paymentBudgetPosition([], [budget],payment,propertyId,period,propertyId);
  const p={...payment,status:'APPROVED' as const,approval:{actor:{id:'historical',name:'Historical approver'},at:'2026-10-01',policyVersion:'historical',position}},before=structuredClone(p);
  const html=render(false,p);for(const label of ['Historical budget decision','Actual paid','Committed','Projected','Overage'])expect(html).toContain(label);expect(p).toEqual(before);
 });
 it('has one review and approve form, with payee, amount, purpose and due date',()=>{
  const html=render();for(const value of ['CFE','October bill','2026-10-20','Review &amp; approve','Category level 1','Expense reporting bucket'])expect(html).toContain(value);
  expect((html.match(/<form/g)||[]).length).toBe(1);expect(html).not.toContain('Save review');expect(actions.approve).not.toHaveBeenCalled();
 });
 it.each([false,true])('Owner and ordinary approvers need no budget exception form (Owner=%s)',owner=>{
  const html=render(owner);expect(html).not.toContain('name="exceptionReason"');expect(html).not.toContain('Approve Owner exception');expect(html).toContain('does not block payment approval');expect(html).not.toMatch(/button[^>]*disabled/);
 });
 it('missing budget comparison is unavailable rather than a fictional zero',()=>{
  const html=monthly(false,[]);expect(html).toContain('BUDGET COMPARISON UNAVAILABLE');expect(html).toContain('NO BUDGET DEFINED');expect(render(false,payment,[])).not.toMatch(/button[^>]*disabled/);
 });
 it('only Owner is offered the two monthly budget amounts outside payment rows',()=>{
  expect(monthly(true)).toContain('Save monthly budget');expect(monthly(false)).not.toContain('Save monthly budget');
  expect((monthly(true).match(/name="amount"/g)||[]).length).toBe(2);expect(render(true)).not.toContain('Save monthly budget');expect(monthly(false)).toContain('Budget variance / overage');
 });
 it('approval UI is identical for within-budget and over-budget records',()=>{
  expect(render(false,payment,[{...budget,amount:50000}])).toBe(render(false,payment,[budget]));
 });
 it.each(['APPROVED','SCHEDULED'] as const)('%s is immediately payable without another date or evidence-save step',status=>{
  const html=render(false,{...payment,status});
  expect(html).toContain('Payment pending');expect(html).toContain('Record paid');expect(html).toContain('Set or update intended payment date (optional)');
  for(const field of ['paidAmount','paidDate','reference','note'])expect(html).toContain('name="'+field+'"');
  expect(html).not.toContain('Add a supporting reference in Payment history first');expect(html).toContain('does not initiate a bank transfer');
 });
 it('PAID closes without another verifier and VERIFIED history still renders',()=>{
  const paid={...payment,status:'PAID' as const,paidAmount:23000,paidAt:'2026-10-20',paymentRecordedBy:{id:'c',name:'Recorder'}};
  expect(render(false,paid)).toContain('PAID / CLOSED');expect(render(false,paid)).toContain('No additional verification stage is required');
  const html=renderToStaticMarkup(React.createElement(PaymentRecordDetails,{payment:{...paid,status:'VERIFIED'},busy:false}));expect(html).toContain('Legacy VERIFIED status');expect(html).not.toContain('Confirm verification');
 });
 it('request form contains only payee, amount, due date and purpose',()=>{
  const html=renderToStaticMarkup(React.createElement(PaymentRequestForm,{busy:false,save:async()=>true,onCancel:()=>{}}));expect((html.match(/name="/g)||[]).length).toBe(4);expect(html).not.toContain('Category level');
 });
 it('request-only users receive no hidden review, budget or evidence-write form',()=>{
  const authority=paymentAuthority({...profile,permissions:['PAYMENT_REQUEST_CREATE']});
  expect(renderToStaticMarkup(React.createElement(MonthlyPaymentBudgets,{payments:[payment],budgets:[],propertyId,authority,actions}))).toBe('');
  const review=renderToStaticMarkup(React.createElement(PaymentBudgetReview,{payment,payments:[payment],budgets:[],propertyId,authority,actorId:'requester',actions}));
  expect(review).not.toContain('<form');expect(renderToStaticMarkup(React.createElement(PaymentRecordDetails,{payment,busy:false}))).not.toContain('<form');
 });
});
