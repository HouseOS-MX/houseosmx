import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import * as React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {PaymentBudgetReview} from '@/components/PaymentBudgetReview';
import {paymentAuthority} from '@/domain/payment-authority';
import type {PaymentRecord} from '@/domain/types';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import type {AccessProfile} from '@/config/access/permissions';
const propertyId='8335835769864192',period='2026-10';
const profile:AccessProfile={id:'approver',label:'Manager',mode:'USER',properties:[propertyId],permissions:['MONEY_CONTROL']};
const base:PaymentRecord={id:'request',budgetControlVersion:2,propertyId,amount:100,status:'REQUESTED',vendor:'Payee',purpose:'Purpose',owner:'Requester',requester:{id:'requester',name:'Requester'},due:'2026-10-20'};
let renderer:ReactTestRenderer|undefined;
const actions={busy:false,classify:vi.fn(async()=>true),approve:vi.fn(async()=>true),schedule:vi.fn(async()=>true),recordPayment:vi.fn(async()=>true)};
const element=(payment:PaymentRecord)=>React.createElement(PaymentBudgetReview,{payment,payments:[payment],propertyId,budgets:[],authority:paymentAuthority(profile),actorId:'approver',actions});
beforeEach(()=>{vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.clearAllMocks();vi.unstubAllGlobals();});
const select=(name:string)=>renderer!.root.findAllByType('select').find(node=>node.props.name===name)!;
const form=()=>renderer!.root.findByType('form');
const bucketSelect=()=>renderer!.root.findAllByType('select').find(node=>node.props.value===''||['HOSTEL_OPERATING','BAR_FIXED','BAR_ALCOHOL_DYNAMIC'].includes(node.props.value))!;
describe('D-M1 combined approval interaction',()=>{
 it('submits the chosen category and approval in one command without a separate classification save',async()=>{
  await act(async()=>{renderer=create(element(base));});
  await act(async()=>select('expenseLevel1').props.onChange({target:{value:'Operations'}}));
  await act(async()=>select('expenseLevel2').props.onChange({target:{value:'Bar'}}));
  await act(async()=>select('expenseLevel3').props.onChange({target:{value:'DJ'}}));
  await act(async()=>bucketSelect().props.onChange({target:{value:'BAR_FIXED'}}));
  expect(form().findByType('button').props.disabled).toBe(false);
  await act(async()=>form().props.onSubmit({preventDefault(){}}));
  expect(actions.approve).toHaveBeenCalledOnce();expect(actions.approve).toHaveBeenCalledWith(base,{category:expenseTaxonomy.find(c=>c.level3==='DJ'),bucket:'BAR_FIXED',period});expect(actions.classify).not.toHaveBeenCalled();
 });
 it('already reviewed unchanged classification proceeds directly without another save',async()=>{
  const p={...base,status:'REVIEWED' as const,category:expenseTaxonomy[0],budgetBucket:'HOSTEL_OPERATING' as const,allocationMonth:period};
  await act(async()=>{renderer=create(element(p));});await act(async()=>form().props.onSubmit({preventDefault(){}}));
  expect(actions.approve).toHaveBeenCalledWith(p,undefined);expect(actions.classify).not.toHaveBeenCalled();
 });
 it('failed approval preserves safe unsaved category and bucket values',async()=>{
  actions.approve.mockResolvedValueOnce(false);
  await act(async()=>{renderer=create(element(base));});await act(async()=>bucketSelect().props.onChange({target:{value:'HOSTEL_OPERATING'}}));
  await act(async()=>form().props.onSubmit({preventDefault(){}}));expect(bucketSelect().props.value).toBe('HOSTEL_OPERATING');expect(form().findByType('button').props.disabled).toBe(false);
 });
});
