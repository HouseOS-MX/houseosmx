import {startTestDraftSession} from './helpers/staff-draft-session';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import MoneyPage from '@/app/operations/money/page';
import {PaymentRequestForm} from '@/components/PaymentRequestForm';
import {applyPaymentAction} from '@/server/payment-action';
import {paymentAuthority} from '@/domain/payment-authority';
import type {AccessProfile} from '@/config/access/permissions';
import type {PaymentRecord} from '@/domain/types';

const fixture=vi.hoisted(()=>({profile:null as unknown,query:new URLSearchParams(),cashRequests:[]}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:fixture.profile,user:{id:(fixture.profile as AccessProfile)?.id},verification:'AUTHENTICATED'})}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{cashRequests:fixture.cashRequests},addAudit:vi.fn()})}));
vi.mock('next/navigation',()=>({useSearchParams:()=>fixture.query}));
vi.mock('@/components/HistoricalFinancialPanel',()=>({HistoricalFinancialPanel:()=>null}));
vi.mock('@/components/MonthlyPaymentBudgets',()=>({MonthlyPaymentBudgets:()=>null}));
vi.mock('@/components/PaymentReport',()=>({PaymentReport:()=>null}));

const propertyId='8335835769864192';
let profile:AccessProfile,view:ReactTestRenderer|undefined,state:Record<string,unknown>,revision:number;
let postCount:number,failCode:number,failRead:boolean,releasePost:(()=>void)|undefined,holdPost:boolean;
const fields={vendor:'Synthetic local payee',amount:'123.45',due:'2026-10-25',purpose:'Isolated creation acceptance'};
const focus=vi.fn();
const text=()=>JSON.stringify(view!.toJSON());
const button=(label:string)=>view!.root.findAllByType('button').find(b=>b.children.includes(label))!;
const editor=()=>view!.root.findByType(PaymentRequestForm);
const submit=()=>view!.root.findByProps({'aria-label':'Payment request form'}).props.onSubmit({preventDefault(){},currentTarget:fields});
async function mount(){await act(async()=>{view=create(<MoneyPage/>,{createNodeMock:()=>({focus})})});}
async function open(){await act(async()=>button('+ Payment request').props.onClick());}

beforeEach(()=>{startTestDraftSession();
 profile={id:'local-manager',label:'General Manager',mode:'USER',permissions:'ALL',properties:[propertyId]};fixture.profile=profile;fixture.query=new URLSearchParams('tab=payments');
 state={payments:[],auditTrail:[],tasks:[{id:'protected-obligation'}]};revision=7;postCount=0;failCode=0;failRead=false;holdPost=false;releasePost=undefined;focus.mockClear();
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{location:{search:'?tab=payments'},history:{replaceState:vi.fn((_a,_b,url:string)=>{fixture.query=new URLSearchParams(url.slice(1));window.location.search=url})},addEventListener:vi.fn(),removeEventListener:vi.fn(),setInterval:vi.fn(),clearInterval:vi.fn()});
 vi.stubGlobal('FormData',class {constructor(private fields:Record<string,string>){}get(key:string){return this.fields[key]}});
 vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
  if(String(input)==='/api/shared/house')return Response.json({state:{cashRequests:[]}});
  if(String(input)==='/api/revenue/opportunities')return Response.json({ok:false,error:'Synthetic provider unavailable'},{status:503});
  if(String(input)!=='/api/money/payments')throw Error('Unexpected isolated request');
  let payment:PaymentRecord|undefined;
  if(init?.method==='POST'){
   postCount++;
   if(holdPost)await new Promise<void>(resolve=>{releasePost=resolve});
   if(failCode)return Response.json({ok:false,error:'Synthetic save rejected. Nothing was saved.'},{status:failCode});
   const body=JSON.parse(String(init.body));
   if(body.expectedRevision!==revision)return Response.json({ok:false,error:'Shared state changed. Nothing was saved.'},{status:409});
   const result=applyPaymentAction(state,body,profile,profile.label,profile.id,{propertyId,isOwner:profile.label==='Owner'});state=result.state;payment=result.payment;revision++;
  }else if(failRead)return Response.json({ok:false,error:'Synthetic canonical read unavailable'},{status:503});
  return Response.json({ok:true,revision,payments:state.payments,budgets:[],propertyId,actorId:profile.id,authority:paymentAuthority(profile,profile.label==='Owner'),...(payment?{payment}:{})});
 }));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals();});

