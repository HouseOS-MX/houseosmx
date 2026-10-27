import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {DailyBriefNarrative} from '@/components/DailyBriefNarrative';
const m=vi.hoisted(()=>({session:{} as any,timers:[] as Array<()=>void>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>m.session}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{operatingDate:'2026-10-27'}})}));
const authorized=(id='reader',permissions:any=['DAILY_BRIEFING','FRONT_DESK_VIEW','GUEST_VIEW','GUEST_MOMENTS_VIEW'],properties:any=['8335835769864192'])=>({user:{id,role:'Reception',active:true},profile:{id,permissions,properties},verification:'AUTHENTICATED'});
const brief=(text='CURRENT OPERATIONAL CONTENT')=>({audience:'front-desk',date:'2026-10-27',generatedAt:'2026-10-27T13:00:00Z',sourceSnapshotGeneratedAt:'2026-10-27T13:00:00Z',view:{sections:[{title:'Operational picture',paragraphs:[text]}],successConditions:[],commitments:[]}});
let view:ReactTestRenderer|undefined;
const output=()=>JSON.stringify(view!.toJSON());
const mount=async()=>{await act(async()=>{view=create(<DailyBriefNarrative audience="front-desk"/>)});};
const update=async()=>{await act(async()=>view!.update(<DailyBriefNarrative audience="front-desk"/>));};
beforeEach(()=>{m.session=authorized();m.timers=[];vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval:vi.fn((f:()=>void)=>{m.timers.push(f);return m.timers.length}),clearInterval:vi.fn()});vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:true,brief:brief(),canRepublish:false})));});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals();});
describe('Daily Brief authority lifetime',()=>{
 it('rejects a late response from the previous account, including a return to that account',async()=>{
  let release!:(r:Response)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise<Response>(r=>release=r));await mount();
  const signal=vi.mocked(fetch).mock.calls[0][1]?.signal;
  m.session=authorized('other');await update();expect(output()).toContain('CURRENT OPERATIONAL CONTENT');
  m.session=authorized();await update();await act(async()=>release(Response.json({ok:true,brief:brief('OLD ACCOUNT RESPONSE')})));
  expect(output()).not.toContain('OLD ACCOUNT RESPONSE');expect(signal?.aborted).toBe(true);
 });
 it.each(['permission','property','inactive','unverified','signed-out'])('removes authorized content on %s change',async kind=>{
  await mount();expect(output()).toContain('CURRENT OPERATIONAL CONTENT');
  if(kind==='permission')m.session=authorized('reader',['FRONT_DESK_VIEW']);
  if(kind==='property')m.session=authorized('reader',undefined,['another-property']);
  if(kind==='inactive')m.session={...authorized(),user:{...authorized().user,active:false}};
  if(kind==='unverified')m.session={...authorized(),verification:'VERIFICATION_UNAVAILABLE'};
  if(kind==='signed-out')m.session={...authorized(),verification:'CONFIRMED_UNAUTHENTICATED'};
  await update();expect(output()).not.toContain('CURRENT OPERATIONAL CONTENT');expect(output()).not.toContain('Brief record');expect(output()).toContain('access');
 });
 it('rereads after same-user guest permission reduction without retaining guest content',async()=>{
  await mount();vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:true,brief:brief('REDACTED CURRENT VIEW')}));
  m.session=authorized('reader',['DAILY_BRIEFING','FRONT_DESK_VIEW']);await update();expect(output()).not.toContain('CURRENT OPERATIONAL CONTENT');expect(output()).toContain('REDACTED CURRENT VIEW');expect(fetch).toHaveBeenCalledTimes(2);
 });
 it('requires a fresh read after sign-out and reauthentication',async()=>{
  await mount();m.session={...authorized(),verification:'CONFIRMED_UNAUTHENTICATED'};await update();
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:true,brief:brief('NEW SESSION READBACK')}));m.session=authorized();await update();expect(output()).toContain('NEW SESSION READBACK');expect(output()).not.toContain('CURRENT OPERATIONAL CONTENT');
 });
 it('discards an in-flight read when the same user loses access',async()=>{
  let release!:(r:Response)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise<Response>(r=>release=r));await mount();m.session=authorized('reader',[]);await update();await act(async()=>release(Response.json({ok:true,brief:brief('REVOKED CONTENT')})));expect(output()).not.toContain('REVOKED CONTENT');expect(fetch).toHaveBeenCalledTimes(1);
 });
 it('binds an in-flight response to its requested publication date',async()=>{
  let release!:(r:Response)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise<Response>(r=>release=r));await mount();vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:true,brief:{...brief('OTHER DATE'),date:'2026-10-26'}}));await act(async()=>view!.update(<DailyBriefNarrative audience="front-desk" date="2026-10-26"/>));await act(async()=>release(Response.json({ok:true,brief:brief('OLD DATE')})));expect(output()).toContain('OTHER DATE');expect(output()).not.toContain('OLD DATE');expect(String(vi.mocked(fetch).mock.calls[1][0])).toContain('date=2026-10-26');
 });
 it.each([401,403])('removes an earlier authorized read when subsequent GET returns %i',async status=>{
  await mount();expect(output()).toContain('CURRENT OPERATIONAL CONTENT');expect(m.timers).toHaveLength(1);
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:false,error:'Daily Brief access denied.'},{status}));await act(async()=>m.timers[0]());
  expect(output()).not.toContain('CURRENT OPERATIONAL CONTENT');expect(output()).not.toContain('Brief record');expect(output()).toContain('access denied');
 });
 it('does not let an older allowed refresh replace a newer denied read',async()=>{
  await mount();let release!:(r:Response)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise<Response>(r=>release=r));await act(async()=>m.timers[0]());
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:false,error:'Current access denied'},{status:403}));await act(async()=>m.timers[0]());await act(async()=>release(Response.json({ok:true,brief:brief('LATE PROTECTED CONTENT')})));
  expect(output()).not.toContain('LATE PROTECTED CONTENT');expect(output()).not.toContain('CURRENT OPERATIONAL CONTENT');
 });
 it('keeps authorized Owner publication behavior and discards a late republish response after a context change',async()=>{
  m.session={...authorized('owner','ALL','ALL'),user:{id:'owner',role:'Owner',active:true}};
  const full={...brief('OWNER RETAINED'),audience:undefined,operationalView:brief('OWNER RETAINED').view};delete full.audience;
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:true,brief:full,canRepublish:true}));await act(async()=>{view=create(<DailyBriefNarrative/>)});
  const button=view!.root.findAllByType('button').find(b=>String(b.children).includes('Regenerate'))!;expect(button).toBeTruthy();
  let release!:(r:Response)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise<Response>(r=>release=r));await act(async()=>button.props.onClick());
  m.session=authorized('restricted',[]);await act(async()=>view!.update(<DailyBriefNarrative/>));await act(async()=>release(Response.json({ok:true,brief:full,message:'OLD REPUBLISH CONFIRMATION'})));
  expect(output()).not.toContain('OWNER RETAINED');expect(output()).not.toContain('OLD REPUBLISH CONFIRMATION');expect(output()).not.toContain('Regenerate and republish');
 });
 it('retains the authorized Owner success confirmation and current publication',async()=>{
  m.session={...authorized('owner','ALL','ALL'),user:{id:'owner',role:'Owner',active:true}};
  const full={date:'2026-10-27',generatedAt:'2026-10-27T13:00:00Z',sourceSnapshotGeneratedAt:'2026-10-27T13:00:00Z',operationalView:brief('OWNER CURRENT').view};vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:true,brief:full,canRepublish:true}));await act(async()=>{view=create(<DailyBriefNarrative/>)});
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:true,brief:{...full,operationalView:brief('OWNER REPUBLISHED').view},message:'Canonical publication confirmed'}));await act(async()=>view!.root.findAllByType('button').find(b=>String(b.children).includes('Regenerate'))!.props.onClick());expect(output()).toContain('OWNER REPUBLISHED');expect(output()).toContain('Canonical publication confirmed');expect(m.timers).toHaveLength(0);
 });
});
