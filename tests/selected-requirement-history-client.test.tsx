import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
const ctx=vi.hoisted(()=>({user:{id:'11111111-1111-4111-8111-111111111111',role:'Owner',active:true},profile:{permissions:'ALL',properties:['8335835769864192']},verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>ctx}));
import {SelectedRequirementHistory} from '@/components/SelectedRequirementHistory';
import {ATTENTION_SELECTION_DIGEST} from '@/domain/requirement-attention-history';
let root:ReactTestRenderer,storage:Map<string,string>;
const version=(n:number)=>({id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),updatedAt:'2026-11-23T13:00:00.123456Z',rowHash:'b'.repeat(32)});
const selection={schemaVersion:1,propertyId:'8335835769864192',reviewedAt:'2026-11-23T14:04:38.283000Z',keepMaintenance:version(64),versions:Array.from({length:51},(_,i)=>version(i+1))};
const text=()=>JSON.stringify(root.toJSON());const button=(name:string)=>root.root.findAllByType('button').find(b=>b.children.join('').includes(name))!;
const preview=()=>({ok:true,actorId:ctx.user.id,available:true,complete:true,selected:51,maintenanceKept:1,token:'selected:'+'a'.repeat(32)});
const receipt=(c:any)=>({schemaVersion:1,operation:'SELECTED_ATTENTION_HISTORY',requestId:c.requestId,actorUserId:c.expectedActorId,propertyId:selection.propertyId,selectionDigest:ATTENTION_SELECTION_DIGEST,actor:'Synthetic Owner',recordedAt:'2026-11-23T15:00:00Z',recordedOperatingDate:'2026-11-23',retired:51,maintenanceKept:1,removed:0,reason:c.reason,previewToken:c.previewToken});
beforeEach(()=>{ctx.user={id:'11111111-1111-4111-8111-111111111111',role:'Owner',active:true};ctx.verification='AUTHENTICATED';storage=new Map();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('sessionStorage',{getItem:(k:string)=>storage.get(k)||null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)});vi.stubGlobal('fetch',vi.fn(async()=>Response.json(preview())));});
afterEach(async()=>{if(root)await act(async()=>root.unmount());vi.unstubAllGlobals();});
async function open(){await act(async()=>{root=create(<SelectedRequirementHistory/>);});}
async function load(){await act(async()=>root.root.findByType('input').props.onChange({target:{files:[{size:12000,text:async()=>JSON.stringify(selection)}]}}));}
async function prepare(){await open();await load();await act(async()=>button('Review selected').props.onClick());await act(async()=>root.root.findByType('textarea').props.onChange({target:{value:'Reviewed selected attention history'}}));}
it('loads no data on opening, shows the exact selection and keeps Maintenance/work qualifications visible',async()=>{await open();expect(fetch).not.toHaveBeenCalled();await load();await act(async()=>button('Review selected').props.onClick());expect(text()).toContain('Maintenance is excluded');expect(text()).toContain('no completion');expect(button('Retain 51').props.disabled).toBe(true);expect(root.root.findByType('textarea').props.id).toBe('selected-history-reason');});
it('synchronously blocks double clicks and confirms only after an independent matching receipt GET',async()=>{
 await prepare();let complete!:(r:Response)=>void;const fake=vi.fn((_u:any,_i:any)=>new Promise<Response>(r=>{complete=r}));vi.stubGlobal('fetch',fake);const action=button('Retain 51').props.onClick;await act(async()=>{action();action();});expect(fake).toHaveBeenCalledTimes(1);expect(text()).not.toContain('Administrative history confirmed');const c=JSON.parse(fake.mock.calls[0][1].body);
 await act(async()=>complete(Response.json({ok:true,actorId:ctx.user.id,receipt:receipt(c)})));expect(fake).toHaveBeenCalledTimes(2);expect(String(fake.mock.calls[1][0])).toContain('?requestId='+c.requestId);expect(text()).not.toContain('Administrative history confirmed');
 await act(async()=>complete(Response.json({ok:true,actorId:ctx.user.id,receipt:receipt(c)})));expect(text()).toContain('Administrative history confirmed');expect(storage.size).toBe(1);
});
it('finds the confirmed receipt after reopening using only the same original GET, with one total mutation',async()=>{
 await prepare();let saved:any;const calls=vi.fn(async(_url:unknown,init?:RequestInit)=>{if(init?.body)saved=JSON.parse(String(init.body));return Response.json({ok:true,actorId:ctx.user.id,receipt:receipt(saved)});});vi.stubGlobal('fetch',calls);
 await act(async()=>button('Retain 51').props.onClick());expect(text()).toContain('Administrative history confirmed');expect(storage.size).toBe(1);
 const original=JSON.parse([...storage.values()][0]);await act(async()=>root.unmount());await open();expect(text()).toContain('Saved request');expect(text()).toContain(original.requestId);expect(text()).not.toContain('Confirmation pending');
 await act(async()=>button('Check recorded receipt').props.onClick());expect(text()).toContain('Administrative history confirmed');expect(calls.mock.calls.filter(([_u,i])=>Boolean(i?.body))).toHaveLength(1);expect(String(calls.mock.calls.at(-1)![0])).toContain('?requestId='+original.requestId);expect(storage.size).toBe(1);
});
it('retains original retry identity through lost response and reopening, then recovers without another write',async()=>{
 await prepare();vi.stubGlobal('fetch',vi.fn(async()=>{throw Error('Lost response');}));await act(async()=>button('Retain 51').props.onClick());const c=JSON.parse([...storage.values()][0]);expect(text()).toContain('Saved request');await act(async()=>root.unmount());await open();expect(text()).toContain(c.requestId);
 const read=vi.fn(async()=>Response.json({ok:true,actorId:ctx.user.id,receipt:receipt(c)}));vi.stubGlobal('fetch',read);await act(async()=>button('Check recorded receipt').props.onClick());expect(read).toHaveBeenCalledTimes(1);expect(text()).toContain('Administrative history confirmed');
});
it('retries exactly the original command, rejects conflict and retains the reason',async()=>{
 await prepare();const fake=vi.fn(async(_input:unknown,_init?:RequestInit)=>{throw Error('Uncertain');});vi.stubGlobal('fetch',fake);await act(async()=>button('Retain 51').props.onClick());const c=JSON.parse(fake.mock.calls[0][1]!.body as string);await act(async()=>button('Retry same request').props.onClick());expect(JSON.parse(fake.mock.calls[1][1]!.body as string)).toEqual(c);
 vi.stubGlobal('fetch',async()=>Response.json({ok:false,conflict:true},{status:409}));await act(async()=>button('Retry same request').props.onClick());expect(text()).toContain('Nothing was retired');expect(storage.size).toBe(0);vi.stubGlobal('fetch',async()=>Response.json(preview()));await act(async()=>button('Review selected').props.onClick());expect(root.root.findByType('textarea').props.value).toBe(c.reason);
});
it('does not load for staff, accept another account response, or accept a late response after an auth pause/return',async()=>{
 await open();await load();let finish!:(v:Response)=>void;vi.stubGlobal('fetch',()=>new Promise<Response>(r=>{finish=r}));await act(async()=>button('Review selected').props.onClick());const old=preview();ctx.verification='VERIFICATION_UNAVAILABLE';await act(async()=>root.update(<SelectedRequirementHistory/>));ctx.verification='AUTHENTICATED';await act(async()=>root.update(<SelectedRequirementHistory/>));await act(async()=>finish(Response.json(old)));expect(root.root.findAllByType('textarea')).toHaveLength(0);
 ctx.user={id:'22222222-2222-4222-8222-222222222222',role:'Reception',active:true};await act(async()=>root.update(<SelectedRequirementHistory/>));expect(root.toJSON()).toBe(null);
});
it('does not send when pending identity cannot be retained, and does not accept a mismatched receipt',async()=>{
 await prepare();vi.stubGlobal('sessionStorage',{getItem:()=>null,setItem:()=>{throw Error('Storage denied');},removeItem:()=>{}});const fake=vi.fn();vi.stubGlobal('fetch',fake);await act(async()=>button('Retain 51').props.onClick());expect(fake).not.toHaveBeenCalled();expect(text()).toContain('Nothing was submitted');
});
it('keeps an uncertain save pending when independent readback belongs to another selection',async()=>{
 await prepare();const fake=vi.fn(async(_u:unknown,init?:RequestInit)=>{
  const c=init?.body?JSON.parse(String(init.body)):JSON.parse([...storage.values()][0]);
  return Response.json({ok:true,actorId:ctx.user.id,receipt:{...receipt(c),...(!init?.body?{selectionDigest:'0'.repeat(64)}:{})}});
 });vi.stubGlobal('fetch',fake);await act(async()=>button('Retain 51').props.onClick());expect(fake).toHaveBeenCalledTimes(2);expect(text()).not.toContain('Administrative history confirmed');expect(text()).toContain('Saved request');expect(storage.size).toBe(1);
 ctx.verification='VERIFICATION_UNAVAILABLE';await act(async()=>root.update(<SelectedRequirementHistory/>));expect(text()).toContain('Saved request');expect(button('Retry same request').props.disabled).toBe(true);
});