describe('Payment Queue request opening and canonical creation',()=>{
 it.each(['General Manager','Owner','Requester'])('%s opens the existing form in Payment Queue with focus and no policy change',async role=>{
  profile.label=role;if(role==='Requester')profile.permissions=['PAYMENT_REQUEST_CREATE'];
  await mount();expect(button('+ Payment request').props.disabled).toBe(false);await open();
  const region=view!.root.findByProps({'aria-label':'New payment request'});
  expect(region.parent!.findAllByType('h3').some(h=>h.children.includes('Payment queue'))).toBe(true);
  expect(editor().props.autoFocus).toBe(true);expect(button('+ Payment request').props['aria-expanded']).toBe(true);
  await open();expect(view!.root.findAllByType(PaymentRequestForm)).toHaveLength(1);expect(postCount).toBe(0);
  await act(async()=>{await submit()});expect((state.payments as PaymentRecord[])).toHaveLength(1);expect(postCount).toBe(1);
 });
 it('explains denied creation and preserves server denial for a classification-only role',async()=>{
  profile.permissions=['PAYMENT_REQUEST_EDIT'];await mount();
  expect(button('+ Payment request').props.disabled).toBe(true);expect(button('+ Payment request').props['aria-describedby']).toBe('payment-request-permission');
  expect(text()).toContain('Your current access does not allow creating payment requests.');expect(view!.root.findAllByType(PaymentRequestForm)).toHaveLength(0);
  expect(()=>applyPaymentAction(state,{action:'CREATE',...fields,amount:123.45},profile,'Reviewer',profile.id,{propertyId,isOwner:false})).toThrow(/authority/);
 });
 it.each([403,409,503])('HTTP %i keeps the same mounted editor and displays rejection beside it',async code=>{
  await mount();await open();const original=editor();failCode=code;
  await act(async()=>{await submit()});
  expect(editor()).toBe(original);expect(text()).toContain('Synthetic save rejected. Nothing was saved.');expect(state.payments).toEqual([]);expect(postCount).toBe(1);
  expect(view!.root.findByProps({role:'alert'}).parent).toBe(view!.root.findByProps({'aria-label':'New payment request'}).parent);
 });
 it('retains the mounted draft even when the rejection refresh is also unavailable',async()=>{
  await mount();await open();const original=editor();failCode=503;failRead=true;
  await act(async()=>{await submit()});expect(editor()).toBe(original);expect(editor().props.busy).toBe(true);expect(text()).toContain('Canonical refresh is unavailable');expect(state.payments).toEqual([]);
 });
 it('serializes rapid duplicate submissions, creates one audited request, and finds it after refresh',async()=>{
  await mount();await open();holdPost=true;let first:Promise<void>;
  await act(async()=>{first=submit();await submit()});expect(postCount).toBe(1);expect(button('Saving…').props.disabled).toBe(true);
  await act(async()=>{releasePost!();await first!});
  expect(postCount).toBe(1);expect(revision).toBe(8);expect((state.payments as PaymentRecord[])).toHaveLength(1);
  const payment=(state.payments as PaymentRecord[])[0];expect(payment).toMatchObject({status:'REQUESTED',requester:{id:profile.id},vendor:fields.vendor});
  expect(payment.history?.map(h=>h.action)).toEqual(['CREATE']);expect((state.auditTrail as unknown[])).toHaveLength(1);expect(state.tasks).toEqual([{id:'protected-obligation'}]);
  expect(view!.root.findAllByType(PaymentRequestForm)).toHaveLength(0);expect(text()).toContain('Saved request · found in canonical Payments');expect(focus).toHaveBeenCalled();
  await act(async()=>view!.unmount());view=undefined;await mount();expect(text()).toContain(fields.vendor);expect(text()).toContain('Saved request · found in canonical Payments');expect(postCount).toBe(1);
 });
 it('the same draft can retry explicitly after a failed save without automatic duplicate writes',async()=>{
  await mount();await open();failCode=503;await act(async()=>{await submit()});expect(postCount).toBe(1);
  failCode=0;await act(async()=>{await submit()});expect(postCount).toBe(2);expect((state.payments as PaymentRecord[])).toHaveLength(1);expect(view!.root.findAllByType(PaymentRequestForm)).toHaveLength(0);
 });
 it('cancel closes only the local form and makes no payment write',async()=>{await mount();await open();await act(async()=>button('Cancel').props.onClick());expect(view!.root.findAllByType(PaymentRequestForm)).toHaveLength(0);expect(postCount).toBe(0);});
});

