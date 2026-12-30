import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {useState} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {AccessGate,useAccessSession} from '@/components/AccessGate';

let view:ReactTestRenderer|undefined;
let listeners:Record<string,()=>void>,poll:()=>void;
const owner={id:'synthetic-owner',userCode:'01',displayName:'Synthetic Owner',role:'Owner',active:true};
let status:()=>Promise<Response>;
const authenticated=()=>Response.json({authenticated:true,user:owner,profile:null,needsBootstrap:false});
function Draft(){const [draft,setDraft]=useState('');const {user,logout}=useAccessSession();return <><input aria-label="Operational draft" value={draft} onChange={e=>setDraft(e.target.value)}/><p>{user.id}</p><button onClick={()=>void logout()}>Logout</button></>;}
beforeEach(()=>{
 listeners={};status=async()=>authenticated();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{location:{origin:'http://house.test'},setInterval:vi.fn((fn:()=>void)=>{poll=fn;return 1}),clearInterval:vi.fn(),addEventListener:vi.fn((name:string,fn:()=>void)=>listeners[name]=fn),removeEventListener:vi.fn()});
 vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL)=>String(input).includes('/api/auth/status')?status():Response.json({ok:true})));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.useRealTimers();vi.unstubAllGlobals();});
async function edit(){await act(async()=>{view=create(<AccessGate><Draft/></AccessGate>)});await act(async()=>view!.root.findByType('input').props.onChange({target:{value:'Unsaved operational work'}}));}
const text=()=>JSON.stringify(view!.toJSON());
describe('AccessGate verification reliability',()=>{
 it('shows branded initial feedback and never mounts protected children before the successful session verdict',async()=>{
  let resolve!:(response:Response)=>void;status=()=>new Promise(done=>resolve=done);
  await act(async()=>{view=create(<AccessGate><Draft/></AccessGate>)});
  expect(text()).toContain('Checking your session and access');expect(text()).toContain('HOUSE OS');expect(view!.root.findAllByType('input')).toHaveLength(0);
  await act(async()=>resolve(authenticated()));expect(view!.root.findAllByType('input')).toHaveLength(1);expect(text()).not.toContain('Opening the house.');
 });
 it('ends failed initial verification with an explicit retry, without granting protected access',async()=>{
  status=async()=>Response.json({error:'Synthetic unavailable'},{status:503});await act(async()=>{view=create(<AccessGate><Draft/></AccessGate>)});
  expect(text()).toContain('Access has not been granted');expect(text()).not.toContain('Opening the house.');expect(view!.root.findAllByType('input')).toHaveLength(0);
  status=async()=>authenticated();await act(async()=>view!.root.findAllByType('button').find(row=>row.children.includes('Retry verification'))!.props.onClick());expect(view!.root.findAllByType('input')).toHaveLength(1);
 });
 it.each([503,520,521])('preserves the mounted draft during HTTP %i and recovers the same user',async code=>{
  await edit();status=async()=>Response.json({code:'AUTH_PROVIDER_UNAVAILABLE'},{status:code});await act(async()=>listeners.focus());
  expect(text()).not.toContain('Enter the house.');expect(text()).toContain('verification temporarily unavailable');expect(view!.root.findByProps({'aria-label':'Operational draft'}).props.value).toBe('Unsaved operational work');
  status=async()=>authenticated();await act(async()=>poll());expect(view!.root.findByProps({'aria-label':'Operational draft'}).props.value).toBe('Unsaved operational work');expect(text()).not.toContain('verification temporarily unavailable');
 });
 it('preserves work on network failure and blocks background writes until verification recovers',async()=>{
  await edit();const transport=fetch;status=async()=>{throw new TypeError('Failed to fetch')};await act(async()=>listeners.pageshow());
  expect(view!.root.findByProps({className:'session-work-paused'}).props.inert).toBe(true);
  await expect(fetch('/api/shared/tools',{method:'PUT',body:'{}'})).rejects.toThrow('Session verification');
  status=async()=>authenticated();await act(async()=>poll());expect((await fetch('/api/shared/tools',{method:'PUT',body:'{}'})).ok).toBe(true);expect(fetch).toBe(transport);
 });
 it('times out a hanging check, keeps the draft and permits a subsequent check',async()=>{
  await edit();vi.useFakeTimers();
  // Model the browser honoring the actual AbortSignal passed by AccessGate.
  const original=fetch;
  vi.stubGlobal('fetch',vi.fn((input:RequestInfo|URL,init?:RequestInit)=>String(input).includes('/api/auth/status')?new Promise<Response>((_,reject)=>init?.signal?.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')))):original(input,init)));
  await act(async()=>{listeners.focus();await vi.advanceTimersByTimeAsync(10_000)});
  expect(text()).toContain('verification temporarily unavailable');expect(view!.root.findByProps({'aria-label':'Operational draft'}).props.value).toBe('Unsaved operational work');
  vi.stubGlobal('fetch',original);status=async()=>authenticated();await act(async()=>poll());expect(text()).not.toContain('verification temporarily unavailable');
 });
 it('coalesces polling, focus and pageshow checks while verification is pending',async()=>{
  await edit();let resolve!:(response:Response)=>void,calls=0;status=()=>{calls++;return new Promise(done=>resolve=done)};
  await act(async()=>{listeners.focus();listeners.pageshow();poll();});expect(calls).toBe(1);
  await act(async()=>resolve(authenticated()));expect(text()).toContain('synthetic-owner');
 });
 it.each([401,403])('preserves and pauses the editor for infrastructure HTTP %i, then recovers safely',async code=>{
  await edit();status=async()=>Response.json({error:'Infrastructure access check failed'},{status:code});await act(async()=>listeners.focus());
  expect(text()).not.toContain('Enter the house.');expect(text()).not.toContain('Your session has ended');expect(text()).toContain('verification temporarily unavailable');
  expect(view!.root.findByProps({className:'session-work-paused'}).props.inert).toBe(true);expect(view!.root.findByProps({'aria-label':'Operational draft'}).props.value).toBe('Unsaved operational work');
  await expect(fetch('/api/shared/tools',{method:'PUT',body:'{}'})).rejects.toThrow('not saved');
  status=async()=>authenticated();await act(async()=>poll());expect(text()).not.toContain('verification temporarily unavailable');expect(view!.root.findByProps({'aria-label':'Operational draft'}).props.value).toBe('Unsaved operational work');
 });
 it.each([401,403])('does not trust an HTML proxy HTTP %i response as a session verdict',async code=>{
  await edit();status=async()=>new Response('<h1>Proxy access denied</h1>',{status:code,headers:{'content-type':'text/html'}});await act(async()=>listeners.pageshow());
  expect(text()).toContain('verification temporarily unavailable');expect(text()).not.toContain('Your session has ended');expect(view!.root.findByProps({'aria-label':'Operational draft'}).props.value).toBe('Unsaved operational work');
 });
 it.each([401,403,503])('does not trust an unauthenticated-shaped payload on non-canonical HTTP %i',async code=>{
  await edit();status=async()=>Response.json({authenticated:false,user:null,profile:null,needsBootstrap:false},{status:code});await act(async()=>poll());
  expect(text()).toContain('verification temporarily unavailable');expect(text()).not.toContain('Your session has ended');expect(view!.root.findByProps({'aria-label':'Operational draft'}).props.value).toBe('Unsaved operational work');
 });
 it('requires sign-in when the server confirms expiry/revocation and never restores an earlier user draft',async()=>{
  await edit();status=async()=>Response.json({error:'Proxy access denied'},{status:401});await act(async()=>poll());expect(text()).toContain('verification temporarily unavailable');
  status=async()=>Response.json({authenticated:false,user:null,profile:null,needsBootstrap:false});await act(async()=>poll());expect(text()).toContain('Your session has ended');
  status=async()=>Response.json({authenticated:true,user:{...owner,id:'another-immutable-auth-id'},profile:null,needsBootstrap:false});await act(async()=>poll());expect(view!.root.findByProps({'aria-label':'Operational draft'}).props.value).toBe('');
 });
 it('remounts account-owned state when another valid user appears without an intervening null response',async()=>{
  await edit();status=async()=>Response.json({authenticated:true,user:{...owner,id:'other-user'},profile:null,needsBootstrap:false});await act(async()=>listeners.focus());expect(view!.root.findByProps({'aria-label':'Operational draft'}).props.value).toBe('');
 });
 it('treats malformed success as unavailable, never as logout or authentication',async()=>{
  await edit();status=async()=>Response.json({});await act(async()=>poll());expect(text()).toContain('verification temporarily unavailable');expect(text()).not.toContain('Enter the house.');
 });
 it.each([
  {authenticated:false},
  {authenticated:false,user:owner,profile:null,needsBootstrap:false},
  {authenticated:false,user:null,profile:{id:'stale-profile'},needsBootstrap:false},
  {authenticated:false,user:null,profile:null},
  {authenticated:true,user:owner,profile:null},
 ])('retains paused work for contradictory or incomplete HTTP 200 status: %j',async payload=>{
  await edit();status=async()=>Response.json(payload);await act(async()=>poll());expect(text()).toContain('verification temporarily unavailable');expect(text()).not.toContain('Your session has ended');expect(view!.root.findByProps({'aria-label':'Operational draft'}).props.value).toBe('Unsaved operational work');
 });
 it('rejects a complete JSON-looking verdict served as a non-JSON response',async()=>{
  await edit();status=async()=>new Response(JSON.stringify({authenticated:false,user:null,profile:null,needsBootstrap:false}),{headers:{'content-type':'text/html'}});await act(async()=>poll());expect(text()).toContain('verification temporarily unavailable');expect(text()).not.toContain('Your session has ended');
 });
 it('does not grant initial access or claim logout when initial verification fails',async()=>{
  status=async()=>Response.json({code:'AUTH_PROVIDER_UNAVAILABLE'},{status:503});await act(async()=>{view=create(<AccessGate><Draft/></AccessGate>)});expect(text()).not.toContain('Operational draft');expect(text()).not.toContain('Enter the house.');expect(text()).toContain('Access has not been granted');
 });
 it('explicit logout discards work and ignores a concurrent older authenticated response',async()=>{
  await edit();let resolve!:(response:Response)=>void;status=()=>new Promise(done=>resolve=done);await act(async()=>listeners.focus());
  const button=view!.root.findAllByType('button').find(row=>row.children.includes('Logout'))!;await act(async()=>button.props.onClick());await act(async()=>resolve(authenticated()));
  expect(text()).toContain('Enter the house.');expect(text()).not.toContain('Operational draft');await act(async()=>poll());expect(text()).not.toContain('Operational draft');
 });
 it('failed logout locks access, reports failure and never silently restores the session',async()=>{
  await edit();const original=fetch;let failLogout=true;vi.stubGlobal('fetch',vi.fn((input:RequestInfo|URL,init?:RequestInit)=>failLogout&&String(input).includes('/api/auth/logout')?Promise.resolve(new Response(null,{status:503})):original(input,init)));
  await act(async()=>view!.root.findAllByType('button').find(row=>row.children.includes('Logout'))!.props.onClick());expect(text()).toContain('Sign-out could not be confirmed');expect(text()).not.toContain('Operational draft');await act(async()=>poll());expect(text()).not.toContain('Operational draft');
  failLogout=false;await act(async()=>view!.root.findAllByType('button').find(row=>row.children.includes('Retry sign out'))!.props.onClick());expect(text()).not.toContain('Sign-out could not be confirmed');expect(text()).toContain('Enter the house.');expect(text()).not.toContain('Operational draft');
 });
});

it('can sign out on a device without AbortSignal.timeout',async()=>{
 await edit();
 vi.stubGlobal('AbortSignal',class extends AbortSignal{static timeout=undefined as never});
 const logout=view!.root.findAllByType('button').find(row=>row.children.includes('Logout'))!;
 await act(async()=>logout.props.onClick());
 expect(text()).toContain('Enter the house.');
 expect(text()).not.toContain('Sign-out could not be confirmed');
});
