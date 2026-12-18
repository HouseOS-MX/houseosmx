import {beforeEach,describe,expect,it,vi} from 'vitest';
import {GET,POST} from '@/app/api/operations/owner-interventions/route';
import {dayInMexico,weekCounts,currentClass,type Intervention} from '@/domain/owner-interventions';
import {BUSINESS_PLAN_PROPERTY} from '@/domain/business-plan';
import {isAllowedSharedScope} from '@/server/shared-state-policy';
const mocks=vi.hoisted(()=>({auth:vi.fn(),read:vi.fn(),save:vi.fn()}));
vi.mock('@/server/data-access',()=>({authorizeDataAccess:mocks.auth}));
vi.mock('@/server/house-store',()=>({getSharedDocumentRaw:mocks.read,saveSharedDocument:mocks.save}));
const scope='owner-interventions-v1:'+BUSINESS_PLAN_PROPERTY;
const initial={version:1,ownerUserId:'bound',propertyId:BUSINESS_PLAN_PROPERTY,entries:[] as Intervention[],decisions:[]};
const doc={scope,revision:1,state:initial};
const access={user:{id:'bound',active:true,role:'Owner'},profile:{properties:[BUSINESS_PLAN_PROPERTY],permissions:['HOUSE_OVERVIEW_VIEW']}};
const add={kind:'add',revision:1,date:'2025-05-10',area:'Desk',issue:'Late',action:'Checked',classification:'Pending review',evidence:''};
const post=(body:object,origin='https://test.local')=>POST(new Request('https://test.local/api/operations/owner-interventions',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}));
beforeEach(()=>{
 vi.resetAllMocks();mocks.auth.mockResolvedValue(access);mocks.read.mockResolvedValue(doc);
 mocks.save.mockImplementation(async(scope,state,r)=>{
  const document={scope,state,revision:r+1};mocks.read.mockResolvedValue(document);return {ok:true,document};
 });
});
describe('bound private intervention log',()=>{
 it('excludes the generic shared route and omits the private binding',async()=>{
  expect(isAllowedSharedScope(scope)).toBe(false);
  const result=await GET();expect(result.headers.get('cache-control')).toContain('no-store');
  expect(Object.keys(await result.json()).sort()).toEqual(['decisions','entries','revision','today']);
  expect(mocks.read).toHaveBeenCalledWith(scope);
 });
 it.each([{id:'another-owner'},{active:false},{role:'General Manager'},{role:'Reception'}])('denies both paths to %o',async override=>{
  mocks.auth.mockResolvedValue({...access,user:{...access.user,...override}});
  expect((await GET()).status).toBe(403);expect((await post({...add,ownerUserId:'bound'})).status).toBe(403);
  expect(mocks.save).not.toHaveBeenCalled();
 });
 it('denies signed out, other property and cross-origin access',async()=>{
  mocks.auth.mockResolvedValueOnce({response:new Response(null,{status:401})});
  expect((await GET()).status).toBe(401);expect((await post(add,'https://other.local')).status).toBe(403);
  mocks.auth.mockResolvedValue({...access,profile:{...access.profile,properties:[]}});
  expect((await GET()).status).toBe(403);expect(mocks.read).not.toHaveBeenCalled();
 });
 it.each([null,{...doc,state:{...initial,entries:[{}]}},{...doc,state:{...initial,propertyId:'other'}}])('never creates or replaces a missing or invalid import',async bad=>{
  mocks.read.mockResolvedValue(bad);expect((await post(add)).status).toBe(503);expect(mocks.save).not.toHaveBeenCalled();
 });
 it('adds one, verifies persistence and appends decisions without replacing originals',async()=>{
  const result=await (await post({...add,entries:['forged'],ownerUserId:'other',source:'Workbook'})).json();
  expect(result.entries).toHaveLength(1);
  expect(mocks.save).toHaveBeenCalledWith(scope,expect.objectContaining({ownerUserId:'bound'}),1,'bound');
  const first=result.entries[0];expect(first.source).toBe('Deeper House');
  const review={kind:'review',revision:2,entryId:first.id,classification:'Avoidable',note:'Reason'};
  expect((await post(review)).status).toBe(200);
  expect((await post(review)).status).toBe(409);
  const view=await (await GET()).json();
  expect(view.entries).toEqual([first]);expect(view.decisions).toHaveLength(1);expect(currentClass(view,first)).toBe('Avoidable');
 });
 it.each([{kind:'delete'},{date:'2025-02-29'},{date:'2999-01-01'},{action:' '},{area:4},{classification:'other'},{kind:'review',entryId:'other'}])('rejects invalid input %o',async input=>{
  expect((await post({...add,...input})).status).toBe(400);expect(mocks.save).not.toHaveBeenCalled();
 });
 it('rejects concurrent edits and unconfirmed saves',async()=>{
  mocks.save.mockResolvedValueOnce({ok:false}).mockResolvedValueOnce({ok:true});
  expect((await post(add)).status).toBe(409);expect((await post(add)).status).toBe(503);
 });
 it('counts once per intervention on Monday boundaries in Mexico City',()=>{
  expect(dayInMexico(new Date('2025-05-12T05:30Z'))).toBe('2025-05-11');
  const entries=['2025-05-04','2025-05-05','2025-05-11','2025-05-12'].map((date,i)=>({...add,id:String(i),date,source:'Workbook',recordedAt:'2025-05-12'} as Intervention));
  expect(weekCounts({today:'2025-05-12',revision:1,entries,decisions:[{entryId:'3',at:'2025-05-12',classification:'Avoidable',note:'Reviewed'}]})).toMatchObject({total:4,previous:2,thisWeek:1,avoidable:1,pending:0});
 });
});
