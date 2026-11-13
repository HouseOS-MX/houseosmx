import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({profile:null as any,payments:null as any,query:new URLSearchParams(),cash:'ready',resolveCash:null as any,reads:vi.fn(),audit:vi.fn()}));
vi.mock('next/navigation',()=>({useSearchParams:()=>f.query}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:f.profile})}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{cashRequests:cash},addAudit:f.audit})}));
vi.mock('@/lib/use-payment-actions',()=>({usePaymentActions:()=>f.payments}));
vi.mock('@/components/HistoricalFinancialPanel',()=>({HistoricalFinancialPanel:()=>null}));
vi.mock('@/components/PaymentReport',()=>({PaymentReport:()=>null}));
vi.mock('@/components/MonthlyPaymentBudgets',()=>({MonthlyPaymentBudgets:()=>null}));
import MoneyPage from '@/app/operations/money/page';
const cash:any[]=[];
let renderer:ReactTestRenderer|undefined,listeners:Record<string,()=>void>;
const read=(v:any):string=>Array.isArray(v)?v.map(read).join(''):v&&typeof v==='object'?read(v.children):v==null?'':String(v);
const text=()=>read(renderer!.toJSON());
const tabs=()=>renderer!.root.findAllByProps({role:'tab'});
const active=()=>tabs().find(node=>node.props['aria-selected'])!;
async function open(tab='payments'){f.query=new URLSearchParams(`tab=${tab}`);window.location.search=`?${f.query}`;await act(async()=>{renderer=create(<MoneyPage/>)});}
beforeEach(()=>{
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);f.profile={id:'synthetic-owner',properties:['8335835769864192'],permissions:['MONEY_CONTROL','OWNER_FINANCIAL_HEALTH']};
 f.payments={data:{payments:[],budgets:[],propertyId:'8335835769864192',actorId:'synthetic-owner',authority:{create:true}},error:'',notice:'',busy:false};f.cash='ready';f.audit.mockReset();f.reads.mockReset();listeners={};
 vi.stubGlobal('window',{location:{search:''},history:{replaceState:(_a:any,_b:any,url:string)=>{window.location.search=url}},addEventListener:(name:string,fn:()=>void)=>{listeners[name]=fn},removeEventListener:()=>{},setInterval:()=>1,clearInterval:()=>{}});
 vi.stubGlobal('fetch',f.reads.mockImplementation((url:string)=>{if(url==='/api/shared/house'){if(f.cash==='pending')return new Promise(resolve=>{f.resolveCash=resolve});return Promise.resolve(Response.json(f.cash==='error'?{error:'Synthetic unavailable'}:{state:{cashRequests:cash}},{status:f.cash==='error'?503:200}));}if(url==='/api/revenue/opportunities')return Promise.resolve(Response.json({ok:true,status:'NO_POLICY',policy:null,coverage:{totalCapacity:0,reservations:0},inventory:[],upgradeOpportunities:[],eventCheckpoints:[],warnings:['No published strategy.']}));throw Error('Unexpected endpoint '+url)}));
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;expect(f.audit).not.toHaveBeenCalled();expect(f.reads.mock.calls.every(([,options])=>!options?.method||options.method==='GET')).toBe(true);vi.unstubAllGlobals()});
it.each([['revenue','Forward strategy'],['payments','Payment queue'],['cash','Cash requests / advances'],['drawers','Physical cash rule'],['deposits','Required chain']])('opens and reopens the %s URL with its actual existing panel',async(id,label)=>{
 await open(id);expect(text()).toContain(label);expect(active().props.id).toBe(`money-tab-${id}`);expect(renderer!.root.findByProps({role:'tabpanel'}).props.id).toBe(`money-panel-${id}`);
 expect(renderer!.root.findAllByProps({'data-financial-health-v2-host':true})).toHaveLength(id==='revenue'?1:0);
 await act(async()=>renderer!.unmount());renderer=undefined;await open(id);expect(text()).toContain(label);
});
it('switches all five panels, preserves request context and restores the selected tab on popstate',async()=>{
 await open();window.location.search='?tab=payments&request=synthetic-saved-request';
 for(const tab of tabs()){const id=tab.props.id.replace('money-tab-','');await act(async()=>tab.props.onClick());expect(active().props.id).toBe(`money-tab-${id}`);expect(new URLSearchParams(window.location.search).get('request')).toBe('synthetic-saved-request')}
 window.location.search='?tab=drawers';await act(async()=>listeners.popstate());expect(text()).toContain('Physical cash rule');expect(active().props.id).toBe('money-tab-drawers');
});
it('supports arrows, Home and End with a single keyboard tab stop and matching focus',async()=>{
 await open();const focus=tabs().map(()=>vi.fn()),target={parentElement:{querySelectorAll:()=>focus.map(fn=>({focus:fn}))}};
 for(const [key,id,index] of [['ArrowRight','cash',2],['End','deposits',4],['ArrowRight','revenue',0],['ArrowLeft','deposits',4],['Home','revenue',0]] as const){await act(async()=>active().props.onKeyDown({key,currentTarget:target,preventDefault:vi.fn()}));expect(active().props.id).toBe(`money-tab-${id}`);expect(focus[index]).toHaveBeenCalled();expect(tabs().filter(t=>t.props.tabIndex===0)).toHaveLength(1)}
});
it('keeps denied deep links explicit and does not expose cash, revenue or their reads',async()=>{
 f.profile.permissions=['PAYMENT_REQUEST_CREATE'];await open('cash');expect(text()).toContain('Your current access does not allow');expect(text()).not.toContain('Open cash advances');expect(tabs()).toHaveLength(1);expect(tabs()[0].props.tabIndex).toBe(0);expect(f.reads).not.toHaveBeenCalled();
});
it('hides cash content if the active role loses its existing permission',async()=>{
 await open('cash');f.profile={...f.profile,permissions:['PAYMENT_REQUEST_CREATE']};await act(async()=>renderer!.update(<MoneyPage/>));expect(text()).toContain('Your current access does not allow');expect(text()).not.toContain('Cash requests / advances');
});
it('distinguishes pending cash from a confirmed empty ledger and a failed read',async()=>{
 f.cash='pending';await open('cash');expect(text()).toContain('Loading canonical cash requests');expect(text()).not.toContain('No cash requests or advances have been recorded');expect(text()).not.toContain('CONTROLLED');
 await act(async()=>f.resolveCash(Response.json({state:{cashRequests:[]}})));expect(text()).toContain('No cash requests or advances have been recorded');
 await act(async()=>renderer!.unmount());renderer=undefined;f.cash='error';await open('cash');expect(text()).toContain('Canonical cash requests unavailable.');expect(text()).not.toContain('No cash requests or advances have been recorded');expect(text()).not.toContain('CONTROLLED');
});
it('shows payment loading and errors without inventing an empty confirmed queue',async()=>{
 f.payments={...f.payments,data:null};await open();expect(text()).toContain('Loading canonical payments');expect(text()).not.toContain('No payment requests have been recorded');
 f.payments={...f.payments,error:'Synthetic payments unavailable'};await act(async()=>renderer!.update(<MoneyPage/>));expect(text()).toContain('Synthetic payments unavailable');expect(text()).toContain('Canonical payments unavailable.');
});
it('shows a revenue read failure within the selected revenue section',async()=>{
 f.reads.mockImplementation(async()=>Response.json({error:'Synthetic source unavailable'},{status:503}));await open('revenue');expect(text()).toContain('UNAVAILABLE');expect(text()).toContain('Synthetic source unavailable');
});
