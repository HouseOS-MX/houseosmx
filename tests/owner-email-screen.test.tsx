import {afterEach,beforeEach,it,expect,vi} from 'vitest';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {AccessGate} from '@/components/AccessGate';
import {IDLE_NOTICE,IDLE_HEADER,IDLE_LIMIT_MS} from '@/lib/session-idle';

let view:ReactTestRenderer|undefined;
let enabled:boolean,requests:Record<string,string>[];
const replace=vi.fn();
const memory=new Map<string,string>();
const reload=vi.fn();
beforeEach(()=>{
 enabled=true;requests=[];memory.clear();reload.mockClear();
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{location:{origin:'https://fixture.invalid',pathname:'/app',hash:'',search:'',reload},
  sessionStorage:{getItem:(key:string)=>memory.get(key),setItem:(key:string,value:string)=>memory.set(key,value),removeItem:(key:string)=>memory.delete(key)},
  history:{replaceState:replace},setInterval:vi.fn(),clearInterval:vi.fn(),addEventListener:vi.fn(),removeEventListener:vi.fn()});
 vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit)=>{
  if(url==='/api/auth/status')return Response.json({authenticated:false,user:null,profile:null,needsBootstrap:false,emailLogin:enabled,emailRecovery:enabled});
  if(url!=='/api/auth/login')throw Error('Network disabled.');
  requests.push(JSON.parse(String(init.body)));return Response.json({saved:true});
 }));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals();vi.useRealTimers();});
async function render(){await act(async()=>{view=create(<AccessGate><div>Protected</div></AccessGate>);});}
const text=()=>JSON.stringify(view!.toJSON());
const click=async(label:string)=>act(async()=>view!.root.findAllByType('button').find(button=>button.props.children===label)!.props.onClick());
it('keeps the normal PIN screen unchanged until configured',async()=>{
 enabled=false;await render();expect(text()).toContain('User code');expect(text()).not.toContain('Sign in with email');
});
it('opens Management by default and clears credentials when switching either way',async()=>{
 await render();expect(text()).not.toContain('User code');expect(text()).toContain('Forgot password?');
 const fill=(id:string,value:string)=>act(async()=>view!.root.findByProps({id}).props.onChange({target:{value}}));
 await fill('owner-email','a@example.invalid');await fill('owner-password','test-only');
 await click('Staff');expect(text()).toContain('User code');expect(text()).not.toContain('test-only');
 await fill('staff-code','71');await act(async()=>view!.root.findAllByType('button').find(b=>b.props.children===3)!.props.onClick());
 await click('Management');expect(text()).toContain('Forgot password?');
 expect(view!.root.findAllByType('input').map(i=>i.props.value)).toEqual(['','']);
 await click('Staff');expect(view!.root.findByProps({id:'staff-code'}).props.value).toBe('');
 expect(text()).toContain('0 of 4 PIN digits entered');expect(requests).toHaveLength(0);
});
it.each(['staff','email'])('restores the %s method only for the two-hour sign-out reload',async method=>{
 vi.useFakeTimers();
 vi.stubGlobal('document',new EventTarget());
 let signedIn=true;
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>{
  if(url==='/api/auth/logout'){signedIn=false;return Response.json({ok:true});}
  if(url!=='/api/auth/status')throw Error('Network disabled.');
  return Response.json({authenticated:signedIn,profile:null,needsBootstrap:false,emailLogin:true,
   ...(signedIn&&method==='email'?{loginMethod:'email'}:{}),
   user:signedIn?{id:'synthetic',userCode:'01',displayName:'Test',role:'Owner',active:true}:null
  },{headers:signedIn?{[IDLE_HEADER]:'mock-scope'}:{}});
 }));
 await render();expect(text()).toContain('Protected');
 await act(async()=>{await vi.advanceTimersByTimeAsync(IDLE_LIMIT_MS);});
 expect(reload).toHaveBeenCalledOnce();expect(memory.get(IDLE_NOTICE)).toBe(method);
 await act(async()=>view!.unmount());await render();
 expect(text().includes('User code')).toBe(method==='staff');
 expect(text()).toContain('Signed out after inactivity');expect(memory.size).toBe(0);
 await act(async()=>view!.unmount());await render();
 expect(text()).toContain('Sign in with email');expect(text()).not.toContain('User code');
});
it('keeps the existing PIN-only fallback and honors a setup link over a prior keypad timeout',async()=>{
 memory.set(IDLE_NOTICE,'staff');window.location.hash='#owner-setup=synthetic-link';await render();
 expect(text()).toContain('Choose your password');expect(text()).not.toContain('User code');
 await click('Staff');await click('Management');expect(text()).not.toContain('Choose your password');
 expect(requests).toHaveLength(0);
});
it('removes the link from the address bar and only consumes it on matching password submission',async()=>{
 window.location.hash='#owner-setup=synthetic-link';await render();
 expect(replace).toHaveBeenCalledWith(undefined,'','/app');
 expect(text()).toContain('Choose your password');expect(requests).toHaveLength(0);
 const submit=()=>act(async()=>view!.root.findByType('form').props.onSubmit({preventDefault:vi.fn()}));
 const fill=(index:number)=>act(async()=>view!.root.findAllByType('input')[index].props.onChange({target:{value:'Synthetic password phrase'}}));
 await fill(0);await submit();expect(requests).toHaveLength(0);
 await fill(1);await submit();
 expect(requests).toEqual([{method:'email',action:'set',password:'Synthetic password phrase',token:'synthetic-link'}]);
 expect(text()).toContain('Password saved');expect(text()).not.toContain('Protected');
});
