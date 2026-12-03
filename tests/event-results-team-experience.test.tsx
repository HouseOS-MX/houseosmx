import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {luchaResultsRecoveryFixture} from './fixtures/lucha-results-recovery';
import type {EventPlan} from '@/domain/tools';
import {restoreTeamExperienceNavigation,teamExperience} from '@/lib/team-experience';
const runtime=vi.hoisted(()=>({userId:'synthetic-manager',plan:null as EventPlan|null,refresh:vi.fn()}));
vi.mock('next/navigation',()=>({useParams:()=>({id:'synthetic-lucha-2026-10-20'})}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:runtime.userId,displayName:'Synthetic Manager'},profile:{permissions:'ALL',properties:'ALL'}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{eventPlans:runtime.plan?[runtime.plan]:[],calendarEvents:[]},refreshToolsConfirmed:runtime.refresh})}));
vi.mock('@/components/EventCommandExecution',()=>({EventCommandExecution:()=>null}));
import EventCommandPage from '@/app/operations/events/[id]/page';
let root:ReactTestRenderer|undefined,canonical:EventPlan,fetcher:ReturnType<typeof vi.fn>,cache:Map<string,string>,frames:Array<()=>void>;
const payload=()=>({ok:true,revision:3,event:luchaResultsRecoveryFixture().calendarEvents[1],plan:canonical,nightBarRevenue:{state:'UNKNOWN'},canEditDebrief:true,debriefPeople:[],approvedActions:[],requirements:[],requirementsState:'AVAILABLE',requirementCounts:null,marketing:[],history:[]});
const mount=async()=>act(async()=>{root=create(<EventCommandPage/>);});
const button=(name:string)=>root!.root.findAllByType('button').find(node=>node.children.join('')===name)!;
const field=(label:string)=>root!.root.findByProps({'aria-label':label});
const edit=async(label:string,value:string)=>act(async()=>field(label).props.onChange({target:{value}}));
const paint=async()=>act(async()=>{frames.splice(0).forEach(frame=>frame());frames.splice(0).forEach(frame=>frame());});
// Real clicks intentionally return void. Observe committed terminal UI before
// flushing the timing frames; a frame is not proof async receipt hashing ended.
const idle=async()=>vi.waitFor(async()=>{await act(async()=>{});expect(root!.root.findAllByType('button').some(node=>['Saving…','Checking…'].includes(node.children.join('')))).toBe(false);});
const action=async(name:string)=>{await act(async()=>button(name).props.onClick());await idle();await paint();};
const saves=()=>teamExperience.snapshot().samples.filter(sample=>sample.metric==='SAVE');
const reopens=()=>teamExperience.snapshot().samples.filter(sample=>sample.metric==='REOPEN');
const writes=()=>fetcher.mock.calls.filter(([,init])=>init?.method==='PATCH').map(([,init])=>JSON.parse(String(init.body)));
beforeEach(()=>{
 canonical=luchaResultsRecoveryFixture().eventPlans[1];runtime.plan=canonical;runtime.userId='synthetic-manager';runtime.refresh=vi.fn(async()=>{runtime.plan=canonical;});cache=new Map();frames=[];
 teamExperience.reset();restoreTeamExperienceNavigation(false);teamExperience.configure(true,'SYNTHETIC_MOBILE');
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('document',{visibilityState:'visible'});vi.stubGlobal('requestAnimationFrame',(frame:()=>void)=>{frames.push(frame);return frames.length;});vi.stubGlobal('window',{sessionStorage:{getItem:(key:string)=>cache.get(key)??null,setItem:(key:string,value:string)=>cache.set(key,value),removeItem:(key:string)=>cache.delete(key)}});
 fetcher=vi.fn(async(_url:string,init?:RequestInit)=>{if(!init?.method)return Response.json(payload());const input=JSON.parse(String(init.body));canonical=input.results?{...canonical,...input.results}:{...canonical,debrief:input.debrief};return Response.json({ok:true,revision:3,plan:canonical});});vi.stubGlobal('fetch',fetcher);
});
afterEach(async()=>{if(root)await act(async()=>root!.unmount());root=undefined;teamExperience.reset();restoreTeamExperienceNavigation(false);vi.restoreAllMocks();vi.unstubAllGlobals();});

