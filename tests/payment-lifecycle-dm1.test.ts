import {describe,it,expect,vi,afterEach} from 'vitest';
import {applyPaymentAction} from '@/server/payment-action';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import {monthlyBudgetPosition} from '@/domain/payment-budget';
import {paymentStatusLabel} from '@/domain/payment-governance';
import type {AccessProfile} from '@/config/access/permissions';
import type {PaymentRecord} from '@/domain/types';

const propertyId='8335835769864192',period='2026-10',category=expenseTaxonomy.find(c=>c.level3==='Reception Staff Wages')!;
const approver:AccessProfile={id:'approver',label:'Manager',mode:'USER',permissions:['MONEY_CONTROL'],properties:[propertyId]};
const requester={...approver,id:'requester',permissions:['PAYMENT_REQUEST_CREATE']} as AccessProfile;
const requested=():PaymentRecord=>({id:'LOCAL-DM1',propertyId,vendor:'Local isolated payee',purpose:'Isolated workflow only',amount:200,due:'2026-10-20',owner:'Requester',requester:{id:'requester',name:'Requester'},createdAt:'2026-10-10T16:00:00Z',status:'REQUESTED',history:[{id:'create',action:'CREATE',to:'REQUESTED',at:'2026-10-10T16:00:00Z',actor:{id:'requester',name:'Requester'},policyVersion:'historical',evidenceIds:[]}]});
const reviewed=():PaymentRecord=>({...requested(),status:'REVIEWED',category,budgetBucket:'HOSTEL_OPERATING',allocationMonth:period,history:[...requested().history!,{id:'review',action:'CLASSIFY',from:'REQUESTED',to:'REVIEWED',at:'2026-10-11T16:00:00Z',actor:{id:'reviewer',name:'Reviewer'},policyVersion:'historical',evidenceIds:[],categoryAfter:category,budgetBucket:'HOSTEL_OPERATING',allocationMonth:period}]});
const review={category,bucket:'HOSTEL_OPERATING',period};
const pay={paidAmount:200,paidDate:'2026-10-14',reference:'LOCAL-REFERENCE-ONLY',note:'No funds moved'};
function act(payment:PaymentRecord,action:string,fields:Record<string,unknown>={},state:Record<string,unknown>={},profile=approver,actorId=profile.id){
 return applyPaymentAction({payments:[payment],...state},{action,paymentId:payment.id,expectedStatus:payment.status,...fields},profile,'Local operator',actorId,{propertyId,isOwner:false});
}
afterEach(()=>vi.useRealTimers());

