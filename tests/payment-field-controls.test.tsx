import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import * as React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {applyPaymentAction,PaymentActionError} from '@/server/payment-action';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import {paymentAuthority} from '@/domain/payment-authority';
import {paymentRequesterId,validPaymentEvidence,type PaymentEvidence} from '@/domain/payment-governance';
import {paymentBudgetPosition,type PaymentBudget} from '@/domain/payment-budget';
import {paymentReport} from '@/domain/payment-reporting';
import {PaymentReport} from '@/components/PaymentReport';
import {PaymentBudgetReview} from '@/components/PaymentBudgetReview';
import {PaymentRecordDetails} from '@/components/PaymentRecordDetails';
import type {AccessProfile} from '@/config/access/permissions';
import type {PaymentRecord} from '@/domain/types';

const propertyId='8335835769864192',period='2026-10',category=expenseTaxonomy[0];
const profile:AccessProfile={id:'access-profile',label:'Manager',mode:'USER',permissions:['MONEY_CONTROL'],properties:[propertyId]};
const budget:PaymentBudget={id:'budget',propertyId,period,bucket:'HOSTEL_OPERATING',amount:1000,revision:1,history:[]};
const row=(status:PaymentRecord['status']='REQUESTED'):PaymentRecord=>({id:'PR-INTERNAL-ID',vendor:'Human Payee',purpose:'Local test only',amount:100,due:'2026-10-20',owner:'Same display name',requester:{id:'requester-user',name:'Same display name'},propertyId,status,category,budgetBucket:'HOSTEL_OPERATING',allocationMonth:period});
const approved=():PaymentRecord=>{const payment=row('APPROVED');return {...payment,approval:{actor:{id:'approver-user',name:'Approver'},at:'2026-10-01T16:00:00Z',policyVersion:'existing-budget-policy',position:paymentBudgetPosition([], [budget],payment,propertyId,period,propertyId)}};};
const evidence:PaymentEvidence={id:'evidence',kind:'INVOICE',reference:'Invoice INV-001, office archive',note:'Local test only',actor:{id:'recorder',name:'Recorder'},recordedAt:'2026-10-01T16:00:00Z',provenance:'OPERATOR_REFERENCE'};
const scheduled=():PaymentRecord=>({...approved(),status:'SCHEDULED',scheduledPaymentDate:'2026-10-19',scheduledBy:{id:'scheduler',name:'Scheduler'},scheduledAt:'2026-10-01T16:00:00Z'});
const state=(payment:PaymentRecord)=>({payments:[payment],paymentBudgets:[budget],tasks:[{id:'protected'}],cashRequests:[{id:'cash'}],auditTrail:[]});
const command=(p:PaymentRecord,action:string,extra:Record<string,unknown>={})=>({action,paymentId:p.id,expectedStatus:p.status,...extra});
const act=(p:PaymentRecord,action:string,extra:Record<string,unknown>={},actorId='approver-user')=>applyPaymentAction(state(p),command(p,action,extra),profile,'Same display name',actorId,{propertyId,isOwner:false});
const settlement={paidAmount:90,paidDate:'2026-10-06',reference:'',note:''};
const actions={busy:false,classify:vi.fn(async()=>true),approve:vi.fn(async()=>true),schedule:vi.fn(async()=>true),recordPayment:vi.fn(async()=>true)};
const ui=(payment:PaymentRecord,actorId='approver-user')=>renderToStaticMarkup(<PaymentBudgetReview payment={payment} payments={[payment]} budgets={[budget]} propertyId={propertyId} authority={paymentAuthority(profile)} actorId={actorId} actions={actions}/>);
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-06T16:00:00Z'));});
afterEach(()=>vi.useRealTimers());

