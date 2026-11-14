import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({query:new URLSearchParams(),profile:null as any,verification:'AUTHENTICATED',fetch:vi.fn(),interval:vi.fn(),clear:vi.fn(),pendingExpense:null as any,pendingPayment:null as any}));
vi.mock('next/navigation',()=>({useSearchParams:()=>f.query}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-owner',role:'Owner'},profile:f.profile,verification:f.verification})}));
const cash:any[]=[];
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{cashRequests:cash},addAudit:()=>{throw Error('Financial writes prohibited')}})}));
vi.mock('@/components/HistoricalFinancialPanel',()=>({HistoricalFinancialPanel:()=>null}));
vi.mock('@/components/PaymentReport',()=>({PaymentReport:()=>null}));
vi.mock('@/components/MonthlyPaymentBudgets',()=>({MonthlyPaymentBudgets:()=> <h3>Monthly budgets</h3>}));
import MoneyPage from '@/app/operations/money/page';
const propertyId='8335835769864192';
const expense=()=>({ok:true,propertyId,actorId:'synthetic-owner',revision:1,purchaseRevision:1,period:'2026-11',currency:'MXN',summary:{recordedTotal:25,pnlCosts:25,nonPnlTotal:0,unclassifiedTotal:0,unclassifiedCount:0,rows:[{id:'synthetic-expense',classificationId:'synthetic-expense',revision:1,source:'MANUAL',expenseDate:'2026-11-01',description:'Synthetic saved paid actual',amount:25,currency:'MXN',category:null,treatment:'UNCLASSIFIED',paid:true,paymentDate:'2026-11-01'}],categories:[],income:{amount:null,observedAmount:null,availableDays:0,requiredDays:30,days:[],basis:'Saved coverage'},provisionalResult:null,basis:'Existing basis',qualifications:[]},report:null,reportHistory:[],reportOutdated:false,incomeAllowed:true,payments:[],currencies:['MXN']});
const payment=()=>({ok:true,revision:1,payments:[],budgets:[],propertyId,actorId:'synthetic-owner',authority:{create:true,classify:true,approve:true,pay:true}});
let tree:ReactTestRenderer|undefined;
const output=()=>JSON.stringify(tree!.toJSON());
const urls=()=>f.fetch.mock.calls.map(([url])=>String(url));
const select=async(id:string)=>{await act(async()=>tree!.root.findByProps({id:'money-tab-'+id}).props.onClick())};
const mount=async()=>{window.location.search='?'+f.query;await act(async()=>{tree=create(<MoneyPage/>)});};
beforeEach(()=>{
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-14T12:00:00Z'));
 f.query=new URLSearchParams('period=2026-11');f.profile={id:'synthetic-owner',properties:[propertyId],permissions:['MONEY_CONTROL','FINANCIAL_HISTORY']};f.verification='AUTHENTICATED';f.pendingExpense=null;f.pendingPayment=null;f.fetch.mockReset();f.interval.mockReset().mockReturnValue(1);f.clear.mockReset();
 vi.stubGlobal('sessionStorage',{getItem:()=>null});
 const location={href:'https://synthetic.invalid/operations/money?period=2026-11',search:'?period=2026-11'};
 const history=(_a:any,_b:any,url:string|URL)=>{const next=new URL(String(url),location.href);location.href=next.href;location.search=next.search};
 vi.stubGlobal('window',{location,history:{pushState:history,replaceState:history},addEventListener:()=>{},removeEventListener:()=>{},setInterval:f.interval,clearInterval:f.clear});
 vi.stubGlobal('fetch',f.fetch.mockImplementation(async(url:string,init?:RequestInit)=>{
  if(init?.method&&init.method!=='GET')throw Error('Production-like financial writes prohibited');
  if(url.startsWith('/api/money/expenses?'))return f.pendingExpense?await f.pendingExpense:Response.json(expense());
  if(url==='/api/money/payments')return f.pendingPayment?await f.pendingPayment:Response.json(payment());
  if(url==='/api/shared/house')return Response.json({state:{cashRequests:[]}});
  if(url==='/api/revenue/opportunities')return Response.json({ok:true,status:'NO_POLICY',policy:null,coverage:{totalCapacity:0,reservations:0},inventory:[],upgradeOpportunities:[],eventCheckpoints:[],warnings:[]});
  throw Error('Unexpected request '+url);
 }));
});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;expect(f.fetch.mock.calls.every(([,init])=>!init?.method||init.method==='GET')).toBe(true);vi.useRealTimers();vi.unstubAllGlobals()});
it('starts only the required saved Expenses read and reveals it independently',async()=>{
 let resolve!:(r:Response)=>void;f.pendingExpense=new Promise(r=>{resolve=r});await mount();
 expect(urls()).toHaveLength(1);expect(urls()[0]).toContain('/api/money/expenses?');expect(output()).toContain('Reading saved expenses');expect(f.interval).not.toHaveBeenCalled();
 await act(async()=>resolve(Response.json(expense())));expect(output()).toContain('Synthetic saved paid actual');expect(output()).toContain('Paid');expect(urls()).toHaveLength(1);
});
it('keeps Expenses and P&L on the same reader without payment, cash or Revenue work',async()=>{
 await mount();for(const id of ['pnl','expenses','pnl'])await select(id);expect(urls()).toHaveLength(1);expect(f.interval).not.toHaveBeenCalled();
});
it('loads Budget on demand, then preserves payment data while loading only required cash KPIs for Payments',async()=>{
 await mount();await select('budget');expect(output()).toContain('Monthly budgets');expect(urls().filter(u=>u==='/api/money/payments')).toHaveLength(1);expect(urls()).not.toContain('/api/shared/house');expect(urls()).not.toContain('/api/revenue/opportunities');
 await select('payments');expect(output()).toContain('Payment queue');expect(urls().filter(u=>u==='/api/money/payments')).toHaveLength(1);expect(urls().filter(u=>u==='/api/shared/house')).toHaveLength(1);
});
it('starts the existing Revenue refresh only for its selected authorized tab and stops it on leaving',async()=>{
 await mount();await select('revenue');expect(urls().filter(u=>u==='/api/revenue/opportunities')).toHaveLength(1);expect(f.interval).toHaveBeenCalledWith(expect.any(Function),300000);expect(urls()).not.toContain('/api/money/payments');expect(urls()).not.toContain('/api/shared/house');
 await select('expenses');expect(f.clear).toHaveBeenCalledWith(1);expect(output()).toContain('Synthetic saved paid actual');
});
it('does not let an unfinished optional payment read withhold reopened Expenses',async()=>{
 let resolve!:(r:Response)=>void;f.pendingPayment=new Promise(r=>{resolve=r});await mount();await select('budget');expect(output()).toContain('Loading canonical budgets');await select('expenses');expect(output()).toContain('Synthetic saved paid actual');await act(async()=>resolve(Response.json(payment())));expect(output()).not.toContain('Payment queue');expect(output()).toContain('Synthetic saved paid actual');
});
it('keeps unavailable required data explicit without starting unrelated fallback reads',async()=>{
 f.pendingExpense=Promise.resolve(Response.json({ok:false,error:'Synthetic saved source unavailable'},{status:503}));await mount();expect(output()).toContain('Synthetic saved source unavailable');expect(output()).not.toContain('No actuals recorded');expect(urls()).toHaveLength(1);
});
it('does not start optional reads before session verification or for a denied deep link',async()=>{
 f.verification='VERIFYING';f.query.set('tab','budget');await mount();expect(urls()).toEqual([]);await act(async()=>tree!.unmount());tree=undefined;f.verification='AUTHENTICATED';f.profile.permissions=['PAYMENT_REQUEST_CREATE'];f.query.set('tab','revenue');await mount();expect(output()).toContain('Your current access does not allow');expect(urls()).toEqual([]);
});
