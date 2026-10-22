import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {usePaymentActions} from '@/lib/use-payment-actions';
import {PaymentBudgetReview} from '@/components/PaymentBudgetReview';
import {applyPaymentAction} from '@/server/payment-action';
import {paymentAuthority} from '@/domain/payment-authority';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import type {AccessProfile} from '@/config/access/permissions';
import type {PaymentRecord} from '@/domain/types';

const propertyId='isolated-property';
const category=expenseTaxonomy[0];
const reviewed=():PaymentRecord=>({id:'SYNTHETIC-ORDERING',propertyId,vendor:'Synthetic payee',purpose:'Isolated ordering regression',amount:100,due:'2026-10-25',owner:'Requester',requester:{id:'synthetic-requester',name:'Requester'},status:'REVIEWED',category,budgetBucket:'HOSTEL_OPERATING',allocationMonth:'2026-10'});
let view:ReactTestRenderer|undefined,actions:ReturnType<typeof usePaymentActions>;
let state:Record<string,unknown>,revision:number,profile:AccessProfile,actorId:string;
let holdRead:boolean,pendingReads:Array<(response:Response)=>void>,heldResponse:Response,postCount:number,saveCount:number,failCode:number,failRefresh:boolean;
const snapshot=()=>({ok:true,revision,payments:structuredClone(state.payments),budgets:[],propertyId,actorId,authority:paymentAuthority(profile)});
function Editor({token=''}:{token?:string}){
 actions=usePaymentActions(token);
 return <>{actions.error&&<p role="alert">{actions.error}</p>}{actions.notice&&<p role="status">{actions.notice}</p>}{actions.data?.payments.map(payment=><PaymentBudgetReview key={JSON.stringify([payment.id,payment.category,payment.budgetBucket,payment.allocationMonth,payment.approval?.at])} payment={payment} payments={actions.data!.payments} budgets={actions.data!.budgets} propertyId={actions.data!.propertyId} authority={actions.data!.authority} actorId={actions.data!.actorId} actions={actions}/>)}</>;
}
async function mount(){await act(async()=>{view=create(<Editor/>)});}
async function refresh(token:string){await act(async()=>{view!.update(<Editor token={token}/>)});}
async function approve(){await act(async()=>{await actions.approve(actions.data!.payments[0])});}
const text=()=>JSON.stringify(view!.toJSON());
beforeEach(()=>{
 state={payments:[reviewed()],auditTrail:[],tasks:[{id:'protected-task'}]};revision=7;actorId='synthetic-approver';
 profile={id:'synthetic-profile',label:'Manager',mode:'USER',permissions:['MONEY_CONTROL'],properties:[propertyId]};
 holdRead=false;pendingReads=[];postCount=0;saveCount=0;failCode=0;failRefresh=false;
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
  if(String(input)!=='/api/money/payments')throw new Error('External requests are prohibited in this isolated test');
  if(init?.method!=='POST'){
   if(failRefresh)return Response.json({ok:false,error:'Synthetic read unavailable'},{status:503});
   const response=Response.json(snapshot());
   if(holdRead){heldResponse=response;return new Promise<Response>(resolve=>pendingReads.push(resolve));}
   return response;
  }
  postCount++;
  if(failCode)return Response.json({ok:false,error:'Synthetic approval rejected. Nothing was saved.'},{status:failCode});
  const body=JSON.parse(String(init.body));
  if(body.expectedRevision!==revision)return Response.json({ok:false,error:'Shared state changed. Nothing was saved.'},{status:409});
  try{
   const result=applyPaymentAction(state,body,profile,'Synthetic approver',actorId,{propertyId,isOwner:false});
   state=result.state;revision++;saveCount++;
   return Response.json({...snapshot(),payment:result.payment});
  }catch(error){return Response.json({ok:false,error:(error as Error).message},{status:403});}
 }));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals();});

