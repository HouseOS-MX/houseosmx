import React from 'react';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {AccessGate,useAccessSession,type SessionUser} from '@/components/AccessGate';
import {overviewFinancialAccess} from '@/domain/overview-financial-access';
import {clientSecurityIdentity,clearClientSecurity,getClientSecuritySnapshot} from '@/lib/client-security-context';
import {useOverviewSource} from '@/lib/use-overview-source';
import {useSharedState} from '@/lib/use-shared-state';
import {rolePermissions,type AccessProfile} from '@/config/access/permissions';
import {expandPermissionCompatibility} from '@/config/access/permission-compat';

// All subjects, credentials, data and endpoints in this fixture are synthetic.
const owner:SessionUser={id:'synthetic-owner',userCode:'91',displayName:'Synthetic Owner',role:'Owner',active:true};
const reception:SessionUser={...owner,id:'synthetic-reception',role:'Reception'};
const profile=(role:SessionUser['role']):AccessProfile=>({id:role,label:role,mode:'ROLE',properties:['8335835769864192'],permissions:expandPermissionCompatibility(rolePermissions[role])});
const fact={ok:true,financial:{collected:9876543},marker:'SYNTHETIC_OWNER_FINANCIAL_ONLY'};
const seed={financial:[] as number[]};
let view:ReactTestRenderer|undefined,subject:SessionUser|null,access:AccessProfile|null;
let handlers:Map<string,Set<(event?:any)=>void>>,timers:Map<number,{fn:()=>void;ms:number}>,nextTimer:number;
let financial:(url:string)=>Promise<Response>,statusCode:number,sharedCode:number,network:{url:string;subject:string;method:string}[],retainedEnabled:boolean;
let observed:ReturnType<typeof useOverviewSource<typeof fact>>,sharedObserved:ReturnType<typeof useSharedState<typeof seed>>;
let storage:Map<string,string>;
function FinancialProbe(){
 const {user,profile:grants,logout}=useAccessSession();
 observed=useOverviewSource<typeof fact>({key:'overview-finance',url:'/api/integrations/cloudbeds/finance',retainedUrl:retainedEnabled?'/api/integrations/cloudbeds/finance?view=retained':undefined,refreshMs:600000,enabled:overviewFinancialAccess(grants).finance,accessScope:clientSecurityIdentity(user,grants)});
 return <><pre>{JSON.stringify(observed)}</pre><button onClick={()=>void logout()}>Fixture logout</button></>;
}
function SharedProbe(){sharedObserved=useSharedState('house',seed,'fixture-house',{normalize:value=>value as typeof seed});return <pre>{JSON.stringify(sharedObserved.state)}</pre>}
const emit=async(name:string,event?:any)=>act(async()=>{for(const fn of [...(handlers.get(name)??[])])fn(event)});
const tick=async(ms:number)=>act(async()=>{for(const item of [...timers.values()])if(item.ms===ms)item.fn()});
const text=()=>JSON.stringify(view?.toJSON());
const mount=async(shared=false)=>act(async()=>{view=create(<AccessGate><FinancialProbe/>{shared&&<SharedProbe/>}</AccessGate>)});
beforeEach(()=>{
 clearClientSecurity();subject=owner;access=profile('Owner');statusCode=200;sharedCode=200;retainedEnabled=false;network=[];timers=new Map();handlers=new Map();nextTimer=0;storage=new Map();
 financial=async()=>Response.json(fact);vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const add=(name:string,fn:(event?:any)=>void)=>{const set=handlers.get(name)??new Set();set.add(fn);handlers.set(name,set)};
 const remove=(name:string,fn:(event?:any)=>void)=>handlers.get(name)?.delete(fn);
 vi.stubGlobal('window',{location:{origin:'http://house.test'},setInterval:(fn:()=>void,ms:number)=>{timers.set(++nextTimer,{fn,ms});return nextTimer},clearInterval:(id:number)=>timers.delete(id),addEventListener:add,removeEventListener:remove,localStorage:{get length(){return storage.size},key:(i:number)=>[...storage.keys()][i]??null,getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,value:string)=>storage.set(key,value),removeItem:(key:string)=>storage.delete(key)}});
 vi.stubGlobal('document',{visibilityState:'visible',addEventListener:add,removeEventListener:remove});
 vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
  const url=String(input),method=init?.method??'GET';network.push({url,subject:subject?.id??'signed-out',method});
  if(url==='/api/auth/status')return Response.json(subject?{authenticated:true,user:subject,profile:access,needsBootstrap:false}:{authenticated:false,user:null,profile:null,needsBootstrap:false},{status:statusCode});
  if(url==='/api/auth/logout'){subject=null;access=null;return Response.json({ok:true})}
  if(url==='/api/auth/login'){subject=owner;access=profile('Owner');return Response.json({ok:true})}
  if(url.includes('/api/shared/'))return sharedCode===200?Response.json({scope:'house',revision:1,state:{financial:[9876543]},updatedAt:null,updatedBy:'synthetic-owner'}):Response.json({error:'Synthetic shared failure'},{status:sharedCode});
  return financial(url);
 }));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;clearClientSecurity();vi.unstubAllGlobals()});

