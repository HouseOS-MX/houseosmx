import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {guestCaseProperty} from '@/domain/front-desk-guest-resolution';
import GuestCarePage from '@/app/operations/guest-care/page';

const session=vi.hoisted(()=>({user:{id:'reception'},profile:{id:'desk',permissions:'ALL',properties:'ALL'},verification:'AUTHENTICATED'}));
const route=vi.hoisted(()=>({id:'Desk / #1' as string|null}));
vi.mock('next/navigation',()=>({useSearchParams:()=>new URLSearchParams(route.id===null?[]:[['case',route.id]])}));
vi.mock('next/link',()=>({default:({prefetch,...props}:React.ComponentProps<'a'>&{prefetch?:boolean})=><a {...props}/>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>session}));
vi.mock('@/components/GuestIssueCapture311',()=>({default:()=>null}));
const caseRecord={id:'Desk / #1',guest:'Synthetic guest',category:'Complaint',status:'OPEN',detail:'Original saved case',severity:'low',guestOwner:'Reception',opsOwner:'Reception',lifecycleVersion:4};
const entry={sourceRef:caseRecord.id,treatment:'ACTIVE',reason:'Current work'};
const result=()=>({ok:true,propertyId:guestCaseProperty,caseRecord,queueEntry:entry,conductCapabilities:{}});
let tree:ReactTestRenderer|undefined,fetcher:ReturnType<typeof vi.fn>,onTimer:()=>void;
const screen=()=>JSON.stringify(tree!.toJSON());
const mount=async()=>act(async()=>{tree=create(<GuestCarePage/>);});
const update=async()=>act(async()=>{tree!.update(<GuestCarePage/>);});
beforeEach(()=>{
 route.id=caseRecord.id;session.verification='AUTHENTICATED';session.user.id='reception';
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{setInterval:(fn:()=>void)=>{onTimer=fn;return 1;},clearInterval:()=>{}});
 vi.stubGlobal('document',{getElementById:()=>null});
 fetcher=vi.fn(async()=>Response.json(result()));vi.stubGlobal('fetch',fetcher);
});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;vi.unstubAllGlobals();});
describe('linked case',()=>{
 it('requests only the exact encoded case, including on refresh, and shows its original workflow',async()=>{
  await mount();
  const url='/api/guest-care?caseId=Desk+%2F+%231&view=detail';
  expect(screen()).toContain('Original saved case');expect(screen()).toContain('Start care');
  expect(screen()).not.toContain('current guest-care concerns');expect(screen()).not.toContain('Complaint pattern engine');
  expect(tree!.root.findByType('a').props.href).toBe('/operations/guest-care');
  await act(async()=>onTimer());expect(fetcher.mock.calls.map(c=>c[0])).toEqual([url,url]);
 });
 it('refreshes only the selected case after a saved action with its original expected version',async()=>{
  await mount();
  const started={...caseRecord,status:'RECOVERY_IN_PROGRESS',lifecycleVersion:5};
  fetcher.mockResolvedValueOnce(Response.json({ok:true,caseRecord:started}));
  fetcher.mockResolvedValueOnce(Response.json({...result(),caseRecord:started}));
  await act(async()=>tree!.root.findAllByType('button').find(b=>b.children.join('')==='Start care')!.props.onClick());
  const write=fetcher.mock.calls.find(c=>c[1]?.method==='POST')!;
  expect(JSON.parse(write[1].body)).toMatchObject({id:caseRecord.id,action:'START_CARE',expectedVersion:4});
  expect(fetcher.mock.calls.filter(c=>c[1]?.method!=='POST').map(c=>c[0])).toEqual(Array(2).fill('/api/guest-care?caseId=Desk+%2F+%231&view=detail'));
  expect(screen()).toContain('Route cause');
 });
 it('hides totals and empty-queue claims until authenticated classification arrives',async()=>{
  let complete!:(r:Response)=>void;fetcher.mockImplementationOnce(()=>new Promise<Response>(resolve=>{complete=resolve;}));
  await mount();expect(screen()).toContain('Opening case');expect(screen()).not.toContain('No confirmed active');
  expect(screen()).not.toContain('current guest-care concerns');expect(screen()).not.toContain('Original saved case');
  await act(async()=>complete(Response.json(result())));expect(screen()).toContain('Original saved case');
 });
 it.each([
  ['wrong property',{propertyId:'other'}],['wrong case',{caseRecord:{...caseRecord,id:'different'}}],
  ['wrong classification',{queueEntry:{...entry,sourceRef:'other'}}],['unknown classification',{queueEntry:{...entry,treatment:'OTHER'}}],
  ['missing classification',{queueEntry:null}]
 ])('protects the row on %s and offers access to the full queue',async(_,patch)=>{
  fetcher.mockResolvedValue(Response.json({...result(),...patch}));await mount();
  expect(screen()).toContain('Case unavailable');expect(screen()).not.toContain('Original saved case');
  expect(screen()).not.toContain('Start care');expect(fetcher).toHaveBeenCalledTimes(1);
 });
 it('clears private details on loss of access and ignores a late response from the previous identity',async()=>{
  let complete!:(r:Response)=>void;fetcher.mockImplementationOnce(()=>new Promise<Response>(resolve=>{complete=resolve;}));await mount();
  session.verification='VERIFICATION_UNAVAILABLE';await update();await act(async()=>complete(Response.json(result())));
  expect(screen()).toContain('Verified Guest Care access is required');expect(screen()).not.toContain('Original saved case');
  expect(fetcher).toHaveBeenCalledTimes(1);
 });
 it('removes previously accepted private detail when a refresh is forbidden',async()=>{
  await mount();expect(screen()).toContain('Original saved case');
  fetcher.mockResolvedValueOnce(Response.json({ok:false,error:'Permission denied.'},{status:403}));await act(async()=>onTimer());
  expect(screen()).toContain('Permission denied');expect(screen()).not.toContain('Original saved case');expect(screen()).not.toContain('Start care');
 });
 it('loads the full queue only after navigating to View all cases',async()=>{
  await mount();
  fetcher.mockResolvedValueOnce(Response.json({ok:true,cases:[caseRecord],queue:[entry]}));
  route.id=null;await update();expect(fetcher.mock.calls.map(c=>c[0]).at(-1)).toBe('/api/guest-care');
  expect(screen()).toContain('current guest-care concerns');expect(screen()).toContain('Complaint pattern engine');
 });
});