describe('canonical payment snapshot ordering',()=>{
 it('does not let a delayed REVIEWED GET replace a confirmed APPROVED mutation',async()=>{
  await mount();holdRead=true;await refresh('overlap');
  await approve();expect(actions.data!.revision).toBe(8);expect(text()).toContain('Payment pending');
  expect(text()).toContain('PAYMENT PENDING saved to shared payments');
  await act(async()=>{pendingReads.shift()!(heldResponse)});
  expect(actions.data!.revision).toBe(8);expect(actions.data!.payments[0].status).toBe('APPROVED');
  expect(view!.root.findAllByProps({'aria-label':'Review and approve SYNTHETIC-ORDERING'})).toHaveLength(0);
  expect((state.payments as PaymentRecord[])[0].history?.filter(h=>h.action==='APPROVE')).toHaveLength(1);
  expect(saveCount).toBe(1);
 });
 it('accepts a newer canonical refresh after approval and survives remount for a second authorized actor',async()=>{
  await mount();await approve();holdRead=false;await refresh('fresh');
  expect(actions.data!.payments[0].status).toBe('APPROVED');
  await act(async()=>view!.unmount());view=undefined;actorId='synthetic-second-approver';await mount();
  expect(actions.data!.actorId).toBe(actorId);expect(text()).toContain('Payment pending');expect(saveCount).toBe(1);
  expect(state.tasks).toEqual([{id:'protected-task'}]);
 });
 it('accepts equal-revision refreshes without assuming status order',async()=>{
  await mount();await approve();await refresh('same-revision');
  expect(actions.data!.revision).toBe(8);expect(actions.data!.payments[0].status).toBe('APPROVED');
 });
 it('accepts a later server revision even if the payment status has not changed',async()=>{
  await mount();await approve();revision=12;await refresh('newer');expect(actions.data!.revision).toBe(12);
 });
 it.each([403,409,503])('preserves edited form values and shows a genuine HTTP %i approval error',async code=>{
  await mount();const original=view!.root.findByType(PaymentBudgetReview);
  const month=()=>view!.root.findAllByType('input').find(n=>n.props.type==='month')!;
  await act(async()=>month().props.onChange({target:{value:'2026-11'}}));failCode=code;
  await approve();expect(text()).toContain('Synthetic approval rejected. Nothing was saved.');
  expect(month().props.value).toBe('2026-11');expect(view!.root.findByType(PaymentBudgetReview)).toBe(original);
  expect(actions.data!.payments[0].status).toBe('REVIEWED');expect(saveCount).toBe(0);expect(actions.notice).toBe('');
 });
 it('does not issue a second concurrent approval or create duplicate history',async()=>{
  await mount();const p=actions.data!.payments[0];
  await act(async()=>{await Promise.all([actions.approve(p),actions.approve(p)])});
  expect(postCount).toBe(1);expect(saveCount).toBe(1);expect((state.payments as PaymentRecord[])[0].history?.filter(h=>h.action==='APPROVE')).toHaveLength(1);
 });
 it('retains the revision floor while payments are hidden after failed canonical recovery',async()=>{
  await mount();holdRead=true;await refresh('old-read');await approve();failCode=503;failRefresh=true;
  await act(async()=>{await actions.schedule(actions.data!.payments[0],'2026-10-26')});
  expect(actions.data).toBeNull();expect(text()).toContain('payments are hidden until reloaded');
  await act(async()=>{pendingReads.shift()!(heldResponse)});
  expect(actions.data).toBeNull();expect(saveCount).toBe(1);
  holdRead=false;failRefresh=false;await refresh('recovery');expect(actions.data!.payments[0].status).toBe('APPROVED');
 });
 it('does not use one actor or property revision as authority for a different scope',async()=>{
  await mount();await approve();actorId='synthetic-requester';revision=3;profile={...profile,permissions:['PAYMENT_REQUEST_CREATE']};
  await refresh('changed-actor');expect(actions.data!.actorId).toBe(actorId);expect(actions.data!.authority.approve).toBe(false);expect(actions.data!.revision).toBe(3);
 });
 it('keeps self-approval and unauthorized approval denied by the unchanged server action',async()=>{
  actorId='synthetic-requester';await mount();await approve();expect(text()).toContain('own payment');expect(saveCount).toBe(0);
  actorId='synthetic-unprivileged';profile={...profile,permissions:['PAYMENT_REQUEST_CREATE']};await refresh('requester');await approve();
  expect(saveCount).toBe(0);expect(actions.data!.payments[0].status).toBe('REVIEWED');expect(actions.notice).toBe('');
 });
});