describe('financial isolation through the actual AccessGate and source hook',()=>{
 it('Owner to Reception cannot share or render an in-flight Owner response',async()=>{
  let finish!:(r:Response)=>void;financial=()=>new Promise(resolve=>finish=resolve);await mount();
  subject=reception;access=profile('Reception');await emit('focus');
  await act(async()=>finish(Response.json(fact)));
  expect(text()).not.toContain(fact.marker);expect(text()).not.toContain('9876543');expect(observed.value).toBeNull();
  expect(network.filter(x=>x.url.includes('cloudbeds/finance')&&x.subject===reception.id)).toEqual([]);
 });
 it('authorized Owner receives the unchanged canonical financial response',async()=>{await mount();expect(observed.value).toEqual(fact);expect(observed.state).toBe('CURRENT')});
 it.each([401,403])('HTTP %i clears authorized data and retained confirmation instead of LAST_CONFIRMED',async code=>{
  await mount(true);expect(text()).toContain('9876543');financial=async()=>Response.json({error:'Synthetic access denied'},{status:code});
  await tick(600000);expect(observed.value).toBeNull();expect(observed.lastConfirmedValue).toBeNull();expect(text()).not.toContain('9876543');
  expect(sharedObserved.state).toEqual(seed);expect(text()).toContain('PROTECTED DATA CLEARED');expect(getClientSecuritySnapshot().phase).toBe('PAUSED');
 });
 it('same-user financial permission revocation clears state and prevents another financial fetch',async()=>{
  await mount(true);access={...profile('Owner'),permissions:['HOUSE_OVERVIEW_VIEW']};await emit('focus');
  expect(observed.value).toBeNull();expect(text()).not.toContain(fact.marker);
  const count=network.filter(x=>x.url.includes('cloudbeds/finance')).length;await tick(600000);expect(network.filter(x=>x.url.includes('cloudbeds/finance'))).toHaveLength(count);
 });
 it('same-user property revocation removes financial access and old cached data',async()=>{
  await mount();access={...profile('Owner'),properties:['another-property']};await emit('focus');expect(observed.value).toBeNull();expect(text()).not.toContain(fact.marker);
 });
 it('cross-property account transition cannot accept the prior late response',async()=>{
  let finish!:(r:Response)=>void;financial=()=>new Promise(resolve=>finish=resolve);await mount();subject={...owner,id:'synthetic-other-property'};access={...profile('Owner'),properties:['other-property']};await emit('focus');
  await act(async()=>finish(Response.json(fact)));expect(observed.value).toBeNull();expect(text()).not.toContain(fact.marker);
 });
 it('a late denial from an old context cannot revoke the new authorized Owner context',async()=>{
  let finish!:(r:Response)=>void;financial=()=>new Promise(resolve=>finish=resolve);await mount();subject={...owner,id:'synthetic-second-owner'};financial=async()=>Response.json({...fact,marker:'SYNTHETIC_SECOND_OWNER'});await emit('focus');
  await act(async()=>finish(Response.json({error:'Old denial'},{status:403})));expect(observed.value?.marker).toBe('SYNTHETIC_SECOND_OWNER');expect(getClientSecuritySnapshot().phase).toBe('VERIFIED');
 });
 it('sign-out and same-account reauthentication cannot reuse the previous login request',async()=>{
  let finish!:(r:Response)=>void;financial=()=>new Promise(resolve=>finish=resolve);await mount();
  await act(async()=>view!.root.findAllByType('button').find(b=>b.children.includes('Fixture logout'))!.props.onClick());
  expect(text()).not.toContain(fact.marker);financial=async()=>Response.json({...fact,marker:'SYNTHETIC_NEW_LOGIN'});
  await act(async()=>view!.root.findByType('input').props.onChange({target:{value:'91'}}));
  for(const digit of ['1','2','3','4'])await act(async()=>view!.root.findAllByType('button').find(b=>b.children.some(c=>String(c)===digit))!.props.onClick());
  await act(async()=>view!.root.findAllByType('button').find(b=>b.children.includes('ENTER'))!.props.onClick());
  await act(async()=>finish(Response.json(fact)));expect(observed.value?.marker).toBe('SYNTHETIC_NEW_LOGIN');expect(text()).not.toContain(fact.marker);
 });
 it.each([502,503])('temporary provider HTTP %i retains data only within the still-authorized context',async code=>{
  await mount();financial=async()=>Response.json({error:'Synthetic provider outage'},{status:code});await tick(600000);
  expect(observed.state).toBe('LAST_CONFIRMED');expect(observed.value).toEqual(fact);expect(getClientSecuritySnapshot().phase).toBe('VERIFIED');
  access=profile('Reception');await emit('focus');expect(observed.value).toBeNull();
 });
 it('transient session verification failure pauses financial readers; verified recovery refetches',async()=>{
  await mount();statusCode=503;await emit('focus');expect(observed.value).toBeNull();expect(getClientSecuritySnapshot().phase).toBe('PAUSED');statusCode=200;await emit('focus');expect(observed.value).toEqual(fact);
 });
 it('confirmed session expiry removes financial data and protected browser caches',async()=>{
  await mount(true);subject=null;access=null;await emit('focus');expect(text()).not.toContain('9876543');expect([...storage.keys()].filter(k=>k.startsWith('houseos-security-cache:'))).toEqual([]);
 });
 it('cross-tab authentication change clears snapshots without altering game storage',async()=>{
  await mount();storage.set('world-at-the-bar-history','preserve-game');subject=reception;access=profile('Reception');await emit('storage',{key:'houseos-security-change'});
  expect(observed.value).toBeNull();expect(storage.get('world-at-the-bar-history')).toBe('preserve-game');
 });
 it('a new restricted account cannot hydrate an Owner cache when the shared provider is unavailable',async()=>{
  await mount(true);await act(async()=>sharedObserved.setState({financial:[9876543]}));
  subject=reception;access=profile('Reception');sharedCode=503;await emit('focus');expect(sharedObserved.state).toEqual(seed);expect(text()).not.toContain('9876543');
 });
 it('shared-read authorization failure clears retained state without writing the empty seed',async()=>{
  await mount(true);sharedCode=403;await tick(10000);expect(sharedObserved.state).toEqual(seed);expect(sharedObserved.sync.status).toBe('RESTRICTED');
  expect(network.filter(x=>x.method!=='GET')).toEqual([]);
 });
 it('a late retained response cannot refill financial state after a fresh denial',async()=>{
  retainedEnabled=true;let finish!:(r:Response)=>void;financial=url=>url.includes('retained')?new Promise(resolve=>finish=resolve):Promise.resolve(Response.json(fact));await mount();
  financial=async()=>Response.json({error:'Synthetic revoked access'},{status:403});await tick(600000);await act(async()=>finish(Response.json(fact)));
  expect(observed.value).toBeNull();expect(observed.lastConfirmedValue).toBeNull();expect(text()).not.toContain(fact.marker);
 });
 it('legacy unscoped shared snapshots cannot hydrate an authenticated restricted user',async()=>{
  storage.set('fixture-house',JSON.stringify({financial:[9876543]}));subject=reception;access=profile('Reception');sharedCode=503;await mount(true);
  expect(sharedObserved.state).toEqual(seed);expect(storage.has('fixture-house')).toBe(false);expect(text()).not.toContain('9876543');
 });
 it('same authorized identity may hydrate only its own scoped snapshot during an outage',async()=>{
  await mount(true);expect([...storage.values()].some(v=>v.includes('9876543'))).toBe(true);await act(async()=>view!.unmount());view=undefined;sharedCode=503;await mount(true);
  expect(sharedObserved.state).toEqual({financial:[9876543]});expect(sharedObserved.sync.status).toBe('OFFLINE');
 });
 it('a rejected save whose canonical recovery read is denied cannot restore private shared data',async()=>{
  await mount(true);sharedCode=403;await act(async()=>{await expect(sharedObserved.commit(()=>({financial:[123]}))).rejects.toThrow('Synthetic shared failure')});
  expect(sharedObserved.state).toEqual(seed);expect(sharedObserved.sync.status).toBe('RESTRICTED');
 });
 it('sign-out removes both legacy private runtime caches but preserves game history',async()=>{
  await mount();storage.set('houseos-v0.1-runtime','synthetic-private-runtime');storage.set('houseos-tools-v3','synthetic-private-tools');storage.set('world-at-the-bar-history','game');
  await act(async()=>view!.root.findAllByType('button').find(b=>b.children.includes('Fixture logout'))!.props.onClick());
  expect(storage.has('houseos-v0.1-runtime')).toBe(false);expect(storage.has('houseos-tools-v3')).toBe(false);expect(storage.get('world-at-the-bar-history')).toBe('game');
 });
});
