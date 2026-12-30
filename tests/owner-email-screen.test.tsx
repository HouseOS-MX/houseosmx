import {afterEach,beforeEach,it,expect,vi} from 'vitest';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {AccessGate} from '@/components/AccessGate';

let view:ReactTestRenderer|undefined;
let enabled:boolean,requests:Record<string,string>[];
const replace=vi.fn();
beforeEach(()=>{
 enabled=true;requests=[];
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{location:{origin:'https://fixture.invalid',pathname:'/app',hash:'',search:''},
  history:{replaceState:replace},setInterval:vi.fn(),clearInterval:vi.fn(),addEventListener:vi.fn(),removeEventListener:vi.fn()});
 vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit)=>{
  if(url==='/api/auth/status')return Response.json({authenticated:false,user:null,profile:null,needsBootstrap:false,emailLogin:enabled,emailRecovery:enabled});
  if(url!=='/api/auth/login')throw Error('Network disabled.');
  requests.push(JSON.parse(String(init.body)));return Response.json({saved:true});
 }));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals();});
async function render(){await act(async()=>{view=create(<AccessGate><div>Protected</div></AccessGate>);});}
const text=()=>JSON.stringify(view!.toJSON());
const click=async(label:string)=>act(async()=>view!.root.findAllByType('button').find(button=>button.props.children===label)!.props.onClick());
it('keeps the normal PIN screen unchanged until configured',async()=>{
 enabled=false;await render();expect(text()).toContain('User code');expect(text()).not.toContain('Sign in with email');
});
it('still defaults to code and allows returning from email sign-in',async()=>{
 await render();expect(text()).toContain('User code');
 await click('Sign in with email');expect(text()).toContain('Forgot password?');
 await click('Use code and PIN');expect(text()).toContain('User code');expect(requests).toHaveLength(0);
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
