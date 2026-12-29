import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
import {accountingPendingKey,retainAccountingIntent} from '@/lib/accounting-pending-intent';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),storage:new Map<string,string>(),posts:[] as string[],dropAfterCommit:false,failBeforeCommit:false,lagReceipt:false,denyReceipt:false,user:{id:'synthetic-accountant',role:'Reception',displayName:'Synthetic Accounting'} as any,profile:{id:'synthetic',mode:'USER',permissions:['MONEY_CONTROL','FINANCIAL_HISTORY'],properties:['8335835769864192']} as any}));
vi.mock('next/navigation',()=>({useSearchParams:()=>new URLSearchParams('period=2026-11&currency=MXN')}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:f.user,profile:f.profile,verification:f.user?'AUTHENTICATED':'SIGNED_OUT'})}));
vi.mock('@/server/data-access',()=>({authorizeDataAccess:async()=>f.user?{user:f.user,profile:f.profile}:{response:Response.json({error:'Signed out'},{status:401})}}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async(scope:string)=>structuredClone(f.docs.get(scope)??null),getSharedDocumentsRaw:async(scopes:string[])=>new Map(scopes.filter(s=>f.docs.has(s)).map(s=>[s,structuredClone(f.docs.get(s))])),readSharedDocumentFields:async()=>({state:{payments:[]}}),saveSharedDocument:async(scope:string,state:any,expected:number)=>{if((f.docs.get(scope)?.revision??0)!==expected)return{ok:false};const document={scope,state:structuredClone(state),revision:expected+1};f.docs.set(scope,document);return{ok:true,document}}}));
import ExpensesPage from '@/app/operations/money/expenses/page';
import {GET,POST} from '@/app/api/money/expenses/route';
const propertyId='8335835769864192',scope=`accounting-expenses:${propertyId}`;
const values={expenseDate:'2026-11-01',category:expenseTaxonomy[16],amount:1250,currency:'MXN',description:'Synthetic uncertain expense without optional identifiers',supplier:'',reference:'',paid:null,paymentDate:null,paymentRequestId:null,barPurchaseId:null,treatment:'PNL_COST'};
let tree:ReactTestRenderer|undefined;
const output=()=>JSON.stringify(tree!.toJSON());
const mount=async()=>{await act(async()=>{tree=create(<ExpensesPage/>)});};
const remount=async()=>{await act(async()=>tree!.unmount());tree=undefined;await mount()};
const button=(label:string)=>tree!.root.findAllByType('button').find(n=>n.children.join('')===label)!;
async function enter(){await act(async()=>button('+ Actual expense').props.onClick());const editor=tree!.root.findAll(n=>typeof n.type==='function'&&n.type.name==='ExpenseEditor')[0];await act(async()=>{await editor.props.save(values,'')});}
const selectPaid=()=>tree!.root.findAllByType('select').find(n=>n.findAllByType('option').some(o=>o.props.value==='PAID'))!;
const selectAccount=()=>tree!.root.findByProps({'aria-describedby':'expense-account-note'});
function seedLegacyLedger(){
 const at='2026-11-12T18:00:00Z',actor={id:'synthetic-accountant',name:'Synthetic Accounting'};
 const expenses=Array.from({length:122},(_,i)=>{const v={...values,description:`Synthetic legacy expense ${i+1}`,paid:i<118,treatment:'UNCLASSIFIED'};return{...v,id:`EXP-legacy-${i+1}`,propertyId,revision:1,createdAt:at,history:[{operationId:`legacy-save-${i+1}`,at,actor,reason:'Actual expense entered',before:null,after:v}]}});
 const removed={...expenses[0],id:'EXP-legacy-removed',voided:{at,actor,reason:'Synthetic retained removal',operationId:'legacy-remove-1'}};
 const state={schemaVersion:1,propertyId,expenses,removedExpenses:[removed],reports:{},operations:Array.from({length:130},(_,i)=>({id:`legacy-receipt-${i+1}`,intent:'synthetic-previous-receipt',actorId:actor.id,recordId:`2026-11:EXP-legacy-${i+1}`,at}))};
 f.docs.set(scope,{scope,revision:130,state});return structuredClone(state);
}
async function submitAccountForm(reason=''){
 const fields={...values,reason,paymentDate:'2026-11-02',expenseCurrency:'MXN'} as Record<string,unknown>;
 vi.stubGlobal('FormData',class{get(key:string){return fields[key]??null}});
 const form=tree!.root.findByProps({'aria-label':'Actual expense editor'});
 await act(async()=>form.findByProps({name:'amount'}).props.onChange({target:{value:String(fields.amount)}}));
 await act(async()=>{await form.props.onSubmit({preventDefault(){},currentTarget:{}})});
}
it('the real form records BBVA, reopens its selection, and safely recovers a Little account edit with one expense',async()=>{
 await mount();await act(async()=>button('+ Actual expense').props.onClick());
 await act(async()=>tree!.root.findByProps({'aria-label':'P&L treatment'}).props.onChange({target:{value:'PNL_COST'}}));
 expect(tree!.root.findAllByType('select').some(n=>n.props['aria-describedby']==='expense-account-note')).toBe(false);
 await act(async()=>selectPaid().props.onChange({target:{value:'PAID'}}));expect(selectAccount().props.value).toBe('');expect(selectAccount().findAllByType('option').map(n=>n.children.join(''))).toEqual(['Unassigned / unknown','BBVA','Little','Cash']);
 await act(async()=>selectAccount().props.onChange({target:{value:'BBVA'}}));await submitAccountForm();
 expect(f.posts).toHaveLength(1);expect(JSON.parse(f.posts[0]).values).toMatchObject({paid:true,paidFromAccount:'BBVA',expenseDate:'2026-11-01',paymentDate:'2026-11-02',amount:1250});expect(output()).toContain('Paid from: ');expect(output()).toContain('BBVA');
 await remount();await act(async()=>button('Edit').props.onClick());expect(selectAccount().props.value).toBe('BBVA');
 const old=structuredClone(f.docs.get(scope).state.expenses[0]);await act(async()=>selectAccount().props.onChange({target:{value:'LITTLE'}}));f.dropAfterCommit=true;f.lagReceipt=true;await submitAccountForm('Verified internal payment source');
 expect(JSON.parse(f.posts[1]).values.paidFromAccount).toBe('LITTLE');expect(output()).toContain('confirmation');await remount();expect(output()).toContain('Little');expect(output()).toContain('previous save');
 f.lagReceipt=false;await act(async()=>button('Check saved result').props.onClick());expect(f.posts).toHaveLength(2);expect(f.storage.size).toBe(0);expect(f.docs.get(scope).state.expenses).toHaveLength(1);
 const saved=f.docs.get(scope).state.expenses[0];expect(saved).toMatchObject({id:old.id,expenseDate:old.expenseDate,paymentDate:old.paymentDate,paid:true,amount:old.amount,category:old.category,treatment:old.treatment,paidFromAccount:'LITTLE'});expect(saved.history).toHaveLength(2);
 f.user={id:'synthetic-second-manager',role:'General Manager',displayName:'Synthetic manager'};await remount();expect(output()).toContain('Little');expect(f.posts).toHaveLength(2);
});
it('old paid manual rows show unknown until a human chooses an account; unpaid rows stay unpaid',async()=>{
 await mount();await enter();expect(f.docs.get(scope).state.expenses[0].paid).toBeNull();expect(output()).not.toContain('Paid from:');
 const saved=f.docs.get(scope).state.expenses[0];saved.paid=true;await remount();expect(output()).toContain('Unassigned / unknown');await act(async()=>button('Edit').props.onClick());expect(selectAccount().props.value).toBe('');expect(f.posts).toHaveLength(1);
});
it('reads the legacy 122-expense ledger without an account backfill and saves a new Cash actual without rewriting prior records',async()=>{
 const original=seedLegacyLedger();await mount();expect(output()).toContain('Unassigned / unknown');expect(tree!.root.findByProps({'aria-label':'Saved expense table'}).findAllByType('tbody')[0].findAllByType('tr')).toHaveLength(122);
 await act(async()=>button('+ Actual expense').props.onClick());await act(async()=>selectPaid().props.onChange({target:{value:'PAID'}}));await act(async()=>selectAccount().props.onChange({target:{value:'CASH'}}));
 // The later explicit P&L gate is independent of the optional account field.
 expect(button('Save actual expense').props.disabled).toBe(true);await submitAccountForm();expect(f.posts).toHaveLength(0);
 await act(async()=>tree!.root.findByProps({'aria-label':'P&L treatment'}).props.onChange({target:{value:'PNL_COST'}}));await submitAccountForm();
 expect(f.posts).toHaveLength(1);expect(output()).toContain('saved and found');const state=f.docs.get(scope).state;
 expect(state.expenses.slice(0,122)).toEqual(original.expenses);expect(state.removedExpenses).toEqual(original.removedExpenses);expect(state.operations.slice(0,130)).toEqual(original.operations);expect(state.expenses).toHaveLength(123);expect(state.expenses[122]).toMatchObject({paid:true,paidFromAccount:'CASH',treatment:'PNL_COST'});
 await remount();expect(tree!.root.findByProps({'aria-label':'Saved expense table'}).findAllByType('tbody')[0].findAllByType('tr')).toHaveLength(123);expect(f.posts).toHaveLength(1);
});
it('recovers a pre-account paid intent unchanged against the legacy ledger, without inventing an account or duplicating an expense',async()=>{
 const original=seedLegacyLedger(),legacyValues={...values,paid:true,treatment:'UNCLASSIFIED'};
 const body=JSON.stringify({action:'SAVE',values:legacyValues,reason:'',propertyId,expectedRevision:130,operationId:'synthetic-pre-account-pending'});
 f.storage.set(accountingPendingKey(f.user.id,propertyId),JSON.stringify({version:1,actorId:f.user.id,propertyId,body}));
 await mount();expect(output()).toContain('previous save');expect(f.posts).toHaveLength(0);
 await act(async()=>button('Check saved result').props.onClick());expect(f.posts).toHaveLength(0);expect(output()).toContain('may still finish');
 await act(async()=>button('Review and retry original save').props.onClick());expect(f.posts).toEqual([body]);expect(f.storage.size).toBe(0);expect(output()).toContain('saved and found');
 const state=f.docs.get(scope).state;expect(state.expenses.slice(0,122)).toEqual(original.expenses);expect(state.expenses).toHaveLength(123);expect(state.expenses[122].paid).toBe(true);expect(state.expenses[122]).not.toHaveProperty('paidFromAccount');expect(state.expenses[122].treatment).toBe('UNCLASSIFIED');
 await remount();expect(tree!.root.findByProps({'aria-label':'Saved expense table'}).findAllByType('tbody')[0].findAllByType('tr')).toHaveLength(123);expect(f.posts).toHaveLength(1);
});
it('the actual form saves Cash, edits and reopens the same record after refresh, and another authorized reader sees its canonical label',async()=>{
 await mount();await act(async()=>button('+ Actual expense').props.onClick());
 await act(async()=>tree!.root.findByProps({'aria-label':'P&L treatment'}).props.onChange({target:{value:'PNL_COST'}}));
 await act(async()=>selectPaid().props.onChange({target:{value:'PAID'}}));
 await act(async()=>selectAccount().props.onChange({target:{value:'CASH'}}));await submitAccountForm();
 expect(f.posts).toHaveLength(1);expect(JSON.parse(f.posts[0]).values.paidFromAccount).toBe('CASH');expect(output()).toContain('Cash');
 const original=structuredClone(f.docs.get(scope).state.expenses[0]);expect(original.paidFromAccount).toBe('CASH');expect([...f.docs.keys()]).toEqual([scope]);
 await remount();await act(async()=>button('Edit').props.onClick());expect(selectAccount().props.value).toBe('CASH');
 await act(async()=>selectAccount().props.onChange({target:{value:'LITTLE'}}));await submitAccountForm('Correct internal source');
 await remount();await act(async()=>button('Edit').props.onClick());expect(selectAccount().props.value).toBe('LITTLE');
 await act(async()=>selectAccount().props.onChange({target:{value:'CASH'}}));f.dropAfterCommit=true;f.lagReceipt=true;await submitAccountForm('Confirm cash source');await remount();
 expect(output()).toContain('Cash');expect(output()).toContain('previous save');expect(f.posts).toHaveLength(3);
 f.lagReceipt=false;await act(async()=>button('Check saved result').props.onClick());expect(f.posts).toHaveLength(3);expect(f.storage.size).toBe(0);
 const saved=f.docs.get(scope).state.expenses[0];expect(saved).toMatchObject({id:original.id,paid:true,paidFromAccount:'CASH',amount:original.amount,category:original.category,treatment:original.treatment});expect(saved.history).toHaveLength(3);expect(f.docs.get(scope).state.expenses).toHaveLength(1);
 f.user={id:'synthetic-second-accountant',role:'General Manager',displayName:'Synthetic manager'};await remount();expect(output()).toContain('Cash');expect(output()).toContain('saved');expect(f.posts).toHaveLength(3);
});
it('requires an explicit P&L choice in the normal form instead of silently storing another unclassified expense',async()=>{
 await mount();await act(async()=>button('+ Actual expense').props.onClick());expect(button('Save actual expense').props.disabled).toBe(true);await submitAccountForm();expect(f.posts).toHaveLength(0);
 await act(async()=>tree!.root.findByProps({'aria-label':'P&L treatment'}).props.onChange({target:{value:'PNL_COST'}}));expect(button('Save actual expense').props.disabled).toBe(false);expect(output()).toContain('This amount will count in this month');await submitAccountForm();expect(f.posts).toHaveLength(1);expect(f.docs.get(scope).state.expenses[0].treatment).toBe('PNL_COST');expect(output()).toContain('included in P&L costs');
});
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-13T18:00:00Z'));f.docs.clear();f.storage.clear();f.posts=[];f.dropAfterCommit=false;f.failBeforeCommit=false;f.lagReceipt=false;f.denyReceipt=false;
 f.user={id:'synthetic-accountant',role:'Reception',displayName:'Synthetic Accounting'};f.profile={id:'synthetic',mode:'USER',permissions:['MONEY_CONTROL','FINANCIAL_HISTORY'],properties:[propertyId]};
 vi.stubGlobal('sessionStorage',{getItem:(k:string)=>f.storage.get(k)??null,setItem:(k:string,v:string)=>f.storage.set(k,v),removeItem:(k:string)=>f.storage.delete(k)});
 vi.stubGlobal('window',{confirm:vi.fn(()=>true),location:{href:'https://synthetic.invalid/operations/money/expenses'},history:{replaceState:vi.fn()}});vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{
  const request=new Request(new URL(url,'https://synthetic.invalid'),init);
  if(init?.method==='POST'){f.posts.push(String(init.body));if(f.failBeforeCommit){f.failBeforeCommit=false;throw Error('Synthetic transport failure before server');}const r=await POST(request);if(f.dropAfterCommit){f.dropAfterCommit=false;expect(r.status).toBe(200);throw Error('Synthetic committed response lost');}return r;}
  if(url.includes('operationId=')){if(f.denyReceipt)return Response.json({error:'Authorization denied'},{status:403});if(f.lagReceipt){f.lagReceipt=false;return Response.json({ok:true,status:'NOT_FOUND',revision:0,operationId:new URL(request.url).searchParams.get('operationId')});}}
  return GET(request);
 }));
});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;vi.unstubAllGlobals();vi.useRealTimers()});
it('committed POST plus lost response survives actual component remount and an explicit byte-identical retry with one expense',async()=>{
 await mount();f.dropAfterCommit=true;await enter();const first=f.posts[0],key=accountingPendingKey(f.user.id,propertyId);
 expect(f.storage.has(key)).toBe(true);expect(JSON.parse(f.storage.get(key)!).body).toBe(first);expect(f.docs.get(scope).state.expenses).toHaveLength(1);await remount();
 expect(output()).toContain('A previous save needs confirmation');expect(output()).toContain(values.description);expect(button('+ Actual expense').props.disabled).toBe(true);expect(f.posts).toHaveLength(1);
 f.lagReceipt=true;await act(async()=>button('Review and retry original save').props.onClick());
 expect(f.posts).toEqual([first,first]);expect(f.docs.get(scope).state.expenses).toHaveLength(1);expect(f.docs.get(scope).state.expenses[0].history).toHaveLength(1);expect(f.storage.has(key)).toBe(false);expect(output()).toContain('saved and found');await remount();expect(output()).toContain(values.description);expect(f.posts).toHaveLength(2);
});
it('recovers a committed result after remount by read-only receipt inspection without replay',async()=>{
 await mount();f.dropAfterCommit=true;await enter();await remount();await act(async()=>button('Check saved result').props.onClick());expect(f.posts).toHaveLength(1);expect(f.storage.size).toBe(0);expect(output()).toContain('saved and found');
});
it('retains an unknown uncommitted intent through reopen, then safely fences it on explicit reconciliation',async()=>{
 await mount();f.failBeforeCommit=true;await enter();const original=JSON.parse(f.posts[0]);await remount();await act(async()=>button('Check saved result').props.onClick());expect(output()).toContain('may still finish');expect(f.posts).toHaveLength(1);expect(f.storage.size).toBe(1);
 await act(async()=>button('Reconcile without applying this save').props.onClick());expect(output()).toContain('canonically cancelled');expect(f.storage.size).toBe(0);expect(f.docs.get(scope).state.expenses).toHaveLength(0);
 const late=await POST(new Request('https://synthetic.invalid/api/money/expenses',{method:'POST',body:JSON.stringify(original)}));expect(late.status).toBe(409);expect(f.docs.get(scope).state.expenses).toHaveLength(0);
});
it('does not show or replay another account’s pending financial payload; the original actor can return to it',async()=>{
 await mount();f.failBeforeCommit=true;await enter();f.user={...f.user,id:'synthetic-other',displayName:'Synthetic Other'};await remount();expect(output()).not.toContain(values.description);expect(output()).not.toContain('previous save');expect(f.posts).toHaveLength(1);expect(f.storage.size).toBe(1);
 f.user={...f.user,id:'synthetic-accountant'};await remount();expect(output()).toContain(values.description);expect(f.posts).toHaveLength(1);
 f.profile={...f.profile,properties:['other']};await act(async()=>tree!.update(<ExpensesPage/>));expect(output()).not.toContain(values.description);expect(output()).toContain('matching property access');
});
it('hides retained values immediately on authorization denial without discarding the unresolved intent',async()=>{
 await mount();f.dropAfterCommit=true;await enter();await remount();f.denyReceipt=true;await act(async()=>button('Check saved result').props.onClick());expect(output()).not.toContain(values.description);expect(output()).not.toContain('1,250');expect(f.storage.size).toBe(1);expect(f.posts).toHaveLength(1);
});
it('refuses to submit when exact-intent storage is unavailable and refuses to overwrite another unresolved command',async()=>{
 await mount();vi.stubGlobal('sessionStorage',{getItem:()=>null,setItem:()=>{throw Error('Synthetic quota denied')},removeItem:vi.fn()});await enter();expect(f.posts).toHaveLength(0);expect(output()).toContain('Nothing was submitted');
 const p={version:1 as const,actorId:f.user.id,propertyId,body:JSON.stringify({action:'SAVE',values,propertyId,expectedRevision:0,operationId:'synthetic-retained-original'})};f.storage.set(accountingPendingKey(f.user.id,propertyId),JSON.stringify(p));vi.stubGlobal('sessionStorage',{getItem:(k:string)=>f.storage.get(k)??null,setItem:(k:string,v:string)=>f.storage.set(k,v),removeItem:vi.fn()});expect(()=>retainAccountingIntent({...p,body:p.body.replace('synthetic-retained-original','synthetic-retained-replacement')})).toThrow(/earlier save/);
});
it('keeps storage-read failure explicit and new saves disabled rather than silently losing a pending intent',async()=>{
 vi.stubGlobal('sessionStorage',{getItem:()=>{throw Error('Synthetic storage unavailable')},setItem:vi.fn(),removeItem:vi.fn()});await mount();expect(output()).toContain('Pending-save storage is unavailable or inconsistent');expect(button('+ Actual expense').props.disabled).toBe(true);expect(f.posts).toHaveLength(0);
});
it('requires explicit deletion confirmation, cancels without a write, then reads the void and retained history after refresh',async()=>{
 await mount();await enter();const opener={isConnected:true,focus:vi.fn()};
 await act(async()=>button('Delete').props.onClick({currentTarget:opener}));expect(output()).toContain('Delete this entry?');expect(f.posts).toHaveLength(1);
 await act(async()=>button('Cancel').props.onClick());expect(f.posts).toHaveLength(1);expect(opener.focus).toHaveBeenCalled();
 await act(async()=>button('Delete').props.onClick({currentTarget:opener}));const form=tree!.root.findAll(n=>typeof n.type==='function'&&n.type.name==='DeleteExpense')[0];
 await act(async()=>{await form.props.remove('Synthetic duplicate entered in error')});expect(output()).toContain('Deleted from active totals');expect(output()).toContain('Removed entries');expect(f.docs.get(scope).state.removedExpenses[0].voided.reason).toBe('Synthetic duplicate entered in error');expect(f.storage.size).toBe(0);
 await remount();expect(output()).toContain('Removed entries');expect(tree!.root.findAllByType('button').filter(n=>n.children.join('')==='Delete')).toHaveLength(0);expect(f.posts).toHaveLength(2);
});
it('retains a deletion whose response was lost and confirms its real void receipt after reopening, without replay',async()=>{
 await mount();await enter();await act(async()=>button('Delete').props.onClick({currentTarget:{isConnected:true,focus:vi.fn()}}));const form=tree!.root.findAll(n=>typeof n.type==='function'&&n.type.name==='DeleteExpense')[0];f.dropAfterCommit=true;
 await act(async()=>{await form.props.remove('Synthetic deletion recovery')});expect(f.storage.size).toBe(1);expect(f.posts).toHaveLength(2);await remount();expect(output()).toContain('previous save');expect(output()).toContain('DELETE');
 await act(async()=>button('Check saved result').props.onClick());expect(output()).toContain('Deleted from active totals');expect(f.storage.size).toBe(0);expect(f.posts).toHaveLength(2);expect(f.docs.get(scope).state.removedExpenses[0].history).toHaveLength(2);
});
it('retries a held new entry on the current ledger without changing its identity or doubling P&L',async()=>{
 await mount();
 const other={action:'SAVE',operationId:'other-valid-operation',propertyId,expectedRevision:0,values:{...values,description:'Another entry',amount:20}};
 const send=(command:unknown)=>POST(new Request('https://synthetic.invalid/api/money/expenses',{method:'POST',body:JSON.stringify(command)}));
 expect((await send(other)).status).toBe(200);
 await enter();const original=JSON.parse(f.posts[0]);
 expect(output()).toContain('changed elsewhere');await remount();
 await act(async()=>button('Check saved result').props.onClick());expect(f.posts).toHaveLength(1);
 await act(async()=>button('Review and retry original save').props.onClick());
 expect(JSON.parse(f.posts[1])).toEqual({...original,expectedRevision:1});
 expect(output()).toContain('saved and found');expect(f.storage.size).toBe(0);
 expect((await send(original)).status).toBe(200);
 const snapshot=await (await GET(new Request('https://synthetic.invalid/api/money/expenses?period=2026-11&currency=MXN'))).json();
 expect(snapshot.summary.rows).toHaveLength(2);expect(snapshot.summary.pnlCosts).toBe(1270);
 expect(f.docs.get(scope).state.operations).toHaveLength(2);
});
it.each([false,true])('retries an expense date correction only if the saved record is unchanged (concurrent edit %s)',async(changed)=>{
 await mount();await enter();
 const saved=f.docs.get(scope).state.expenses[0];
 await act(async()=>button('Edit').props.onClick());
 const other={action:'SAVE',operationId:'second-valid-operation',propertyId,expectedRevision:1,values:{...values,description:'Other work',amount:10},...(changed?{expenseId:saved.id,expectedRecordRevision:1,reason:'Separate edit'}:{})};
 expect((await POST(new Request('https://synthetic.invalid/api/money/expenses',{method:'POST',body:JSON.stringify(other)}))).status).toBe(200);
 const editor=tree!.root.findAll(n=>typeof n.type==='function'&&n.type.name==='ExpenseEditor')[0];
 await act(async()=>{await editor.props.save({...values,expenseDate:'2026-11-02'},'Correct date')});
 expect(output()).toContain('changed elsewhere');await remount();
 await act(async()=>button('Review and retry original save').props.onClick());
 expect(JSON.parse(f.posts[2])).toEqual({...JSON.parse(f.posts[1]),expectedRevision:2});
 const matching=f.docs.get(scope).state.expenses.filter((e:any)=>e.id===saved.id);
 expect(matching).toHaveLength(1);expect(matching[0].history).toHaveLength(2);
 if(changed){
  expect(output()).toContain('This expense changed');expect(matching[0].amount).toBe(10);
  expect(f.storage.size).toBe(1);expect(output()).not.toContain('saved and found');
 }else{
  expect(output()).toContain('saved and found');expect(f.storage.size).toBe(0);
  expect(matching[0]).toMatchObject({expenseDate:'2026-11-02',amount:1250});
 }
});
it('does not present a different earlier submission as a successful retry',async()=>{
 await mount();f.dropAfterCommit=true;await enter();
 const key=accountingPendingKey(f.user.id,propertyId);
 const reused=JSON.parse(f.storage.get(key)!);
 const original=JSON.parse(reused.body);original.values.amount=270;
 f.storage.set(key,JSON.stringify({...reused,body:JSON.stringify(original)}));await remount();
 await act(async()=>button('Review and retry original save').props.onClick());
 expect(output()).toContain('This change was not saved');expect(output()).not.toContain('saved and found');
 expect(f.posts).toHaveLength(1);expect(f.docs.get(scope).state.expenses[0].amount).toBe(1250);
});