describe('Michael field payment controls apply only to new transitions',()=>{
 it('1–2 shows canonical human payee as the reporting cell, with internal ID confined to details',()=>{
  const p=row(),report=renderToStaticMarkup(<PaymentReport payments={[p]}/>);
  expect(report).toContain('<td>Human Payee</td>');expect(report).not.toContain(`<td>${p.id}`);
  expect(renderToStaticMarkup(<PaymentRecordDetails payment={p} busy={false}/>)).toContain(`Request ID: ${p.id}`);
 });
 it.each(['category','budgetBucket','allocationMonth'] as const)('3 blocks review when %s is missing or invalid',field=>{
  const p={...row(),[field]:undefined};expect(()=>act(p,'ADVANCE')).toThrow(/classification/);
  const invalid={...row(),[field]:field==='category'?{level1:'made up'}:'invalid'} as PaymentRecord;
  expect(()=>act(invalid,'ADVANCE')).toThrow(/classification/);
 });
 it('4 complete review classification atomically enters REVIEWED and records its actor',()=>{
  const p={...row(),category:undefined,budgetBucket:undefined,allocationMonth:undefined};
  const r=act(p,'CLASSIFY',{category,bucket:'HOSTEL_OPERATING',period});
  expect(r.payment).toMatchObject({status:'REVIEWED',category,budgetBucket:'HOSTEL_OPERATING',allocationMonth:period});
  expect(r.payment.history?.at(-1)).toMatchObject({from:'REQUESTED',to:'REVIEWED',actor:{id:'approver-user'}});
 });
 it('5 failed review mutates no classification, status, history or audit',()=>{
  const p={...row(),category:undefined},s=state(p),before=structuredClone(s);
  expect(()=>applyPaymentAction(s,command(p,'CLASSIFY',{category,bucket:'invalid',period}),profile,'Actor')).toThrow();expect(s).toEqual(before);
 });
 it('6 requester cannot approve their own request, including Owner exception',()=>{
  const p=row('REVIEWED');expect(()=>act(p,'APPROVE',{period},'requester-user')).toThrow(/own payment/);
  expect(()=>applyPaymentAction({...state(p),paymentBudgets:[]},command(p,'APPROVE',{period,exceptionConfirmed:true,exceptionReason:'Owner decision'}),profile,'Owner','requester-user',{propertyId,isOwner:true})).toThrow(/own payment/);
 });
 it('7 role/profile/name switching cannot bypass the immutable session-user ID',()=>{
  const p=row('REVIEWED');for(const label of ['Owner','Executive','Different Name']){
   const switched={...profile,id:`profile-${label}`,label,permissions:'ALL' as const};
   expect(()=>applyPaymentAction(state(p),command(p,'APPROVE',{period}),switched,label,'requester-user',{propertyId,isOwner:true})).toThrow(/own payment/);
  }
 });
 it('8 different authorized user with the same name can approve',()=>expect(act(row('REVIEWED'),'APPROVE',{period}).payment.approval?.actor.id).toBe('approver-user'));
 it('fails closed on missing/conflicting requester identity without fabricating legacy facts',()=>{
  const p={...row('REVIEWED'),requester:undefined};expect(()=>act(p,'APPROVE',{period})).toThrow(/identity/);expect(p.requester).toBeUndefined();
  expect(paymentRequesterId({...row(),history:[{id:'h',action:'CREATE',to:'REQUESTED',at:'old',actor:{id:'conflicting',name:'Old'},policyVersion:'old',evidenceIds:[]}]})).toBeNull();
 });
 it('recovers an existing immutable CREATE actor without assigning new historical requester facts',()=>{
  const p={...row('REVIEWED'),requester:undefined,history:[{id:'h',action:'CREATE' as const,to:'REQUESTED' as const,at:'2026-09-01',actor:{id:'original-requester',name:'Old'},policyVersion:'old',evidenceIds:[]}]};
  expect(paymentRequesterId(p)).toBe('original-requester');expect(act(p,'APPROVE',{period}).payment.requester).toBeUndefined();
 });
 it('9 APPROVED cannot be paid directly or advanced by compatibility scheduling',()=>{
  expect(()=>act(approved(),'RECORD_PAYMENT',settlement)).toThrow(/SCHEDULED/);
  expect(()=>act(approved(),'ADVANCE')).toThrow(/scheduled payment date/);
  expect(ui(approved())).toContain('Schedule payment');expect(ui(approved())).not.toContain('Record paid');
 });
 it.each([undefined,'','2026-02-30','2026-13-01','Today','2026-10-06T16:00:00Z'])('10 rejects missing/non-calendar scheduled date %s',date=>expect(()=>act(approved(),'SCHEDULE',{scheduledPaymentDate:date})).toThrow(/valid scheduled/));
 it('11–13 scheduling persists its own date, actor and timestamp through JSON readback without changing due',()=>{
  const r=act(approved(),'SCHEDULE',{scheduledPaymentDate:'2026-10-19'}),restored=JSON.parse(JSON.stringify(r.state)).payments[0];
  expect(restored).toMatchObject({status:'SCHEDULED',due:'2026-10-20',scheduledPaymentDate:'2026-10-19',scheduledAt:'2026-10-06T16:00:00.000Z',scheduledBy:{id:'approver-user'}});
  expect(restored.history.at(-1)).toMatchObject({action:'SCHEDULE',from:'APPROVED',to:'SCHEDULED',scheduledPaymentDate:'2026-10-19'});expect(ui(restored)).toContain('2026-10-19');
 });
 it('14 no evidence blocks PAID, even if proof is supplied only during the payment call',()=>{
  expect(()=>act(scheduled(),'RECORD_PAYMENT',{...settlement,reference:'New reference'})).toThrow(/supporting/);
  expect(ui(scheduled())).toContain('disabled="">Record paid');
 });
 it.each(['INVOICE','RECEIPT','PAYMENT_PROOF','OTHER'] as const)('15 allows PAID with existing valid %s reference',kind=>expect(act({...scheduled(),evidence:[{...evidence,kind}]},'RECORD_PAYMENT',settlement).payment.status).toBe('PAID'));
 it.each([{}, {...evidence,reference:' '},{...evidence,kind:'FAKE'},{...evidence,provenance:'UPLOADED_FILE'},{...evidence,actor:{id:'',name:'Unknown'}},{...evidence,recordedAt:'unknown'}])('rejects invalid evidence without claiming a file upload %j',record=>{
  expect(validPaymentEvidence(record)).toBe(false);expect(()=>act({...scheduled(),evidence:[record as PaymentEvidence]},'RECORD_PAYMENT',settlement)).toThrow(/supporting/);
 });
 it('16 failed payment is entirely immutable',()=>{
  const p=scheduled(),s=state(p),before=structuredClone(s);expect(()=>applyPaymentAction(s,command(p,'RECORD_PAYMENT',settlement),profile,'Actor')).toThrow();expect(s).toEqual(before);
 });
 it('17 PAID retains readable existing evidence and describes reference versus upload truthfully',()=>{
  const p=act({...scheduled(),evidence:[evidence]},'RECORD_PAYMENT',settlement).payment;
  expect(p.evidence).toEqual([evidence]);const html=renderToStaticMarkup(<PaymentRecordDetails payment={p} busy={false}/>);expect(html).toContain(evidence.reference);expect(html).toContain('not an uploaded file');
 });
 it('18 every successful stage records authenticated actor and timestamp',()=>{
  let r=applyPaymentAction({payments:[],paymentBudgets:[budget]},{action:'CREATE',vendor:'Payee',purpose:'Local only',amount:100,due:'2026-10-20'},profile,'Requester','requester-user');
  const run=(action:string,extra:Record<string,unknown>={})=>r=applyPaymentAction(r.state,command(r.payment,action,extra),profile,'Approver','approver-user');
  run('CLASSIFY',{category,bucket:'HOSTEL_OPERATING',period});run('APPROVE',{period});run('SCHEDULE',{scheduledPaymentDate:'2026-10-19'});run('ADD_EVIDENCE',{kind:'INVOICE',reference:'Invoice INV-001',note:''});run('RECORD_PAYMENT',settlement);run('ADVANCE',{verificationConfirmed:true});
  expect(r.payment.history?.map(h=>h.to)).toEqual(['REQUESTED','REVIEWED','APPROVED','SCHEDULED','SCHEDULED','PAID','VERIFIED']);
  for(const h of r.payment.history!){expect(h.actor.id).toBe(h.action==='CREATE'?'requester-user':'approver-user');expect(h.at).toBe('2026-10-06T16:00:00.000Z');}
 });
 it('19 pure reads preserve historical REVIEWED/APPROVED/PAID facts without dates/evidence fabricated',()=>{
  const rows=['REVIEWED','APPROVED','PAID','VERIFIED'].map(status=>({...row(status as PaymentRecord['status']),category:undefined,budgetBucket:undefined,allocationMonth:undefined,requester:undefined})),before=structuredClone(rows);
  paymentReport(rows,{period:'ALL',basis:'PAID',status:'ALL',category:''},'2026-10-06');for(const p of rows)ui(p);expect(rows).toEqual(before);
 });
 it('20–21 missing budgets still require an explicit Owner exception by a different user',()=>{
  const p=row('REVIEWED'),s={...state(p),paymentBudgets:[]},body=command(p,'APPROVE',{period,exceptionConfirmed:true,exceptionReason:'One current approval'});
  expect(()=>applyPaymentAction(s,body,profile,'Manager','approver-user',{propertyId,isOwner:false})).toThrow(/Owner/);
  expect(applyPaymentAction(s,body,profile,'Owner','approver-user',{propertyId,isOwner:true}).payment.approval?.exception?.authority).toBe('OWNER');
 });
 it('22 reports reconcile paid amount and preserve original requested amount',()=>{
  const p=act({...scheduled(),evidence:[evidence]},'RECORD_PAYMENT',settlement).payment;
  expect(paymentReport([p],{period:'ALL',basis:'PAID',status:'ALL',category:''},'2026-10-06')).toMatchObject({requestsTotal:100,recordedPaidTotal:90,unpaidTotal:0});
 });
 it('23 payment transitions preserve cash workflow and every unrelated canonical value',()=>{
  const p={...scheduled(),evidence:[evidence]},s=state(p),r=applyPaymentAction(s,command(p,'RECORD_PAYMENT',settlement),profile,'Actor');const canonical=r.state as Record<string,unknown>;expect(canonical.cashRequests).toEqual(s.cashRequests);expect(canonical.tasks).toEqual(s.tasks);
 });
 it('24 stale expected status and foreign-property actions are rejected before persistence',()=>{
  const p=approved();expect(()=>applyPaymentAction(state(p),{...command(p,'SCHEDULE',{scheduledPaymentDate:'2026-10-19'}),expectedStatus:'REQUESTED'},profile,'Actor')).toThrow(/changed/);
  expect(()=>act({...p,propertyId:'foreign'},'SCHEDULE',{scheduledPaymentDate:'2026-10-19'})).toThrow(/another property/);
 });
 it('granular scheduling uses existing resolution capability and never adds approval authority',()=>{
  const recorder={...profile,permissions:['PAYMENT_RESOLUTION_RECORD']} as AccessProfile;
  expect(paymentAuthority(recorder)).toMatchObject({schedule:true,pay:true,approve:false,classify:false});
  expect(()=>applyPaymentAction(state(approved()),command(approved(),'SCHEDULE',{scheduledPaymentDate:'2026-10-19'}),{...profile,permissions:['PAYMENT_REQUEST_APPROVE']},'Actor')).toThrow(PaymentActionError);
 });
});
