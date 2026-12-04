import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {applyPaymentAction,applyPaymentBudgetAction} from '@/server/payment-action';
import {paymentBudgetPosition,type PaymentBudget} from '@/domain/payment-budget';
import {paymentAuthority} from '@/domain/payment-authority';
import {paymentReport} from '@/domain/payment-reporting';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import {rolePermissions,type AccessProfile} from '@/config/access/permissions';
import {sharedMoneyDenial} from '@/server/shared-money-authorization';
import {prepareHouseStateForWrite,mergeAuthorizedHouseState} from '@/server/shared-state-policy';
import type {PaymentRecord} from '@/domain/types';
import type {PaymentHistoryEntry} from '@/domain/payment-governance';
const propertyId='8335835769864192',period='2026-10',category=expenseTaxonomy[0];
const controller:AccessProfile={id:'c',label:'Owner-looking label',mode:'USER',properties:[propertyId],permissions:['MONEY_CONTROL']};
const requester:AccessProfile={...controller,id:'r',permissions:['PAYMENT_REQUEST_CREATE']};
const context={propertyId,isOwner:false},owner={propertyId,isOwner:true};
const row=(id='request',amount=23000,status:PaymentRecord['status']='REVIEWED'):PaymentRecord=>({id,amount,status,vendor:'Local unit test',purpose:'No purchase',due:'2026-10-20',owner:'Requester',requester:{id:'r',name:'Requester'},propertyId,category,budgetBucket:'HOSTEL_OPERATING',allocationMonth:period});
const budget=(amount=50000):PaymentBudget=>({id:'budget',propertyId,period,bucket:'HOSTEL_OPERATING',amount,revision:1,history:[]});
const approved=(id:string,amount:number,status:PaymentRecord['status']='APPROVED')=>{const payment=row(id,amount,status);return {...payment,approval:{at:'2026-10-01T12:00:00Z',actor:{id:'c',name:'Approver'},policyVersion:'test',position:paymentBudgetPosition([], [budget()],payment,propertyId,period,propertyId)}};};
const position=(payments:PaymentRecord[],budgets=[budget()],request=row())=>paymentBudgetPosition(payments,budgets,request,propertyId,period,propertyId);
const approve=(state:Record<string,unknown>,p:PaymentRecord,extra:Record<string,unknown>={},isOwner=false,profile=controller)=>applyPaymentAction(state,{action:'APPROVE',paymentId:p.id,expectedStatus:p.status,period,...extra},profile,'Approver',profile.id,{propertyId,isOwner});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-25T18:00:00Z'));});
afterEach(()=>vi.useRealTimers());

