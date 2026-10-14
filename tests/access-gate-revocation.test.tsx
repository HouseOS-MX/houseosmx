import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {AccessGate} from '@/components/AccessGate';
let view:ReactTestRenderer,refresh:()=>void,listeners:Record<string,()=>void>,authenticated:boolean;
beforeEach(()=>{
 authenticated=true;listeners={};vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{location:{origin:'http://house.test'},setInterval:vi.fn((callback:()=>void)=>{refresh=callback;return 1}),clearInterval:vi.fn(),addEventListener:vi.fn((name:string,callback:()=>void)=>listeners[name]=callback),removeEventListener:vi.fn()});
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({authenticated,user:authenticated?{id:'synthetic-owner',userCode:'01',displayName:'Synthetic Owner',role:'Owner',active:true}:null,profile:null,needsBootstrap:false})));
});
afterEach(async()=>{if(view)await act(async()=>view.unmount());vi.unstubAllGlobals();});
const text=()=>JSON.stringify(view.toJSON());
describe('authenticated browser revocation feedback',()=>{
 it('removes the authenticated application and retains re-login feedback across background refreshes',async()=>{
  await act(async()=>{view=create(<AccessGate><p>Synthetic private house</p></AccessGate>)});expect(text()).toContain('Synthetic private house');authenticated=false;
  await act(async()=>refresh());expect(text()).not.toContain('Synthetic private house');expect(text()).toContain('Your session has ended');
  await act(async()=>refresh());expect(text()).toContain('Your session has ended');expect(text()).toContain('Enter the house.');
 });
 it('checks revocation on focus and clears the message only after fresh authentication',async()=>{
  await act(async()=>{view=create(<AccessGate><p>Synthetic private house</p></AccessGate>)});authenticated=false;await act(async()=>listeners.focus());expect(text()).toContain('Your session has ended');
  authenticated=true;await act(async()=>refresh());expect(text()).toContain('Synthetic private house');expect(text()).not.toContain('Your session has ended');
 });
 it('reports provider unavailability and grants no access when session truth cannot be checked',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({code:'AUTH_PROVIDER_UNAVAILABLE'},{status:503})));await act(async()=>{view=create(<AccessGate><p>Synthetic private house</p></AccessGate>)});
  expect(text()).not.toContain('Synthetic private house');expect(text()).toContain('CONNECTIVITY DEGRADED');
 });
});