describe('actual dated brief timing follows its original canonical save proof',()=>{
 it('waits for the populated occurrence and two frames rather than its loading text',async()=>{
  let release!:(response:Response)=>void;fetcher.mockImplementationOnce(()=>new Promise<Response>(resolve=>{release=resolve;}));await mount();expect(teamExperience.snapshot().samples[0]).toMatchObject({metric:'OPEN',outcome:'PENDING'});await paint();expect(teamExperience.snapshot().samples[0].outcome).toBe('PENDING');await act(async()=>release(Response.json(payload())));expect(teamExperience.snapshot().samples[0].outcome).toBe('PENDING');await paint();expect(teamExperience.snapshot().samples[0]).toMatchObject({metric:'OPEN',outcome:'CONFIRMED'});expect(reopens()).toEqual([]);
 });
 it('excludes no-op saves and records a proven local rejection without losing entries',async()=>{
  await mount();await paint();await action('Save event results');expect(saves()).toEqual([]);expect(writes()).toEqual([]);
  await edit('Average attendance verification','VERIFIED_MANUAL');await action('Save event results');expect(saves()).toEqual([expect.objectContaining({outcome:'FAILED'})]);expect(writes()).toEqual([]);expect(field('Average attendance verification').props.value).toBe('VERIFIED_MANUAL');
 });
 it('keeps one save tap through an unavailable readback and a later exact read-only check',async()=>{
  await mount();await paint();await edit('What worked?','Synthetic durable learning');let accepted=false,readable=false;
  fetcher.mockImplementation(async(_url:string,init?:RequestInit)=>{if(init?.method){accepted=true;canonical={...canonical,debrief:JSON.parse(String(init.body)).debrief};return Response.json({ok:true,revision:3,plan:canonical});}return accepted&&!readable?Response.json({ok:false},{status:503}):Response.json(payload());});
  await action('Save debrief only');expect(saves()).toEqual([expect.objectContaining({outcome:'UNCONFIRMED'})]);expect(writes()).toHaveLength(1);readable=true;await action('Check whether it saved');expect(saves()).toEqual([expect.objectContaining({outcome:'CONFIRMED',confirmation:'AFTER_CHECKING'})]);expect(writes()).toHaveLength(1);expect(reopens()).toEqual([]);
 });
 it('uses restored original proof for a separate reopen check without backfilling an old save timer',async()=>{
  await mount();await paint();await edit('What worked?','Synthetic original stored result');let readable=false;
  fetcher.mockImplementation(async(_url:string,init?:RequestInit)=>{if(init?.method){canonical={...canonical,...JSON.parse(String(init.body)).results};throw Error('Synthetic lost reply');}return readable?Response.json({...payload(),receipt:{status:'CONFIRMED',requestId:writes()[0]?.requestId,revision:3}}):Response.json({ok:false},{status:503});});
  await action('Save event results');expect(saves()[0].outcome).toBe('UNCONFIRMED');await act(async()=>root!.unmount());root=undefined;readable=true;await mount();await paint();expect(reopens()).toEqual([]);await action('Check whether it saved');expect(reopens()).toEqual([expect.objectContaining({outcome:'CONFIRMED',basis:'TAP'})]);expect(saves()).toEqual([expect.objectContaining({outcome:'UNCONFIRMED'})]);expect(writes()).toHaveLength(1);
  const exported=JSON.stringify(teamExperience.snapshot().samples);for(const privateValue of['synthetic-manager','synthetic-lucha','Synthetic original stored result',writes()[0].requestId])expect(exported).not.toContain(privateValue);
 });
 it('never turns a restored write retry into proof that the prior save survived reopening',async()=>{
  await mount();await paint();await edit('What worked?','Synthetic retained retry');let committed=false;
  fetcher.mockImplementation(async(_url:string,init?:RequestInit)=>{if(init?.method){if(writes().length===1)throw Error('Synthetic lost request');canonical={...canonical,...JSON.parse(String(init.body)).results};committed=true;return Response.json({ok:true,revision:3,plan:canonical});}return Response.json({...payload(),receipt:{status:committed?'CONFIRMED':'ABSENT',requestId:writes()[0]?.requestId,revision:3}});});
  await action('Save event results');await act(async()=>root!.unmount());root=undefined;await mount();await paint();await action('Check whether it saved');expect(reopens()[0].outcome).toBe('UNCONFIRMED');await action('Retry original save');expect(writes()).toHaveLength(2);expect(writes()[1]).toEqual(writes()[0]);expect(reopens()[0].outcome).toBe('UNAVAILABLE');expect(saves()).toHaveLength(1);expect(saves()[0].outcome).toBe('UNCONFIRMED');
 });
 it('keeps continuous same-screen retry in the original save sample',async()=>{
  await mount();await paint();await edit('What worked?','Synthetic continuous retry');let committed=false;
  const nativeDigest=crypto.subtle.digest.bind(crypto.subtle);let digests=0,releaseRetry:(()=>Promise<void>)|undefined;
  vi.spyOn(crypto.subtle,'digest').mockImplementation((algorithm,data)=>++digests!==2?nativeDigest(algorithm,data):new Promise<ArrayBuffer>((resolve,reject)=>{releaseRetry=async()=>{try{resolve(await nativeDigest(algorithm,data))}catch(error){reject(error)}}}));
  fetcher.mockImplementation(async(_url:string,init?:RequestInit)=>{if(init?.method){if(writes().length===1)throw Error('Synthetic lost request');canonical={...canonical,...JSON.parse(String(init.body)).results};committed=true;return Response.json({ok:true,revision:3,plan:canonical});}return Response.json({...payload(),receipt:{status:committed?'CONFIRMED':'ABSENT',requestId:writes()[0]?.requestId,revision:3}});});
  await action('Save event results');await act(async()=>button('Retry original save').props.onClick());await paint();
  expect(releaseRetry).toBeTypeOf('function');expect(writes()).toHaveLength(1);expect(button('Retry original save').props.disabled).toBe(true);expect(saves()[0].outcome).toBe('UNCONFIRMED');
  await act(async()=>{await releaseRetry!();});await idle();await paint();expect(writes()).toHaveLength(2);expect(writes()[1]).toEqual(writes()[0]);expect(saves()).toEqual([expect.objectContaining({outcome:'CONFIRMED',confirmation:'AFTER_CHECKING'})]);expect(reopens()).toEqual([]);
 });
});
