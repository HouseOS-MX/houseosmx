import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {AccessGate} from '@/components/AccessGate';
import {PaymentBudgetReview} from '@/components/PaymentBudgetReview';
import {usePaymentActions} from '@/lib/use-payment-actions';
import {applyPaymentAction} from '@/server/payment-action';
import {paymentAuthority} from '@/domain/payment-authority';
import type {AccessProfile} from '@/config/access/permissions';
import type {PaymentRecord} from '@/domain/types';

const propertyId='8335835769864192';
const profile:AccessProfile={id:'local-approver',label:'Manager',mode:'USER',permissions:['MONEY_CONTROL'],properties:[propertyId]};
const requested=():PaymentRecord=>({id:'LOCAL-A-M1R2',propertyId,vendor:'Isolated payee',purpose:'Local regression only',amount:200,due:'2026-10-20',owner:'Requester',requester:{id:'local-requester',name:'Requester'},status:'REQUESTED'});
let view:ReactTestRenderer|undefined,listeners:Record<string,()=>void>,poll:()=>void;
let status:()=>Promise<Response>,user:{id:string;userCode:string;displayName:string;role:string;active:boolean};
let state:Record<string,unknown>,revision:number,writeCalls:number;
const authenticated=()=>Response.json({authenticated:true,user,profile,needsBootstrap:false});
function PaymentEditor(){
 const actions=usePaymentActions();
 return <>{actions.error&&<p role="alert">{actions.error}</p>}{actions.notice&&<p role="status">{actions.notice}</p>}{actions.data&&actions.data.payments.map(payment=><PaymentBudgetReview key={JSON.stringify([payment.id,payment.category,payment.budgetBucket,payment.allocationMonth,payment.approval?.at])} payment={payment} payments={actions.data!.payments} budgets={actions.data!.budgets} propertyId={propertyId} authority={actions.data!.authority} actorId={actions.data!.actorId} actions={actions}/>)}</>;
}
const text=()=>JSON.stringify(view!.toJSON());
const form=()=>view!.root.findByProps({'aria-label':'Review and approve LOCAL-A-M1R2'});
const month=()=>view!.root.findAllByType('input').find(node=>node.props.type==='month')!;
const bucket=()=>view!.root.findAllByType('select').find(node=>node.props.value===''||node.props.value==='BAR_FIXED')!;
async function edit(){
 await act(async()=>{view=create(<AccessGate><PaymentEditor/></AccessGate>)});
 for(const [name,value] of [['expenseLevel1','Operations'],['expenseLevel2','Bar'],['expenseLevel3','DJ']])await act(async()=>view!.root.findAllByType('select').find(node=>node.props.name===name)!.props.onChange({target:{value}}));
 await act(async()=>{bucket().props.onChange({target:{value:'BAR_FIXED'}});month().props.onChange({target:{value:'2026-11'}})});
}
beforeEach(()=>{
 user={id:'local-approver',userCode:'82',displayName:'Local approver',role:'General Manager',active:true};
 listeners={};state={payments:[requested()]};revision=7;writeCalls=0;status=async()=>authenticated();
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{location:{origin:'http://house.test'},setInterval:vi.fn((callback:()=>void)=>{poll=callback;return 1}),clearInterval:vi.fn(),addEventListener:vi.fn((name:string,callback:()=>void)=>listeners[name]=callback),removeEventListener:vi.fn()});
 vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
  if(String(input)==='/api/auth/status')return status();
  if(String(input)!=='/api/money/payments')throw new Error('Unexpected local request');
  let payment:PaymentRecord|undefined;
  if(init?.method==='POST'){
   writeCalls++;const body=JSON.parse(String(init.body));
   if(body.expectedRevision!==revision)return Response.json({ok:false,error:'Shared state changed. Nothing was saved.'},{status:409});
   const result=applyPaymentAction(state,body,profile,user.displayName,user.id,{propertyId,isOwner:false});state=result.state;payment=result.payment;revision++;
  }
  return Response.json({ok:true,revision,payments:state.payments,budgets:[],propertyId,actorId:user.id,authority:paymentAuthority(profile),...(payment?{payment}:{})});
 }));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals();});

describe('A-M1 payment editor with B3 session verification',()=>{
 it.each([401,403,503,520,521])('retains unsaved classification through HTTP %i, blocks writes, and recovers into one canonical approval',async code=>{
  await edit();status=async()=>Response.json({error:'Local simulated verification interruption'},{status:code});
  await act(async()=>listeners.focus());
  expect(text()).toContain('verification temporarily unavailable');expect(text()).not.toContain('Enter the house.');
  expect(view!.root.findByProps({className:'session-work-paused'}).props.inert).toBe(true);
  expect(bucket().props.value).toBe('BAR_FIXED');expect(month().props.value).toBe('2026-11');
  // Invoke the handler directly to prove the write interlock also covers non-click submissions.
  await act(async()=>form().props.onSubmit({preventDefault(){}}));
  expect(writeCalls).toBe(0);expect((state.payments as PaymentRecord[])[0].status).toBe('REQUESTED');
  expect(text()).toContain('Changes were not saved');expect(text()).not.toContain('saved to shared payments');
  expect(bucket().props.value).toBe('BAR_FIXED');expect(month().props.value).toBe('2026-11');
  status=async()=>authenticated();await act(async()=>view!.root.findAllByType('button').find(node=>node.children.includes('Retry verification'))!.props.onClick());
  expect(text()).not.toContain('verification temporarily unavailable');expect(bucket().props.value).toBe('BAR_FIXED');expect(month().props.value).toBe('2026-11');
  await act(async()=>form().props.onSubmit({preventDefault(){}}));
  expect(writeCalls).toBe(1);expect(revision).toBe(8);
  const saved=(state.payments as PaymentRecord[])[0];
  expect(saved).toMatchObject({status:'APPROVED',budgetBucket:'BAR_FIXED',allocationMonth:'2026-11',category:{level1:'Operations',level2:'Bar',level3:'DJ'}});
  expect(saved.history?.map(entry=>entry.action)).toEqual(['CLASSIFY','APPROVE']);expect(saved.scheduledPaymentDate).toBeUndefined();
  expect(text()).toContain('PAYMENT PENDING saved to shared payments');
  await act(async()=>view!.unmount());view=undefined;
  await act(async()=>{view=create(<AccessGate><PaymentEditor/></AccessGate>)});
  expect(text()).toContain('Payment pending');expect(text()).toContain('Local approver');expect(writeCalls).toBe(1);
 });
 it('a confirmed negative session removes the unsaved payment editor instead of granting recovery authority',async()=>{
  await edit();status=async()=>Response.json({authenticated:false,user:null,profile:null,needsBootstrap:false});await act(async()=>poll());
  expect(text()).toContain('Your session has ended');expect(view!.root.findAllByProps({'aria-label':'Review and approve LOCAL-A-M1R2'})).toHaveLength(0);expect(writeCalls).toBe(0);
 });
 it('a different immutable user receives a fresh editor without the prior user’s unsaved allocation',async()=>{
  await edit();user={...user,id:'local-second-approver'};await act(async()=>poll());
  expect(month().props.value).toBe('2026-10');expect(bucket().props.value).toBe('');expect(writeCalls).toBe(0);
 });
});
