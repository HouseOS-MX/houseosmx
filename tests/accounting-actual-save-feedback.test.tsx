import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({fetch:vi.fn(),storage:new Map<string,string>(),feedback:{focus:vi.fn(),scrollIntoView:vi.fn()}}));
vi.mock('next/navigation',()=>({useSearchParams:()=>new URLSearchParams('tab=expenses&period=2026-11&currency=MXN')}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
import {AccountingExpenses} from '@/components/AccountingExpenses';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
const propertyId='8335835769864192';
const values={expenseDate:'2026-11-17',category:expenseTaxonomy[0],amount:125,currency:'MXN',description:'Synthetic feedback regression',supplier:'',reference:'',paid:null,paymentDate:null,paymentRequestId:null,barPurchaseId:null,treatment:'PNL_COST'};
let tree:ReactTestRenderer|undefined;
const output=()=>JSON.stringify(tree!.toJSON());
const button=(label:string)=>tree!.root.findAllByType('button').find(n=>n.children.join('')===label)!;
const snapshot=(rows:any[]=[])=>({ok:true,propertyId,actorId:'synthetic-actor',revision:rows.length,period:'2026-11',currency:'MXN',summary:{recordedTotal:rows.length*125,pnlCosts:rows.length*125,nonPnlTotal:0,unclassifiedTotal:0,unclassifiedCount:0,rows,categories:[],income:{amount:null,observedAmount:null,availableDays:0,requiredDays:17,days:[],basis:'Synthetic saved data'},provisionalResult:null,basis:'Actual date',qualifications:[]},report:null,reportHistory:[],reportOutdated:false,incomeAllowed:false,payments:[],currencies:['MXN']});
async function mount(){await act(async()=>{tree=create(<AccountingExpenses actorId="synthetic-actor" embedded section="expenses"/>,{createNodeMock:el=>(el.props as {'aria-label'?:string})['aria-label']==='Expense save feedback'?f.feedback:null})});}
async function open(){await act(async()=>button('+ Actual expense').props.onClick({currentTarget:{isConnected:true,focus:vi.fn()}}));}
function submit(){const editor=tree!.root.findAll(n=>typeof n.type==='function'&&n.type.name==='ExpenseEditor')[0];return editor.props.save(values,'');}
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-17T22:00:00Z'));f.storage.clear();f.fetch.mockReset();f.feedback.focus.mockClear();f.feedback.scrollIntoView.mockClear();
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',f.fetch.mockResolvedValue(Response.json(snapshot())));
 vi.stubGlobal('sessionStorage',{getItem:(k:string)=>f.storage.get(k)??null,setItem:(k:string,v:string)=>f.storage.set(k,v),removeItem:(k:string)=>f.storage.delete(k)});
 vi.stubGlobal('window',{location:{href:'https://synthetic.invalid/operations/money?tab=expenses'},history:{replaceState:vi.fn()}});
});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;vi.unstubAllGlobals();vi.useRealTimers()});
it('keeps the embedded new expense editor mounted and visibly saving until a canonical result exists',async()=>{
 let finish!:(r:Response)=>void;f.fetch.mockImplementation(async(_url:string,init?:RequestInit)=>init?.method==='POST'?new Promise<Response>(r=>finish=r):Response.json(snapshot()));
 await mount();await open();const form=tree!.root.findByProps({'aria-label':'Actual expense editor'});let save!:Promise<boolean>;await act(async()=>{save=submit()});
 expect(tree!.root.findAllByProps({'aria-label':'Actual expense editor'})).toHaveLength(1);expect(tree!.root.findByProps({'aria-label':'Actual expense editor'})).toBe(form);
 expect(output()).toContain('Saving actual expense');expect(form.findAllByType('fieldset')[0].props.disabled).toBe(true);expect(f.storage.size).toBe(1);
 await act(async()=>{finish(Response.json({ok:false,error:'Synthetic conflict: nothing saved.'},{status:409}));await save;});
 expect(output()).toContain('Synthetic conflict: nothing saved.');expect(output()).not.toContain('saved and found');expect(tree!.root.findAllByProps({'aria-label':'Actual expense editor'})).toHaveLength(1);expect(f.feedback.focus).toHaveBeenCalled();
});
it.each(['network','conflict','denied'])('does not lose or replay input after %s failure',async kind=>{
 f.fetch.mockImplementation(async(_url:string,init?:RequestInit)=>{if(init?.method==='POST'){if(kind==='network')throw Error('Synthetic transport failure');return Response.json({ok:false,error:kind==='denied'?'Authorization denied':'Accounting changed elsewhere. Nothing saved.'},{status:kind==='denied'?403:409})}return Response.json(snapshot())});
 await mount();await open();await act(async()=>{await submit()});expect(output()).not.toContain('saved and found');expect(f.storage.size).toBe(1);expect(f.fetch.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(1);
 if(kind==='denied'){expect(output()).not.toContain(values.description);expect(tree!.root.findAllByProps({'aria-label':'Actual expense editor'})).toHaveLength(0);}else{expect(output()).toContain(values.description);expect(tree!.root.findAllByProps({'aria-label':'Actual expense editor'})).toHaveLength(1);}
});
it('announces saved only after receipt plus independent readback, and finds the expense again on remount',async()=>{
 let command:any,committed=false;
 f.fetch.mockImplementation(async(url:string,init?:RequestInit)=>{if(init?.method==='POST'){command=JSON.parse(String(init.body));committed=true;return Response.json({ok:true})}if(url.includes('operationId='))return Response.json({ok:true,status:'COMMITTED',operationId:command.operationId,recordId:'accounting:EXP-synthetic',period:'2026-11',currency:'MXN'});return Response.json(snapshot(committed?[{...values,id:'EXP-synthetic',classificationId:'EXP-synthetic',revision:1,source:'ACCOUNTING'}]:[]))});
 await mount();await open();await act(async()=>{await submit()});expect(output()).toContain('saved and found in canonical');expect(f.feedback.focus).toHaveBeenCalled();expect(f.storage.size).toBe(0);expect(tree!.root.findAllByProps({'aria-label':'Actual expense editor'})).toHaveLength(0);
 await act(async()=>tree!.unmount());tree=undefined;await mount();expect(output()).toContain(values.description);expect(f.fetch.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(1);
});
it('shows a local retention failure without posting or discarding the editor',async()=>{
 await mount();await open();vi.stubGlobal('sessionStorage',{getItem:()=>null,setItem:()=>{throw Error('Synthetic storage denied')},removeItem:vi.fn()});
 await act(async()=>{await submit()});expect(output()).toContain('Nothing was submitted');expect(output()).not.toContain('The exact entry is retained');expect(tree!.root.findAllByProps({'aria-label':'Actual expense editor'})).toHaveLength(1);expect(f.feedback.focus).toHaveBeenCalled();expect(f.fetch.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(0);
});
it('blocks duplicate submit events while the retained request is in flight',async()=>{
 let finish!:(r:Response)=>void;f.fetch.mockImplementation(async(_url:string,init?:RequestInit)=>init?.method==='POST'?new Promise<Response>(r=>finish=r):Response.json(snapshot()));
 await mount();await open();let first!:Promise<boolean>;await act(async()=>{first=submit()});await act(async()=>{expect(await submit()).toBe(false)});expect(f.fetch.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(1);
 await act(async()=>{finish(Response.json({ok:false,error:'Synthetic rejection'},{status:400}));await first});expect(f.storage.size).toBe(1);
});
it('does not announce success or close the form when a committed receipt lacks matching record readback',async()=>{
 let command:any;f.fetch.mockImplementation(async(url:string,init?:RequestInit)=>{if(init?.method==='POST'){command=JSON.parse(String(init.body));return Response.json({ok:true})}return Response.json(url.includes('operationId=')?{ok:true,status:'COMMITTED',operationId:command.operationId,recordId:'accounting:EXP-missing',period:'2026-11',currency:'MXN'}:snapshot())});
 await mount();await open();await act(async()=>{await submit()});expect(output()).toContain('expense could not be found');expect(output()).not.toContain('saved and found');expect(tree!.root.findAllByProps({'aria-label':'Actual expense editor'})).toHaveLength(1);expect(f.storage.size).toBe(1);expect(f.feedback.focus).toHaveBeenCalled();
});
