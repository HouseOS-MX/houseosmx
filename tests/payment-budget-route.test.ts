import {beforeEach,describe,expect,it,vi} from 'vitest';
import type {AccessProfile,Permission} from '@/config/access/permissions';
import {expenseTaxonomy} from '@/config/finance/expense-taxonomy';
const mocks=vi.hoisted(()=>({session:vi.fn(),profile:vi.fn(),read:vi.fn(),save:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'local-test'})})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:mocks.profile}));
vi.mock('@/server/house-store',()=>({sessionUser:mocks.session,getSharedDocument:mocks.read,saveSharedDocument:mocks.save}));
import {GET,POST} from '@/app/api/money/payments/route';
const propertyId='8335835769864192',category=expenseTaxonomy[0];
const profile=(permissions:Permission[]|'ALL'=['MONEY_CONTROL'],properties:AccessProfile['properties']=[propertyId]):AccessProfile=>({id:'local',label:'Owner-looking label',mode:'USER',permissions,properties});
const payment={id:'p',propertyId,amount:100,vendor:'Local test',purpose:'No purchase',due:'2026-10-10',owner:'Requester',requester:{id:'original-requester',name:'Requester'},category,budgetBucket:'HOSTEL_OPERATING',allocationMonth:'2026-10',status:'REVIEWED'};
const budget={id:'b',propertyId,period:'2026-10',bucket:'HOSTEL_OPERATING',amount:200,revision:1,history:[]};
const approve={action:'APPROVE',paymentId:'p',expectedStatus:'REVIEWED',period:'2026-10',expectedRevision:4};
const setBudget={action:'SET_BUDGET',bucket:'HOSTEL_OPERATING',period:'2026-10',amount:200,reason:'Owner monthly plan',expectedRevision:4};
const post=(body:unknown)=>POST(new Request('http://localhost/api/money/payments',{method:'POST',body:JSON.stringify(body)}));
beforeEach(()=>{vi.clearAllMocks();mocks.session.mockResolvedValue({id:'real-session-actor',displayName:'Local actor',role:'General Manager'});mocks.profile.mockResolvedValue(profile());mocks.read.mockResolvedValue({scope:'house',revision:4,state:{payments:[payment],paymentBudgets:[budget],tasks:[{id:'preserved'}],auditTrail:[]}});mocks.save.mockImplementation(async(_scope,state)=>({ok:true,document:{state,revision:5}}));});
describe('A6 route verifies trusted role and commits the inspected budget atomically',()=>{
 it('allows an explicitly delegated manager to save/read a budget with original attribution and unrelated records intact',async()=>{mocks.profile.mockResolvedValue(profile(['MONEY_CONTROL','PAYMENT_BUDGET_MANAGE'] as Permission[]));const response=await post({...setBudget,reason:'Synthetic delegated monthly plan'});expect(response.status).toBe(200);const body=await response.json();expect(body.authority).toMatchObject({manageBudget:true,ownerException:false});expect(body.budget.history.at(-1)).toMatchObject({actor:{id:'real-session-actor',name:'Local actor'},reason:'Synthetic delegated monthly plan'});const state=mocks.save.mock.calls[0][1];expect(state.payments).toEqual([payment]);expect(state.tasks).toEqual([{id:'preserved'}]);mocks.read.mockResolvedValue({revision:5,state});expect((await (await GET()).json()).budgets).toEqual([body.budget]);});
 it.each([{permissions:['MONEY_CONTROL']},{permissions:['PAYMENT_REQUEST_APPROVE']},{permissions:['PAYMENT_BUDGET_MANAGE']},{permissions:['PAYMENT_REQUEST_CREATE','PAYMENT_BUDGET_MANAGE']}])('does not infer delegated budget authority from %j',async({permissions})=>{mocks.profile.mockResolvedValue(profile(permissions as Permission[]));expect((await post(setBudget)).status).toBe(403);expect(mocks.read).not.toHaveBeenCalled();expect(mocks.save).not.toHaveBeenCalled();});
 it('denies an explicitly delegated budget command outside the assigned property',async()=>{mocks.profile.mockResolvedValue(profile(['MONEY_CONTROL','PAYMENT_BUDGET_MANAGE'] as Permission[],['other']));expect((await post(setBudget)).status).toBe(403);expect(mocks.read).not.toHaveBeenCalled();expect(mocks.save).not.toHaveBeenCalled();});
 it('prospective review rejection never calls persistence or partially saves classification',async()=>{
  const original={...payment,status:'REQUESTED',category:undefined,budgetBucket:undefined,allocationMonth:undefined};
  const doc={revision:4,state:{payments:[original],paymentBudgets:[budget],auditTrail:[]}},before=structuredClone(doc);mocks.read.mockResolvedValue(doc);
  const response=await post({action:'ADVANCE',paymentId:'p',expectedStatus:'REQUESTED',expectedRevision:4});
  expect(response.status).toBe(400);expect((await response.json()).error).toMatch(/expense category, operating budget bucket, allocation month/);expect(mocks.save).not.toHaveBeenCalled();expect(doc).toEqual(before);
 });
 it.each(['Owner','General Manager','Operations Manager'])('session identity blocks self approval even acting as %s',async role=>{
  mocks.session.mockResolvedValue({id:'original-requester',displayName:'Changed name',role});
  const response=await post(approve);expect(response.status).toBe(403);expect((await response.json()).error).toMatch(/own payment/);expect(mocks.save).not.toHaveBeenCalled();
 });
 it('scheduling date and actor survive canonical save/readback without overloading due',async()=>{
  const approvedPayment={...payment,status:'APPROVED',approval:{actor:{id:'other',name:'Approver'},at:'2026-10-01',policyVersion:'old',position:{period:'2026-10',bucket:'HOSTEL_OPERATING'}}};
  mocks.read.mockResolvedValue({revision:4,state:{payments:[approvedPayment]}});
  const response=await post({action:'SCHEDULE',paymentId:'p',expectedStatus:'APPROVED',expectedRevision:4,scheduledPaymentDate:'2026-10-09'});expect(response.status).toBe(200);
  const payload=await response.json();expect(payload.payment).toMatchObject({status:'SCHEDULED',due:payment.due,scheduledPaymentDate:'2026-10-09',scheduledBy:{id:'real-session-actor'}});
  mocks.read.mockResolvedValue({revision:5,state:mocks.save.mock.calls[0][1]});const readback=await (await GET()).json();expect(readback.payments[0]).toEqual(payload.payment);expect(readback.actorId).toBe('real-session-actor');
 });
 it('zero supporting evidence cannot reach PAID or the canonical write',async()=>{
  const scheduled={...payment,status:'SCHEDULED',scheduledPaymentDate:'2026-10-05',approval:{at:'old'},evidence:[]};
  mocks.read.mockResolvedValue({revision:4,state:{payments:[scheduled]}});const before=structuredClone(scheduled);
  const response=await post({action:'RECORD_PAYMENT',paymentId:'p',expectedStatus:'SCHEDULED',expectedRevision:4,paidAmount:100,paidDate:'2026-10-05'});
  expect(response.status).toBe(400);expect(mocks.save).not.toHaveBeenCalled();expect(scheduled).toEqual(before);
 });
 it('normal approval freezes explicit allocation and actor independently of budgets',async()=>{const response=await post(approve);expect(response.status).toBe(200);expect((await response.json()).payment).toMatchObject({status:'APPROVED',approval:{actor:{id:'real-session-actor'},allocation:{propertyId,period:'2026-10',bucket:'HOSTEL_OPERATING'}}});expect(mocks.save).toHaveBeenCalledWith('house',expect.objectContaining({tasks:[{id:'preserved'}]}),4,'Local actor');});
 it('rejects request-only approval before reading canonical data',async()=>{mocks.profile.mockResolvedValue(profile(['PAYMENT_REQUEST_CREATE']));expect((await post(approve)).status).toBe(403);expect(mocks.read).not.toHaveBeenCalled();expect(mocks.save).not.toHaveBeenCalled();});
 it('a broad manager ALL grant cannot create Owner budget or exceptions',async()=>{mocks.profile.mockResolvedValue(profile('ALL'));expect((await post(setBudget)).status).toBe(403);mocks.read.mockResolvedValue({revision:4,state:{payments:[payment]}});expect((await post({...approve,exceptionConfirmed:true,exceptionReason:'Wanted'})).status).toBe(400);expect(mocks.save).not.toHaveBeenCalled();});
 it('trusted Owner can establish a budget in the same canonical document',async()=>{mocks.session.mockResolvedValue({id:'owner',displayName:'Owner',role:'Owner'});const response=await post(setBudget);expect(response.status).toBe(200);expect((await response.json()).budget.history.at(-1)).toMatchObject({actor:{id:'owner',name:'Owner'},reason:'Owner monthly plan'});expect(mocks.save.mock.calls[0][1].payments).toEqual([payment]);});
 it('an authorized user can approve an unbudgeted request without paid effects',async()=>{mocks.session.mockResolvedValue({id:'owner',displayName:'Owner',role:'Owner'});mocks.read.mockResolvedValue({revision:4,state:{payments:[payment]}});const response=await post(approve);expect(response.status).toBe(200);const payload=await response.json();expect(payload.payment).toMatchObject({status:'APPROVED',approval:{allocation:{propertyId,period:'2026-10'}}});expect(payload.payment.approval.position).toBeUndefined();});
 it.each(['role','isOwner','position','actor','approval'])('cannot forge server authority or budget snapshot with %s',key=>{return post({...approve,[key]:'forged'}).then(response=>{expect(response.status).toBe(400);expect(mocks.save).not.toHaveBeenCalled();});});
 it('another property cannot approve/read the property document',async()=>{mocks.profile.mockResolvedValue(profile(['MONEY_CONTROL'],['other']));expect((await post(approve)).status).toBe(403);expect((await GET()).status).toBe(403);expect(mocks.read).not.toHaveBeenCalled();});
 it('filters explicitly foreign payments/budgets from the canonical response',async()=>{mocks.read.mockResolvedValue({revision:4,state:{payments:[payment,{...payment,id:'other',propertyId:'other'}],paymentBudgets:[budget,{...budget,id:'foreign',propertyId:'other'}]}});const response=await GET(),payload=await response.json();expect(payload.payments).toEqual([payment]);expect(payload.budgets).toEqual([budget]);});
 it('does not expose budget administration to a request-only reader',async()=>{mocks.profile.mockResolvedValue(profile(['PAYMENT_REQUEST_CREATE']));const payload=await (await GET()).json();expect(payload.budgets).toEqual([]);expect(payload.authority).toMatchObject({create:true,manageBudget:false,approve:false});});
 it('budget changed since the displayed revision stops approval before write',async()=>{mocks.read.mockResolvedValue({revision:5,state:{payments:[payment],paymentBudgets:[{...budget,amount:0}]}});expect((await post(approve)).status).toBe(409);expect(mocks.save).not.toHaveBeenCalled();});
 it('only one concurrent approval can commit; the loser never retries against stale projection',async()=>{mocks.save.mockResolvedValueOnce({ok:true,document:{revision:5}}).mockResolvedValueOnce({ok:false});const responses=await Promise.all([post(approve),post(approve)]);expect(responses.map(r=>r.status).sort()).toEqual([200,409]);expect(mocks.save).toHaveBeenCalledTimes(2);});
 it('storage failure cannot return an approved success',async()=>{mocks.save.mockRejectedValue(new Error('Unavailable'));const response=await post(approve);expect(response.status).toBe(503);expect(await response.json()).toMatchObject({ok:false});});
 it('wrong payment status and malformed revisions are rejected without writing',async()=>{expect((await post({...approve,expectedStatus:'APPROVED'})).status).toBe(409);expect((await post({...approve,expectedRevision:-1})).status).toBe(400);expect(mocks.save).not.toHaveBeenCalled();});
 it('unauthenticated requests do not inspect money data',async()=>{mocks.session.mockResolvedValue(null);expect((await GET()).status).toBe(401);expect((await post(approve)).status).toBe(401);expect(mocks.read).not.toHaveBeenCalled();});
});