describe('D-M1 payment request lifecycle',()=>{
 it('A creates a request without a budget, with immutable server requester identity',()=>{
  const result=applyPaymentAction({payments:[]},{action:'CREATE',vendor:'Payee',amount:200,purpose:'Purpose',due:'2026-10-20'},requester,'Requester','requester',{propertyId,isOwner:false});
  expect(result.payment).toMatchObject({status:'REQUESTED',requester:{id:'requester'},amount:200});expect(result.state).not.toHaveProperty('paymentBudgets');
 });
 it('B/C combines review and approval in one result with two separate audit entries',()=>{
  const original=requested(),before=structuredClone(original),result=act(original,'APPROVE',review);
  expect(result.payment.status).toBe('APPROVED');expect(result.payment.history?.map(h=>h.action)).toEqual(['CREATE','CLASSIFY','APPROVE']);
  expect(result.payment.history?.slice(-2)).toMatchObject([{from:'REQUESTED',to:'REVIEWED',actor:{id:'approver'},categoryAfter:category},{from:'REVIEWED',to:'APPROVED',actor:{id:'approver'}}]);
  expect(new Set(result.payment.history?.map(h=>h.id)).size).toBe(3);expect(result.state.payments).toEqual([result.payment]);expect(original).toEqual(before);
 });
 it.each([undefined,[],[{id:'b',propertyId,period,bucket:'HOSTEL_OPERATING',amount:1,revision:1,history:[]}]])('D/E approval is independent of missing or exceeded budget %j',paymentBudgets=>{
  const result=act(reviewed(),'APPROVE',{},paymentBudgets===undefined?{}:{paymentBudgets});
  expect(result.payment.approval).toMatchObject({actor:{id:'approver'},allocation:{propertyId,period,bucket:'HOSTEL_OPERATING',category}});
  expect(result.payment.approval).not.toHaveProperty('position');expect(result.payment.approval).not.toHaveProperty('exception');
 });
 it('a malformed budget cannot become a payment authorization gate or be overwritten',()=>{
  const state={paymentBudgets:'unavailable'};
  expect((act(reviewed(),'APPROVE',{},state).state as Record<string,unknown>).paymentBudgets).toBe('unavailable');
 });
 it.each(['Owner','General Manager','Operations Manager'])('F the permanent requester cannot approve while acting as %s',label=>{
  const p=requested(),before=structuredClone(p);
  expect(()=>act(p,'APPROVE',review,{}, {...approver,label},'requester')).toThrow(/own payment/);expect(p).toEqual(before);
 });
 it('G approval and classification authority remain independently enforced',()=>{
  expect(()=>act(requested(),'APPROVE',review,{},requester)).toThrow(/authority/);
  const approveOnly={...approver,permissions:['PAYMENT_REQUEST_APPROVE']} as AccessProfile;
  expect(()=>act(requested(),'APPROVE',review,{},approveOnly)).toThrow(/authority/);
  expect(act(reviewed(),'APPROVE',{}, {},approveOnly).payment.status).toBe('APPROVED');
  expect(()=>act(reviewed(),'APPROVE',{...review,period:'2026-11'}, {},approveOnly)).toThrow(/authority/);
 });
 it('H/I approval immediately enters payment pending with no invented intended date',()=>{
  const p=act(requested(),'APPROVE',review).payment;
  expect(paymentStatusLabel(p)).toBe('PAYMENT PENDING');expect(p.scheduledPaymentDate).toBeUndefined();expect(p.paidAt).toBeUndefined();
 });
 it('J/K records full payment and inline evidence from APPROVED and closes without VERIFIED',()=>{
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-14T16:00:00Z'));
  const p=act(requested(),'APPROVE',review).payment,result=act(p,'RECORD_PAYMENT',pay);
  expect(result.payment).toMatchObject({status:'PAID',paidAt:pay.paidDate,paidAmount:200,paymentRecordedBy:{id:'approver'}});
  expect(result.payment.evidence?.[0]).toMatchObject({kind:'PAYMENT_PROOF',reference:pay.reference,actor:{id:'approver'},provenance:'OPERATOR_REFERENCE'});
  expect(paymentStatusLabel(result.payment)).toBe('PAID / CLOSED');expect(result.payment.verification).toBeUndefined();expect(result.payment.approval).toEqual(p.approval);
 });
 it.each([0,100,199.99,200.01,NaN,Infinity])('L incomplete or excess settlement %s cannot close the obligation',paidAmount=>{
  const p=act(reviewed(),'APPROVE').payment,before=structuredClone(p);
  expect(()=>act(p,'RECORD_PAYMENT',{...pay,paidAmount})).toThrow(/full approved/);expect(p).toEqual(before);
 });
 it('M sanitized MXN 200 REVIEWED October fixture proceeds without another classification save or budget',()=>{
  const original=reviewed(),result=act(original,'APPROVE');
  expect(result.payment.history?.slice(0,2)).toEqual(original.history);expect(result.payment.history?.map(h=>h.action)).toEqual(['CREATE','CLASSIFY','APPROVE']);expect(result.payment.category).toEqual(original.category);
  expect(act(result.payment,'RECORD_PAYMENT',pay).payment.status).toBe('PAID');
 });
 it.each(['APPROVED','SCHEDULED'] as const)('N historical %s can be processed without budget snapshot or fabricated schedule',status=>{
  const original={...reviewed(),status},before=structuredClone(original),result=act(original,'RECORD_PAYMENT',pay);
  expect(result.payment.status).toBe('PAID');expect(result.payment.history?.slice(0,original.history!.length)).toEqual(original.history);expect(result.payment.approval).toBeUndefined();expect(result.payment.scheduledPaymentDate).toBeUndefined();expect(original).toEqual(before);
 });
 it.each(['PAID','VERIFIED'] as const)('O cannot reapprove or pay a historical %s record again',status=>{
  const p={...reviewed(),status,paidAmount:150,paidAt:'2026-09-01'},before=structuredClone(p);
  expect(()=>act(p,'APPROVE')).toThrow(/Existing approvals/);expect(()=>act(p,'RECORD_PAYMENT',pay)).toThrow(/pending/);expect(p).toEqual(before);expect(paymentStatusLabel(p)).not.toBe('PAID / CLOSED');expect(paymentStatusLabel(p)).toContain('historical settlement unconfirmed');
 });
 it('P/Q explicit allocation reports commitments and paid expenses separately; absence is null, not zero',()=>{
  const p=act(reviewed(),'APPROVE').payment,approval=structuredClone(p.approval);
  expect(monthlyBudgetPosition([p],[],propertyId,period,'HOSTEL_OPERATING')).toMatchObject({budget:null,actual:0,committed:200,remainingAfter:null,overage:null,result:'NO_BUDGET_DEFINED'});
  const budget={id:'b',propertyId,period,bucket:'HOSTEL_OPERATING' as const,amount:100,revision:1,history:[]};
  expect(monthlyBudgetPosition([p],[budget],propertyId,period,'HOSTEL_OPERATING')).toMatchObject({committed:200,remainingAfter:-100,overage:100,result:'OVER_BUDGET'});
  const paid=act(p,'RECORD_PAYMENT',pay).payment;
  expect(monthlyBudgetPosition([paid],[budget],propertyId,period,'HOSTEL_OPERATING')).toMatchObject({actual:200,committed:0,overage:100});expect(p.approval).toEqual(approval);
 });
 it('U property isolation and accounting taxonomy remain enforced',()=>{
  expect(()=>act({...requested(),propertyId:'foreign'},'APPROVE',review)).toThrow(/another property/);
  expect(()=>act(requested(),'APPROVE',{...review,category:{level1:'invented'}})).toThrow(/taxonomy/);
  expect(()=>act(requested(),'APPROVE',{...review,category:expenseTaxonomy.find(c=>c.level3==='Beer'),bucket:'BAR_FIXED'})).toThrow(/Alcohol/);
 });
 it('an intended date remains optional and can be updated without changing due or approval',()=>{
  const p=act(reviewed(),'APPROVE').payment,scheduled=act(p,'SCHEDULE',{scheduledPaymentDate:'2026-10-16'}).payment;
  const updated=act(scheduled,'SCHEDULE',{scheduledPaymentDate:'2026-10-17'}).payment;
  expect(updated).toMatchObject({due:p.due,scheduledPaymentDate:'2026-10-17',approval:p.approval});expect(paymentStatusLabel(updated)).toBe('PAYMENT PENDING');
 });
 it('keeps existing legacy decision snapshots and history when recording payment',()=>{
  const p={...reviewed(),status:'APPROVED' as const,approval:{actor:{id:'historical',name:'Original approver'},at:'2026-10-11',policyVersion:'old',position:{propertyId,period,bucket:'HOSTEL_OPERATING',category,currency:'MXN',budgetId:null,budgetRevision:null,budget:null,actual:0,committed:0,request:200,remainingBefore:null,projected:200,remainingAfter:null,overage:null,result:'NO_BUDGET_DEFINED',incompletePaymentIds:[]},exception:{authority:'OWNER',reason:'Historical decision'}}} as PaymentRecord;
  const before=structuredClone(p);expect(act(p,'RECORD_PAYMENT',pay).payment.approval).toEqual(before.approval);expect(p).toEqual(before);
 });
});