describe('A6 budget arithmetic and period truth',()=>{
 it('shows the 50k / 22k paid / 8k committed / 23k request example',()=>{
  const paid={...approved('paid',22000,'PAID'),paidAmount:22000,paidAt:'2026-10-02'};
  expect(position([paid,approved('commit',8000),row()])).toMatchObject({budget:50000,actual:22000,committed:8000,request:23000,remainingBefore:20000,projected:53000,overage:3000,remainingAfter:-3000,result:'OVER_BUDGET'});
 });
 it('REQUESTED and REVIEWED do not consume actual or committed budget',()=>expect(position([row('r',100),row('review',200,'REVIEWED')])).toMatchObject({actual:0,committed:0,projected:23000}));
 it.each(['APPROVED','SCHEDULED'] as const)('%s contributes committed spend',status=>expect(position([approved('a',8000,status)])).toMatchObject({actual:0,committed:8000,projected:31000}));
 it.each(['PAID','VERIFIED'] as const)('%s contributes only actual paid amount, never another commitment',status=>expect(position([{...approved('paid',8000,status),paidAmount:7500,paidAt:'2026-10-03'}])).toMatchObject({actual:7500,committed:0,projected:30500}));
 it('excludes this request from other commitments to prevent self double-counting',()=>expect(position([approved('request',23000)])).toMatchObject({committed:0,projected:23000}));
 it('isolates other properties, buckets and allocation months',()=>{
  const otherMonth=approved('month',100);otherMonth.approval.position.period='2026-11';
  expect(position([{...approved('property',500),propertyId:'other'}, {...approved('category',600),approval:{...approved('category',600).approval,position:{...approved('category',600).approval.position,bucket:'BAR_FIXED'}}},otherMonth])).toMatchObject({actual:0,committed:0});
  expect(position([], [{...budget(),propertyId:'other'}])).toMatchObject({budget:null,result:'NO_BUDGET_DEFINED'});
 });
 it('does not invent a budget from historical paid totals',()=>expect(position([{...row('legacy',20000,'PAID'),paidAt:'2026-10-03'}],[])).toMatchObject({budget:null,actual:0,remainingBefore:null,result:'NO_BUDGET_DEFINED'}));
 it('treats explicit zero budget as zero, not missing',()=>expect(position([],[budget(0)])).toMatchObject({budget:0,overage:23000,result:'OVER_BUDGET'}));
 it('does not guess a legacy committed allocation from due date',()=>expect(position([row('legacy',100,'APPROVED')])).toMatchObject({result:'INCOMPLETE_HISTORY',incompletePaymentIds:['legacy']}));
 it('discloses unclassified historical spending and unknown paid dates',()=>expect(position([{...row('unknown',10,'PAID'),category:undefined},row('undated',20,'VERIFIED')])).toMatchObject({result:'INCOMPLETE_HISTORY',incompletePaymentIds:['unknown','undated']}));
 it('uses cents for exact remaining budget',()=>expect(position([approved('tiny',0.1)],[budget(0.3)],row('request',0.2))).toMatchObject({projected:0.3,overage:0,result:'WITHIN_BUDGET',remainingAfter:0}));
 it('fails closed on conflicting budgets',()=>expect(()=>position([],[budget(),{...budget(),id:'duplicate'}])).toThrow(/Conflicting/));
 it('fails closed on invalid months, budget amounts and revisions',()=>{
  expect(()=>paymentBudgetPosition([],[],row(),propertyId,'2026-13',propertyId)).toThrow();
  expect(()=>position([],[budget(-1)])).toThrow();expect(()=>position([],[{...budget(),revision:0}])).toThrow();
 });
 it('retains the approved allocation when payment date falls in a later month',()=>expect(position([{...approved('paid',200,'PAID'),paidAt:'2026-11-02'}])).toMatchObject({actual:200}));
});
describe('A6 spending authority and immutable decision history',()=>{
 const create={action:'CREATE',vendor:'Test',purpose:'No purchase',amount:100,due:'2026-10-20'};
 it('request creates REQUESTED only, without classification, approval or money movement',()=>{
  const result=applyPaymentAction({payments:[]},create,requester,'R');expect(result.payment).toMatchObject({status:'REQUESTED',propertyId,requester:{id:'r'}});expect(result.payment.category).toBeUndefined();expect(result.payment.approval).toBeUndefined();expect(result.payment.paidAt).toBeUndefined();
 });
 it.each(['status','approval','paidAmount','propertyId','requester'])('requester cannot inject %s',key=>expect(()=>applyPaymentAction({payments:[]},{...create,[key]:'injected'},requester,'R')).toThrow(/Unsupported/));
 it.each([requester,controller])('neither requester nor controller chooses category during creation',profile=>expect(()=>applyPaymentAction({payments:[]},{...create,category},profile,'Actor')).toThrow(/Money Control review/));
 it('only review authority can assign the canonical taxonomy before approval',()=>{
  const payment={...row(),category:undefined},body={action:'CLASSIFY',paymentId:payment.id,expectedStatus:payment.status,category,bucket:'HOSTEL_OPERATING',period};
  expect(()=>applyPaymentAction({payments:[payment]},body,requester,'R')).toThrow(/MONEY_CONTROL/);
  expect(applyPaymentAction({payments:[payment]},body,controller,'C').payment).toMatchObject({category,status:'REVIEWED'});
 });
 it('approval freezes explicit allocation without inventing a budget snapshot',()=>{const payment=row(),state={payments:[payment],paymentBudgets:[budget()]},before=structuredClone(state),result=approve(state,payment);expect(result.payment).toMatchObject({status:'APPROVED',approval:{actor:{id:'c'},allocation:{propertyId,period,bucket:'HOSTEL_OPERATING',category}}});expect(result.payment.approval?.position).toBeUndefined();expect(result.payment.paidAt).toBeUndefined();expect(result.payment.history?.at(-1)?.approval).toEqual(result.payment.approval);expect(state).toEqual(before);});
 it('request creation authority cannot approve even within budget',()=>expect(()=>approve({payments:[row()],paymentBudgets:[budget()]},row(),{},false,requester)).toThrow(/authority/));
 it('granular approver can approve without receiving unrelated Money Control powers',()=>{
  const profile={...controller,permissions:['PAYMENT_REQUEST_APPROVE']} as AccessProfile;
  expect(approve({payments:[row()],paymentBudgets:[budget()]},row(),{},false,profile).payment.status).toBe('APPROVED');expect(paymentAuthority(profile)).toMatchObject({approve:true,classify:false,pay:false,manageBudget:false});
 });
 it('ALL cannot administer Owner budgets but ordinary approval is independent of budget limits',()=>{const all={...controller,permissions:'ALL'} as AccessProfile;expect(paymentAuthority(all).manageBudget).toBe(false);expect(approve({payments:[row()],paymentBudgets:[budget(10)]},row(),{},false,all).payment.status).toBe('APPROVED');});
 it.each([{exceptionConfirmed:true}, {exceptionConfirmed:true,exceptionReason:' '}])('obsolete exception fields are rejected %j',extra=>expect(()=>approve({payments:[row()],paymentBudgets:[budget(10)]},row(),extra,true)).toThrow(/Unsupported/));
 it('over-budget approval records actor and timestamp without an exception',()=>expect(approve({payments:[row()],paymentBudgets:[budget(20000)]},row()).payment.approval).toMatchObject({at:'2026-10-25T18:00:00.000Z',actor:{id:'c'},allocation:{propertyId,period,bucket:'HOSTEL_OPERATING'}}));
 it('missing budget permits approval without a fake zero or snapshot',()=>{const p=approve({payments:[row()]},row()).payment;expect(p.status).toBe('APPROVED');expect(p.approval?.position).toBeUndefined();expect(p.approval?.exception).toBeUndefined();});
 it('unresolved history is disclosed separately and cannot block approval',()=>{const payments=[row(),row('legacy',10,'APPROVED')],result=approve({payments,paymentBudgets:[budget()]},row());expect(result.payment.status).toBe('APPROVED');expect(result.payment.approval?.position).toBeUndefined();expect(position(payments)).toMatchObject({result:'INCOMPLETE_HISTORY',incompletePaymentIds:['legacy']});});
 it('Owner alone establishes/revises budget with permanent actor/time/reason history',()=>{
  const body={action:'SET_BUDGET',period,bucket:'HOSTEL_OPERATING',amount:50000,reason:'Monthly plan'},state={payments:[],tasks:[{id:'unchanged'}]};
  expect(()=>applyPaymentBudgetAction(state,body,controller,'C','c',context)).toThrow(/authority/);
  const first=applyPaymentBudgetAction(state,body,controller,'Owner','c',owner),next=applyPaymentBudgetAction(first.state,{...body,amount:60000,reason:'Updated plan'},controller,'Owner','c',owner);
  expect(next.budget).toMatchObject({revision:2,amount:60000});expect(next.budget.history).toHaveLength(2);expect(next.state.tasks).toEqual(state.tasks);expect(first.budget.amount).toBe(50000);
 });
 it('later budget changes cannot reinterpret an approved position',()=>{
  const result=approve({payments:[row()],paymentBudgets:[budget()]},row()),snapshot=structuredClone(result.payment.approval);
  const next=applyPaymentBudgetAction(result.state,{action:'SET_BUDGET',period,bucket:'HOSTEL_OPERATING',amount:10,reason:'New plan'},controller,'Owner','c',owner);
  expect((next.state.payments as PaymentRecord[])[0].approval).toEqual(snapshot);
 });
 it.each(['APPROVED','SCHEDULED','PAID','VERIFIED'] as const)('does not reclassify historical %s decisions',status=>expect(()=>applyPaymentAction({payments:[row('request',10,status)]},{action:'CLASSIFY',paymentId:'request',expectedStatus:status,category:expenseTaxonomy[1]},controller,'C')).toThrow(/frozen/));
 it('old ADVANCE cannot bypass budget approval or paid-amount recording',()=>{
  for(const status of ['REVIEWED','SCHEDULED'] as const)expect(()=>applyPaymentAction({payments:[row('request',10,status)]},{action:'ADVANCE',paymentId:'request',expectedStatus:status},controller,'C')).toThrow(/cannot bypass/);
 });
 it('legacy approvals cannot be reapproved to fabricate budget evidence',()=>{const payment=row('legacy',100,'APPROVED'),history:PaymentHistoryEntry[]=[{id:'old',action:'ADVANCE',to:'APPROVED',at:'2026-09-01',actor:{id:'old',name:'Old'},policyVersion:'old',evidenceIds:[]}];const legacy:PaymentRecord={...payment,history:[...history]},before=structuredClone(legacy);expect(()=>approve({payments:[legacy]},legacy)).toThrow(/Existing approvals/);expect(legacy).toEqual(before);expect(legacy.approval).toBeUndefined();});
 it('generic shared saves cannot inject budgets even with ALL',()=>{
  const state={payments:[row()],paymentBudgets:[budget()]},all={...controller,permissions:'ALL'} as AccessProfile;
  expect(sharedMoneyDenial(state,{paymentBudgets:[budget(90000)]},all)).toMatch(/governed/);
  expect(prepareHouseStateForWrite(state,all)).not.toHaveProperty('paymentBudgets');expect(mergeAuthorizedHouseState(state,{tasks:[]},all).state.paymentBudgets).toEqual(state.paymentBudgets);
 });
 it('uses existing Owner defaults without a new permission or role hierarchy',()=>expect(paymentAuthority({...controller,permissions:rolePermissions.Owner},true)).toMatchObject({create:true,classify:true,approve:true,pay:true,manageBudget:true,ownerException:true}));
});
describe('A6 record completed payment, proof and compatibility',()=>{
 const payment={...approved('request',100),status:'SCHEDULED' as const,scheduledPaymentDate:'2026-10-19',evidence:[{id:'existing-invoice',kind:'INVOICE' as const,reference:'Invoice 001',note:'Local only',actor:{id:'r',name:'R'},recordedAt:'2026-10-01T16:00:00Z',provenance:'OPERATOR_REFERENCE' as const}]},state={payments:[payment],paymentBudgets:[budget()]};
 const command={action:'RECORD_PAYMENT',paymentId:payment.id,expectedStatus:'SCHEDULED',paidAmount:100,paidDate:'2026-10-20',reference:'Bank reference',note:'Full settlement'};
 it('moves the recorded paid amount into actual and releases commitment without a verifier',()=>{
  const result=applyPaymentAction(state,command,controller,'Recorder','c');
  expect(result.payment).toMatchObject({status:'PAID',paidAmount:100,paidAt:'2026-10-20',paymentRecordedBy:{id:'c'},paymentRecordedAt:'2026-10-25T18:00:00.000Z'});
  expect(result.payment.verification).toBeUndefined();expect(result.payment.evidence?.[1]).toMatchObject({kind:'PAYMENT_PROOF',reference:'Bank reference',actor:{id:'c'}});
  expect(position([result.payment],[budget()],row('another',10))).toMatchObject({actual:100,committed:0,projected:110});
 });
 it('additional settlement proof is optional when valid supporting evidence is already recorded',()=>expect(applyPaymentAction(state,{...command,reference:'',note:''},controller,'Recorder').payment).toMatchObject({status:'PAID',evidence:payment.evidence}));
 it.each([0,-1,100.01,1.001,NaN,Infinity])('rejects invalid or above-authorized paid amount %s',paidAmount=>expect(()=>applyPaymentAction(state,{...command,paidAmount},controller,'C')).toThrow(/paid amount/));
 it.each(['2026-02-30','2026-11-01','Today'])('rejects invalid/future paid date %s',paidDate=>expect(()=>applyPaymentAction(state,{...command,paidDate},controller,'C')).toThrow(/paid date/));
 it('granular payment recorder can pay but cannot approve or set budgets',()=>{
  const profile={...controller,permissions:['PAYMENT_RESOLUTION_RECORD']} as AccessProfile;
  expect(applyPaymentAction(state,command,profile,'Payer').payment.status).toBe('PAID');expect(()=>approve(state,payment,{},true,profile)).toThrow(/authority/);
 });
 it('request-only identity cannot record payment',()=>expect(()=>applyPaymentAction(state,command,requester,'R')).toThrow(/authority/));
 it('cannot pay unapproved requests; legacy approvals need no invented budget',()=>{const unapproved=row();expect(()=>applyPaymentAction({payments:[unapproved]},{...command,expectedStatus:unapproved.status},controller,'C')).toThrow(/SCHEDULED/);expect(applyPaymentAction({payments:[{...row('request',100,'SCHEDULED'),scheduledPaymentDate:'2026-10-19'}]},command,controller,'C').payment.status).toBe('PAID');});
 it('cannot record the same payment twice or pay foreign-property data',()=>{
  const result=applyPaymentAction(state,command,controller,'C');expect(()=>applyPaymentAction(result.state,command,controller,'C')).toThrow(/changed/);
  expect(()=>applyPaymentAction({payments:[{...payment,propertyId:'other'}]},command,controller,'C')).toThrow(/another property/);
 });
 it('calendar reporting uses actual paid amount while preserving original requested amount',()=>{
  const paid=applyPaymentAction(state,command,controller,'C').payment;
  const report=paymentReport([paid],{period:'ALL',basis:'PAID',status:'ALL',category:''},'2026-10-25');expect(report).toMatchObject({requestsTotal:100,recordedPaidTotal:100,unpaidTotal:0});
 });
 it('legacy VERIFIED facts remain readable without fabricated approval or recorder',()=>{
  const legacy=row('legacy',25,'VERIFIED'),before=structuredClone(legacy);expect(paymentReport([legacy],{period:'ALL',basis:'PAID',status:'ALL',category:''},'2026-10-25').recordedPaidTotal).toBe(25);expect(legacy).toEqual(before);
 });
 it('every payment command preserves unrelated canonical state',()=>{
  const unchanged={tasks:[{id:'B2'}],rooms:{room:'C3'},cashRequests:[{id:'cash'}],financialHealth:{id:'A5'},publishedRoster:{assignments:93},guestCases:[]},result=applyPaymentAction({...state,...unchanged},command,controller,'C');
  for(const [key,value] of Object.entries(unchanged))expect((result.state as Record<string,unknown>)[key]).toEqual(value);
 });
});