describe('D-M1 atomic request command persistence',()=>{
 it('commits review and approval together with one CAS save and preserves unrelated state',async()=>{
  const original={...payment,status:'REQUESTED',category:undefined,budgetBucket:undefined,allocationMonth:undefined};
  const state={payments:[original],tasks:[{id:'unchanged'}]},before=structuredClone(state);
  mocks.read.mockResolvedValue({revision:4,state});
  const response=await post({...approve,expectedStatus:'REQUESTED',category,bucket:'HOSTEL_OPERATING'});
  expect(response.status).toBe(200);expect(mocks.save).toHaveBeenCalledTimes(1);expect(mocks.save.mock.calls[0][2]).toBe(4);
  const saved=mocks.save.mock.calls[0][1];expect(saved.payments[0].status).toBe('APPROVED');
  expect(saved.payments[0].history.map((entry:{action:string})=>entry.action)).toEqual(['CLASSIFY','APPROVE']);expect(saved.tasks).toEqual(state.tasks);expect(state).toEqual(before);
 });
 it('a rejected classification cannot leave a partial review in storage',async()=>{
  mocks.read.mockResolvedValue({revision:4,state:{payments:[{...payment,status:'REQUESTED',category:undefined}]}});
  const response=await post({...approve,expectedStatus:'REQUESTED',category:{level1:'invalid'},bucket:'HOSTEL_OPERATING'});
  expect(response.status).toBe(400);expect(mocks.save).not.toHaveBeenCalled();
 });
 it('classification authority is still required in addition to approval for a new request',async()=>{
  mocks.profile.mockResolvedValue(profile(['PAYMENT_REQUEST_APPROVE']));
  mocks.read.mockResolvedValue({revision:4,state:{payments:[{...payment,status:'REQUESTED',category:undefined}]}});
  const response=await post({...approve,expectedStatus:'REQUESTED',category,bucket:'HOSTEL_OPERATING'});
  expect(response.status).toBe(403);expect(mocks.save).not.toHaveBeenCalled();
 });
 it('budget availability errors do not block canonical approval or masquerade as zero budget',async()=>{
  mocks.read.mockResolvedValue({revision:4,state:{payments:[payment],paymentBudgets:'corrupted'}});
  const response=await post(approve),body=await response.json();expect(response.status).toBe(200);expect(body.payment.status).toBe('APPROVED');expect(body.budgetError).toMatch(/comparison unavailable/);expect(body.payment.approval.position).toBeUndefined();
 });
 it('a second authenticated user reads the same canonical approval after reload',async()=>{
  const result=await post(approve);expect(result.status).toBe(200);
  mocks.read.mockResolvedValue({revision:5,state:mocks.save.mock.calls[0][1]});
  mocks.session.mockResolvedValue({id:'second-actor',displayName:'Second manager',role:'Operations Manager'});
  const reloaded=await (await GET()).json();expect(reloaded.actorId).toBe('second-actor');expect(reloaded.payments[0]).toEqual((await result.json()).payment);
 });
 it('inline payment reference and paid status are persisted together without a schedule',async()=>{
  mocks.read.mockResolvedValue({revision:4,state:{payments:[{...payment,status:'APPROVED'}]}});
  const response=await post({action:'RECORD_PAYMENT',paymentId:'p',expectedStatus:'APPROVED',expectedRevision:4,paidAmount:100,paidDate:'2026-10-01',reference:'LOCAL-REFERENCE',note:'No transfer'});
  const body=await response.json();expect(response.status).toBe(200);expect(mocks.save).toHaveBeenCalledTimes(1);expect(body.payment.status).toBe('PAID');expect(body.payment.evidence[0].reference).toBe('LOCAL-REFERENCE');
 });
});
