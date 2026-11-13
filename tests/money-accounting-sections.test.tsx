import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {accountingPendingKey,retainAccountingIntent} from '@/lib/accounting-pending-intent';
import {ExpenseCategoryFields} from '@/components/ExpenseCategoryFields';
const f=vi.hoisted(()=>({user:{id:'synthetic-accountant',role:'Owner'},profile:null as any,verification:'AUTHENTICATED',query:new URLSearchParams(),fetch:vi.fn(),storage:new Map<string,string>(),incomeAllowed:true}));
vi.mock('next/navigation',()=>({useSearchParams:()=>f.query}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:f.user,profile:f.profile,verification:f.verification})}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{cashRequests:cash},addAudit:()=>{throw Error('Financial actions prohibited')}})}));
vi.mock('@/lib/use-payment-actions',()=>({usePaymentActions:()=>({data:{propertyId:'8335835769864192',payments:[],budgets:[],authority:{create:true,classify:true,approve:true,pay:true}},busy:false,error:''})}));
vi.mock('@/components/MonthlyPaymentBudgets',()=>({MonthlyPaymentBudgets:()=> <h3>Monthly budgets</h3>}));
vi.mock('@/components/PaymentReport',()=>({PaymentReport:()=>null}));
vi.mock('@/components/HistoricalFinancialPanel',()=>({HistoricalFinancialPanel:()=>null}));
import MoneyPage from '@/app/operations/money/page';
import ExpensesPage from '@/app/operations/money/expenses/page';
const propertyId='8335835769864192',cash:any[]=[];
let tree:ReactTestRenderer|undefined;
const snapshot=()=>({ok:true,propertyId,actorId:f.user.id,revision:1,period:'2026-10',currency:'MXN',summary:{recordedTotal:1200,pnlCosts:0,nonPnlTotal:0,unclassifiedTotal:1200,unclassifiedCount:1,rows:[{id:'BAR-SYNTHETIC',classificationId:null,revision:0,source:'BAR_PURCHASE',expenseDate:'2026-10-12',description:'Synthetic recorded Bar purchase',amount:1200,currency:'MXN',category:null,treatment:'UNCLASSIFIED',supplier:'',reference:'',paid:null,paymentDate:null,paymentRequestId:null,barPurchaseId:'BAR-SYNTHETIC'}],categories:[],income:{amount:null,observedAmount:null,availableDays:0,requiredDays:31,days:[],basis:'Synthetic saved coverage only'},provisionalResult:null,basis:'Original actual-date basis',qualifications:['Unclassified records remain provisional.']},report:null,reportHistory:[],reportOutdated:false,incomeAllowed:f.incomeAllowed,payments:[],currencies:['MXN']});
const output=()=>JSON.stringify(tree!.toJSON());
const button=(name:string)=>tree!.root.findAllByType('button').find(n=>n.children.join('')===name)!;
const tab=async(name:string)=>{await act(async()=>tree!.root.findByProps({id:'money-tab-'+name}).props.onClick())};
const reads=()=>f.fetch.mock.calls.filter(([url])=>String(url).startsWith('/api/money/expenses?period='));
async function mount(dedicated=false){await act(async()=>{tree=create(dedicated?<ExpensesPage/>:<MoneyPage/>)});}
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-13T18:00:00Z'));vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 f.user={id:'synthetic-accountant',role:'Owner'};f.profile={id:'synthetic',mode:'USER',properties:[propertyId],permissions:['MONEY_CONTROL','FINANCIAL_HISTORY']};f.verification='AUTHENTICATED';f.query=new URLSearchParams('period=2026-10&currency=MXN');f.storage.clear();f.fetch.mockReset();f.incomeAllowed=true;
 vi.stubGlobal('sessionStorage',{getItem:(k:string)=>f.storage.get(k)??null,setItem:(k:string,v:string)=>f.storage.set(k,v),removeItem:(k:string)=>f.storage.delete(k)});
 const location={href:'https://synthetic.invalid/operations/money?period=2026-10&currency=MXN',search:'?period=2026-10&currency=MXN'};
 const history=(_a:any,_b:any,url:string|URL)=>{const next=new URL(String(url),location.href);location.href=next.href;location.search=next.search};
 vi.stubGlobal('window',{location,history:{replaceState:history,pushState:history},addEventListener:()=>{},removeEventListener:()=>{},setInterval:()=>1,clearInterval:()=>{}});
 vi.stubGlobal('fetch',f.fetch.mockImplementation(async(url:string,init?:RequestInit)=>{if(init?.method&&init.method!=='GET')throw Error('No financial submission authorized');if(url.startsWith('/api/money/expenses?'))return Response.json(snapshot());if(url==='/api/shared/house')return Response.json({state:{cashRequests:[]}});if(url==='/api/revenue/opportunities')return Response.json({ok:true,status:'NO_POLICY',policy:null,coverage:{totalCapacity:0,reservations:0},inventory:[],upgradeOpportunities:[],eventCheckpoints:[],warnings:[]});throw Error('Unexpected read '+url)}));
});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;expect(f.fetch.mock.calls.every(([,init])=>!init?.method||init.method==='GET')).toBe(true);vi.unstubAllGlobals();vi.useRealTimers()});
it('opens the existing Expenses reader by default and selects real P&L content without a second reader',async()=>{
 await mount();expect(tree!.root.findByProps({id:'money-tab-expenses'}).props['aria-selected']).toBe(true);expect(reads()).toHaveLength(1);
 expect(tree!.root.findByProps({'aria-label':'Saved expenses'}).props.hidden).toBe(false);expect(tree!.root.findByProps({'aria-label':'Provisional monthly P&L'}).props.hidden).toBe(true);
 await tab('pnl');expect(tree!.root.findByProps({'aria-label':'Saved expenses'}).props.hidden).toBe(true);expect(tree!.root.findByProps({'aria-label':'Provisional monthly P&L'}).props.hidden).toBe(false);expect(tree!.root.findByProps({'aria-label':'Month-end report and Accounting close'}).props.hidden).toBe(false);expect(reads()).toHaveLength(1);
});
it('keeps the actual selected editor and category state mounted through Expenses/P&L toggles',async()=>{
 await mount();await act(async()=>button('Classify').props.onClick());const editor=tree!.root.findByProps({'aria-label':'Actual expense editor'}),fields=tree!.root.findByType(ExpenseCategoryFields);const next='Sales and Marketing';await act(async()=>fields.findByProps({'aria-label':'Category level 1'}).props.onChange({target:{value:next}}));
 for(const section of ['pnl','expenses','pnl','expenses']){await tab(section);expect(tree!.root.findByProps({'aria-label':'Actual expense editor'})).toBe(editor);expect(tree!.root.findByProps({'aria-label':'Category level 1'}).props.value).toBe(next);expect(tree!.root.findByProps({name:'amount'}).props.defaultValue).toBe(1200)}expect(reads()).toHaveLength(1);expect(output()).toContain('Save classification');
});
it('retains an exact pending intent across section selection, Budget navigation and reopening without replay',async()=>{
 const body=JSON.stringify({action:'SAVE',propertyId,operationId:'synthetic-retained-navigation',expectedRevision:1,values:{expenseDate:'2026-10-12',amount:12,currency:'MXN',description:'Synthetic retained exact intent',treatment:'UNCLASSIFIED'}});retainAccountingIntent({version:1,actorId:f.user.id,propertyId,body});const key=accountingPendingKey(f.user.id,propertyId),raw=f.storage.get(key);
 await mount();expect(output()).toContain('A previous save needs confirmation');await tab('pnl');expect(output()).toContain('Synthetic retained exact intent');await tab('budget');await tab('expenses');expect(output()).toContain('A previous save needs confirmation');expect(f.storage.get(key)).toBe(raw);expect(JSON.parse(f.storage.get(key)!).body).toBe(body);expect(reads()).toHaveLength(2);
 await act(async()=>tree!.unmount());tree=undefined;await mount();expect(output()).toContain('Synthetic retained exact intent');expect(f.storage.get(key)).toBe(raw);
});
it('does not carry one actor’s retained values into another account',async()=>{
 retainAccountingIntent({version:1,actorId:f.user.id,propertyId,body:JSON.stringify({action:'SAVE',propertyId,operationId:'synthetic-private-intent',expectedRevision:1,values:{expenseDate:'2026-10-12',amount:12,currency:'MXN',description:'Synthetic original actor only'}})});await mount();f.user={...f.user,id:'synthetic-other'};await act(async()=>tree!.update(<MoneyPage/>));expect(output()).not.toContain('Synthetic original actor only');expect(f.storage.size).toBe(1);
});
it('keeps the dedicated Expenses page and its bookmarked month/currency behavior',async()=>{
 await mount(true);expect(tree!.root.findAllByType('h1').some(h=>h.children.join('')==='Expenses')).toBe(true);for(const label of ['Saved expenses','Provisional monthly P&L','Month-end report and Accounting close'])expect(tree!.root.findByProps({'aria-label':label}).props.hidden).toBe(false);expect(reads()[0][0]).toContain('period=2026-10&currency=MXN');
});
it('preserves unavailable income and provisional qualifications in P&L without granting access',async()=>{
 f.incomeAllowed=false;await mount();await tab('pnl');expect(output()).toContain('Income requires your existing financial-report permission');expect(output()).toContain('PROVISIONAL');expect(output()).toContain('Unknown');expect(reads()).toHaveLength(1);
});