it('replaying the first monthly budget returns the corrected budget and exactly two decisions',()=>{
 const set=(state:Record<string,unknown>,amount:number,reason:string,id:string,revision:number)=>applyPaymentBudgetAction(state,{action:'SET_BUDGET',period,bucket:'HOSTEL_OPERATING',amount,reason,requestId:id,expectedBudgetRevision:revision},controller,'Synthetic owner','c',{propertyId,isOwner:true});
 const firstId=crypto.randomUUID(),laterId=crypto.randomUUID();
 const created=set({payments:[],paymentBudgets:[]},120,'Original',firstId,0);
 const updated=set(created.state,140,'Correction',laterId,1);
 const repeat=set(updated.state,120,'Original',firstId,0);expect(repeat.state).toBe(updated.state);
 expect(repeat.budget.amount).toBe(140);expect(repeat.budget.history).toHaveLength(2);
 expect(()=>set(updated.state,130,'Changed message',firstId,0)).toThrow(/other details/);
 expect(()=>set(updated.state,145,'Unreviewed',crypto.randomUUID(),1)).toThrow(/budget changed/);
});

it('replaying the original scheduled date after correction preserves the corrected date and audit trail',()=>{
 const state={payments:[approved('retry',100)]};
 const submit={action:'SCHEDULE',paymentId:'retry',expectedStatus:'APPROVED',scheduledPaymentDate:'2026-10-19',requestId:'ade3f809-5131-4f48-95fb-4b79e12dafff'};
 const first=applyPaymentAction(state,submit,controller,'Controller','c',context);
 const corrected=applyPaymentAction(first.state,{...submit,expectedStatus:'SCHEDULED',requestId:'2f5af183-b037-41c5-9782-831f11993353',scheduledPaymentDate:'2026-10-20'},controller,'Controller','c',context);
 expect(applyPaymentAction(corrected.state,submit,controller,'Controller','c',context).state).toBe(corrected.state);
 expect(corrected.payment.scheduledPaymentDate).toBe('2026-10-20');
 expect(corrected.payment.history?.filter(row=>row.action==='SCHEDULE')).toHaveLength(2);
 expect(()=>applyPaymentAction(corrected.state,{...submit,scheduledPaymentDate:'2026-10-21'},controller,'Controller','c',context)).toThrow(/different details/);
});
