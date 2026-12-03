import React,{StrictMode} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {AccessProfile} from '@/config/access/permissions';
import type {GuestCase} from '@/domain/types';
import {applyCaseTransition} from '@/domain/guest-case-lifecycle';
import {confirmsResolution,frontDeskResolution,guestCaseProperty,type ResolutionIntent} from '@/domain/front-desk-guest-resolution';
import {clearClientSecurity,establishClientSecurity} from '@/lib/client-security-context';
import {useFrontDeskGuestResolution} from '@/lib/use-front-desk-guest-resolution';

const session=vi.hoisted(()=>({user:{id:'reception',role:'Reception'},profile:{id:'p',label:'Reception',mode:'ROLE',permissions:['GUEST_CASE_VIEW','GUEST_FOLLOWUP_RESOLVE'],properties:['8335835769864192']} as AccessProfile,verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>session}));
const note='The guest confirmed the replacement arrived.';
const row=(id:string):GuestCase=>({id,guest:'Same title',category:'Guest request',detail:'Promised replacement',guestOwner:'Reception',opsOwner:'Cleaning',severity:'low',status:'FOLLOW_UP_PENDING',time:'2026-12-02T18:00:00Z',operationalOutcome:'RESTORED',followUpStatus:'DUE'});
const intentFor=(id:string,operationId:string):ResolutionIntent=>({id,operationId,action:'COMPLETE_FOLLOW_UP',expectedVersion:0,actorId:'reception'});
const resolveRow=(intent:ResolutionIntent)=>applyCaseTransition(row(intent.id),{type:'COMPLETE_FOLLOW_UP',outcome:'RECOVERED',note},intent,{id:intent.actorId,displayName:'Reception'},'2026-12-02T19:00:00Z');
const reply=(caseRecord:GuestCase)=>Response.json({ok:true,propertyId:guestCaseProperty,caseRecord});
let api:ReturnType<typeof useFrontDeskGuestResolution>,view:ReactTestRenderer|undefined;
function Harness({date}:{date:string}){api=useFrontDeskGuestResolution(date);return null;}
const render=(date:string)=> <StrictMode><Harness date={date}/></StrictMode>;
beforeEach(async()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 session.user={id:'reception',role:'Reception'};establishClientSecurity(session.user,session.profile);
 await act(async()=>{view=create(render('2026-12-02'));});
});
afterEach(async()=>{await act(async()=>view?.unmount());view=undefined;clearClientSecurity();vi.unstubAllGlobals();});
it('confirms exact ID, version, actor, action, operation and the saved outcome',()=>{
 const intent=intentFor('A','op'),saved=resolveRow(intent);
 expect(confirmsResolution(saved,intent)).toBe(true);
 for(const change of [{id:'B'},{expectedVersion:1},{actorId:'other'},{operationId:'other'},{action:'RESOLVE_CONDUCT' as const}])expect(confirmsResolution(saved,{...intent,...change})).toBe(false);
 for(const change of [{followUpStatus:'DUE' as const},{status:'OPEN' as const},{guestOutcome:'UNKNOWN' as const}])expect(confirmsResolution({...saved,...change},intent)).toBe(false);
 const laterClosure={...saved.lifecycleHistory![0],operationId:'another-resolution',actorId:'another-receptionist'};
 expect(confirmsResolution({...saved,lifecycleVersion:4,lifecycleHistory:[...saved.lifecycleHistory!,laterClosure]},intent)).toBe(false);
});
it('keeps unconfirmed work per case and lets staff check again without another mutation',async()=>{
 const a=row('A'),b=row('B');let proveA=false;
 const saved=new Map<string,GuestCase>();
 const fetcher=vi.fn(async(url:string,init?:RequestInit)=>{
  if(init?.method==='POST'){
   const body=JSON.parse(String(init.body)),record=resolveRow(intentFor(body.id,body.operationId));
   saved.set(record.id,record);return reply(record);
  }
  const id=new URL(url,'http://localhost').searchParams.get('caseId')!;
  return reply(id==='A'&&!proveA?a:saved.get(id)!);
 });
 vi.stubGlobal('fetch',fetcher);
 await act(async()=>{await Promise.all([api.resolve(a,note),api.resolve(a,note)]);});
 expect(api.locked('A')).toBe(true);expect(api.locked('B')).toBe(false);expect(api.savedCases.A).toBeUndefined();
 await act(async()=>{await api.resolve(b,note);});expect(api.savedCases.B?.status).toBe('RESOLVED');
 proveA=true;await act(async()=>{await api.checkSaved('A');});
 expect(api.savedCases.A?.status).toBe('RESOLVED');expect(api.locked('A')).toBe(false);
 expect(fetcher.mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(2);
});
it('ignores a delayed response after leaving and returning to the same date and account',async()=>{
 let complete!:(response:Response)=>void;let intent!:ResolutionIntent;
 const fetcher=vi.fn(async(_url:string,init?:RequestInit)=>{
  const posted=JSON.parse(String(init?.body));intent=intentFor(posted.id,posted.operationId);
  return new Promise<Response>(r=>{complete=r;});
 });
 vi.stubGlobal('fetch',fetcher);
 await act(async()=>{void api.resolve(row('A'),note);});expect(api.locked('A')).toBe(true);
 await act(async()=>{view!.update(render('2026-12-03'));});await act(async()=>{view!.update(render('2026-12-02'));});
 await act(async()=>{complete(reply(resolveRow(intent)));});
 expect(fetcher).toHaveBeenCalledTimes(1);expect(api.feedback).toEqual([]);expect(api.savedCases).toEqual({});
});
it('does not save without signed-in authority, adequate evidence and an eligible case',async()=>{
 const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
 const a=row('A');expect(frontDeskResolution(a,{...session.profile,properties:['elsewhere']}).action).toBeNull();
 expect(frontDeskResolution(a,{...session.profile,permissions:['GUEST_CASE_VIEW']}).action).toBeNull();
 await act(async()=>{await api.resolve(a,' ');await api.resolve({...a,status:'OPEN'},note);});
 clearClientSecurity();await act(async()=>{await api.resolve(a,note);});expect(fetcher).not.toHaveBeenCalled();
});

it('confirms an interrupted verbal warning only from its independent matching case read',async()=>{
 const previous=session.profile;
 session.profile={...previous,permissions:['GUEST_CASE_VIEW','GUEST_CONDUCT_LEVEL1_ACTION']};
 try{
  establishClientSecurity(session.user,session.profile);
  await act(async()=>{view!.update(render('2026-12-02'));});
  const at='2026-12-02T18:00:00Z',actor={id:'reception',displayName:'Synthetic Reception'};
  const initial:GuestCase={...row('warning'),status:'OPEN',category:'Guest Conduct & Safety',conduct:{
   propertyId:guestCaseProperty,reservationID:'R',offense:'NOISE_AFTER_QUIET_HOURS',offenseLabel:'Noise after quiet hours',qualifiers:{},
   policyLevel:1,classificationState:'POLICY_ASSIGNED',description:'Synthetic noise',reportingActor:actor,occurredAt:at,createdAt:at,
   managementNotification:'FRONT_DESK',requiredActions:[],evidenceReferences:[],witnessReferences:[],actionsTaken:[],outcome:'OPEN',previousIncidentIds:[],blacklistReview:'NOT_REQUIRED'
  }};
  const request={type:'RECORD_VERBAL_WARNING',note:'test'} as const;
  let saved=initial,showSaved=false;
  const fetcher=vi.fn(async(_url:string,options?:RequestInit)=>{
   if(options?.method==='POST'){
    const body=JSON.parse(String(options.body));
    saved=applyCaseTransition(initial,request,body,actor,at);
    throw new TypeError('Response lost after the write');
   }
   return reply(showSaved?saved:initial);
  });
  vi.stubGlobal('fetch',fetcher);
  await act(async()=>{await api.apply(initial,{...request,note:'   '});});
  expect(fetcher).not.toHaveBeenCalled();
  await act(async()=>{await api.apply(initial,request);});
  expect(api.feedback[0]?.phase).toBe('unconfirmed');
  expect(api.locked(initial.id)).toBe(true);
  expect(api.locked('other')).toBe(false);
  showSaved=true;
  await act(async()=>{await api.checkSaved(initial.id);});
  expect(api.feedback[0]).toMatchObject({phase:'confirmed',message:expect.stringMatching(/verbal warning recorded.*additional processing/i)});
  expect(api.savedCases[initial.id].status).toBe('OPEN');
  expect(api.savedCases[initial.id].conduct?.outcome).toBe('VERBAL_WARNING_RECORDED');
  expect(fetcher.mock.calls.filter(([,options])=>options?.method==='POST')).toHaveLength(1);
 }finally{session.profile=previous;}
});
it('keeps one original named-handoff intent through visible saving, checking, uncertainty and explicit same-body completion',async()=>{
 const previous=session.profile;session.profile={...previous,permissions:['GUEST_CASE_VIEW','SHIFT_EXECUTION','FRONT_DESK_VIEW']};
 try{
  establishClientSecurity(session.user,session.profile);await act(async()=>view!.update(render('2026-12-02')));
  const initial={...row('route'),status:'RECOVERY_IN_PROGRESS' as const},request={type:'ROUTE_OPERATIONAL_CAUSE' as const,recipientPersonId:'recipient',instruction:'Check the service setup.'};
  let releasePost!:(r:Response)=>void,releaseRead!:(r:Response)=>void,saved!:GuestCase,proved=false;
  const posts:any[]=[];let reads=0;
  const proof=()=>Response.json({ok:true,propertyId:guestCaseProperty,caseRecord:saved,handoff:{confirmed:proved,recipientPersonId:'recipient',requirementId:'task'}});
  const fetcher=vi.fn(async(_url:string,options?:RequestInit)=>{
   if(options?.method==='POST'){
    const body=JSON.parse(String(options.body));posts.push(body);
    saved={...applyCaseTransition(initial,request,body,{id:'reception',displayName:'Reception'},'2026-12-02T18:00:00Z'),operationalHandoff:{operationId:body.operationId,expectedVersion:0,requirementId:'task',recipientPersonId:'recipient',recipientName:'Synthetic recipient',senderUserId:'reception',senderName:'Reception',requestedAt:'2026-12-02T18:00:00Z',instruction:request.instruction}};
    if(posts.length===1)return new Promise<Response>(resolve=>{releasePost=resolve;});proved=true;return proof();
   }
   reads++;if(reads===1)return new Promise<Response>(resolve=>{releaseRead=resolve;});return proof();
  });vi.stubGlobal('fetch',fetcher);
  let saving!:Promise<boolean>;await act(async()=>{saving=api.apply(initial,request);});expect(api.feedback[0].phase).toBe('saving');expect(api.locked(initial.id)).toBe(true);
  await act(async()=>{await api.apply(initial,request);});expect(posts).toHaveLength(1);
  await act(async()=>{releasePost(proof());});expect(api.feedback[0].phase).toBe('checking');expect(api.locked(initial.id)).toBe(true);
  await act(async()=>{releaseRead(proof());await saving;});expect(api.feedback[0].phase).toBe('unconfirmed');expect(api.savedCases[initial.id].status).toBe('WAITING_OPS');expect(posts).toHaveLength(1);
  await act(async()=>{await api.finishHandoff(saved);});expect(api.feedback[0].phase).toBe('confirmed');expect(posts).toHaveLength(2);expect(posts[1]).toEqual(posts[0]);
 }finally{session.profile=previous;}
});
it('does not send an unnamed operational handoff',async()=>{
 const previous=session.profile;session.profile={...previous,permissions:['GUEST_CASE_VIEW','SHIFT_EXECUTION','FRONT_DESK_VIEW']};
 try{establishClientSecurity(session.user,session.profile);await act(async()=>view!.update(render('2026-12-02')));const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
 await act(async()=>{await api.apply({...row('route'),status:'RECOVERY_IN_PROGRESS'},{type:'ROUTE_OPERATIONAL_CAUSE'});});expect(fetcher).not.toHaveBeenCalled();
 }finally{session.profile=previous;}
});
