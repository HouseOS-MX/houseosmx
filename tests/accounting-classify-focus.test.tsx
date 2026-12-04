import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import {ExpenseCategoryFields} from '@/components/ExpenseCategoryFields';
const f=vi.hoisted(()=>({fetch:vi.fn(),title:{focus:vi.fn(),scrollIntoView:vi.fn()},closed:false,permissions:['MONEY_CONTROL','FINANCIAL_HISTORY'],classified:false}));
vi.mock('next/navigation',()=>({useSearchParams:()=>new URLSearchParams('period=2026-11&currency=MXN')}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-accountant',role:'Reception'},profile:{id:'synthetic',mode:'USER',permissions:f.permissions,properties:['8335835769864192']},verification:'AUTHENTICATED'})}));
import ExpensesPage from '@/app/operations/money/expenses/page';
let tree:ReactTestRenderer|undefined;
const row=(i:number)=>({id:`BAR-SYNTHETIC-${i}`,classificationId:f.classified?`EXP-SYNTHETIC-${i}`:null,revision:f.classified?1:0,source:'BAR_PURCHASE',expenseDate:'2026-11-12',description:`Synthetic recorded purchase ${i}`,amount:i*100,currency:'MXN',category:f.classified?expenseTaxonomy[16]:null,treatment:f.classified?'INVENTORY':'UNCLASSIFIED',supplier:'Synthetic supplier',reference:'',paid:null,paymentDate:null,paymentRequestId:null,barPurchaseId:`BAR-SYNTHETIC-${i}`});
const data=()=>({ok:true,propertyId:'8335835769864192',actorId:'synthetic-accountant',revision:1,period:'2026-11',currency:'MXN',summary:{recordedTotal:7800,pnlCosts:0,nonPnlTotal:0,unclassifiedTotal:7800,unclassifiedCount:12,rows:Array.from({length:12},(_,i)=>row(i+1)),categories:[],income:{amount:null,observedAmount:null,availableDays:0,requiredDays:13,days:[],basis:'Synthetic saved basis'},provisionalResult:null,basis:'Actual date',qualifications:[]},report:f.closed?{id:'synthetic-report',version:1,status:'CLOSED'}:null,reportHistory:[],reportOutdated:false,incomeAllowed:true,payments:[],currencies:['MXN']});
const button=(name:string)=>tree!.root.findAllByType('button').filter(n=>n.children.join('')===name);
const output=()=>JSON.stringify(tree!.toJSON());
async function mount(){await act(async()=>{tree=create(<ExpensesPage/>,{createNodeMock:el=>el.type==='h3'&&(el.props as {tabIndex?:number}).tabIndex===-1?f.title:null})})}
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-13T18:00:00Z'));f.closed=false;f.classified=false;f.permissions=['MONEY_CONTROL','FINANCIAL_HISTORY'];f.title.focus.mockClear();f.title.scrollIntoView.mockClear();f.fetch.mockReset();f.fetch.mockImplementation(async()=>Response.json(data()));const storage=new Map<string,string>();vi.stubGlobal('sessionStorage',{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)});vi.stubGlobal('fetch',f.fetch);vi.stubGlobal('window',{location:{href:'https://synthetic.invalid/operations/money/expenses'},history:{replaceState:vi.fn()}});vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true)});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;vi.unstubAllGlobals();vi.useRealTimers()});
it('brings a lower canonical purchase editor into focus immediately without submitting or changing that purchase',async()=>{
 await mount();const original=data().summary.rows,trigger={isConnected:true,focus:vi.fn()};await act(async()=>button('Edit').at(-1)!.props.onClick({currentTarget:trigger}));
 expect(f.title.focus).toHaveBeenCalledWith({preventScroll:true});expect(f.title.scrollIntoView).toHaveBeenCalledWith({block:'start',behavior:'instant'});expect(output()).toContain('Edit recorded Bar purchase');expect(output()).toContain('Canonical Bar purchase · ');expect(output()).toContain('BAR-SYNTHETIC-12');
 const form=tree!.root.findByProps({'aria-label':'Actual expense editor'});expect(form.findByProps({name:'amount'}).props).toMatchObject({value:1200});expect(form.findByProps({name:'expenseDate'}).props).toMatchObject({value:'2026-11-12'});expect(form.findByProps({name:'expenseCurrency'}).props).toMatchObject({value:'MXN',disabled:true});expect(form.findByProps({name:'amount'}).props.readOnly).not.toBe(true);expect(form.findByProps({name:'expenseDate'}).props.readOnly).not.toBe(true);expect(button('Save changes')).toHaveLength(1);expect(form.findAllByType('select').find(n=>n.props.value==='UNCLASSIFIED')).toBeTruthy();
 await act(async()=>button('Cancel')[0].props.onClick());expect(trigger.focus).toHaveBeenCalledTimes(1);expect(button('Edit')).toHaveLength(12);expect(f.fetch.mock.calls.every(c=>!c[1]?.method||c[1].method==='GET')).toBe(true);expect(data().summary.rows).toEqual(original);
});
it('switches focus and exact context when a different purchase is selected, using native button semantics',async()=>{
 await mount();await act(async()=>button('Edit')[11].props.onClick());await act(async()=>button('Edit')[0].props.onClick());expect(f.title.focus).toHaveBeenCalledTimes(2);expect(tree!.root.findByProps({name:'amount'}).props.value).toBe(100);expect(button('Edit').every(b=>b.props.type==='button')).toBe(true);expect(button('Edit')[0].props['aria-expanded']).toBe(true);expect(button('Edit')[11].props['aria-expanded']).toBe(false);
});
it('preserves saved category/treatment and distinguishes new actual entry from existing Bar classification',async()=>{
 f.classified=true;await mount();await act(async()=>button('Edit')[0].props.onClick());expect(tree!.root.findByType(ExpenseCategoryFields).props.initial).toEqual(expenseTaxonomy[16]);expect(tree!.root.findAllByType('select').find(n=>n.props.value==='INVENTORY')).toBeTruthy();await act(async()=>button('Cancel')[0].props.onClick());await act(async()=>button('+ Actual expense')[0].props.onClick());expect(output()).toContain('New actual expense');expect(button('Save actual expense')).toHaveLength(1);expect(button('Save changes')).toHaveLength(0);
});
it('explains closed-month denial rather than presenting a silent disabled Classify action',async()=>{
 f.closed=true;await mount();expect(button('Edit').every(b=>b.props.disabled&&b.props.title.includes('Reopen'))).toBe(true);expect(output()).toContain('Reopen the closed month before editing its classification.');expect(f.title.focus).not.toHaveBeenCalled();expect(f.fetch).toHaveBeenCalledTimes(1);
});
it('keeps unauthorized roles outside the editor and its financial reader',async()=>{
 f.permissions=['FRONT_DESK_VIEW'];await mount();expect(f.fetch).not.toHaveBeenCalled();expect(output()).toContain('matching property access are required');expect(f.title.focus).not.toHaveBeenCalled();
});
it('filters pending P&L treatment locally and preserves existing category, amount and treatment decisions',async()=>{
 f.fetch.mockImplementation(async()=>{const d=data();d.summary.rows[0].treatment='PNL_COST';return Response.json(d)});await mount();expect(output()).toContain('Awaiting P&L treatment');expect(button('Edit')).toHaveLength(12);
 const filter=tree!.root.findAllByType('input').find(n=>n.props.type==='checkbox')!;await act(async()=>filter.props.onChange({target:{checked:true}}));expect(button('Edit')).toHaveLength(11);expect(f.fetch).toHaveBeenCalledTimes(1);
 await act(async()=>button('Edit')[0].props.onClick());const form=tree!.root.findByProps({'aria-label':'Actual expense editor'});expect(form.findByProps({name:'amount'}).props.value).toBe(200);expect(form.findByProps({'aria-label':'P&L treatment'}).props.value).toBe('UNCLASSIFIED');expect(button('Save changes')[0].props.disabled).toBe(true);expect(form.findByProps({name:'reason'}).props.value).toBe('P&L treatment confirmed');
 await act(async()=>form.findByProps({'aria-label':'P&L treatment'}).props.onChange({target:{value:'INVENTORY'}}));expect(button('Save changes')[0].props.disabled).toBe(true);expect(output()).toContain('no saved expense category yet');await act(async()=>tree!.root.findByType(ExpenseCategoryFields).props.onCategoryChange(expenseTaxonomy.find(c=>c.level3==='Beer')!));expect(button('Save changes')[0].props.disabled).toBe(false);expect(output()).toContain('does not enter P&L costs automatically');expect(form.findByProps({name:'amount'}).props.value).toBe(200);expect(f.fetch).toHaveBeenCalledTimes(1);
});
