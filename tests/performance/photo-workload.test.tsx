import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {WorkloadConnection,constrainedConnections,enforceBudget,summarizeWorkload,type Measurement} from '../helpers/performance-workload';
const access=vi.hoisted(()=>({user:{id:'synthetic-operator',role:'Reception'},profile:{id:'synthetic',label:'Synthetic',mode:'USER',properties:['8335835769864192'],permissions:['USER_VIEW']},verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>access}));
import {StaffPhotoEditor} from '@/components/StaffPhotoEditor';
const oldVersion='11111111-1111-4111-8111-111111111111',newVersion='22222222-2222-4222-8222-222222222222';
const file=new File([new Uint8Array(128*1024)],'synthetic.png',{type:'image/png'});
let view:ReactTestRenderer|undefined;
const text=()=>JSON.stringify(view!.toJSON());
const button=(label:string)=>view!.root.findAllByType('button').find(row=>row.children.join('')===label)!;
const flush=()=>act(async()=>{});
const mount=()=>act(async()=>{view=create(<StaffPhotoEditor personId="synthetic-person" name="Synthetic Person"/>)});
const unmount=async()=>{if(view)await act(async()=>view!.unmount());view=undefined};
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',Object.assign(new EventTarget(),{localStorage:{getItem:vi.fn(),setItem:vi.fn(),removeItem:vi.fn()}}))});
afterEach(async()=>{await unmount();vi.unstubAllGlobals()});

it.each(constrainedConnections)('gates real Photo editor open/save/reopen under $name connection',async connection=>{
 const samples:Measurement[][]=[];
 for(let repeat=0;repeat<3;repeat++){
  let revision=8,version=oldVersion;
  const network=new WorkloadConnection(connection,(path,init)=>{
   expect(path.split('?')[0]).toBe('/api/staff-photos/synthetic-person');
   if(init?.method==='POST'){
    const form=init.body as FormData;expect(form.get('expectedRevision')).toBe('8');expect(form.get('photo')).toBe(file);expect(form.get('surface')).toBe('PEOPLE');
    revision=9;version=newVersion;return{response:Response.json({ok:true,revision,version})};
   }
   expect(path).toContain('surface=PEOPLE&metadata=1');
   return{response:Response.json({revision,version,hasPhoto:true,cleanupPending:false,uploadPending:false})};
  });vi.stubGlobal('fetch',vi.fn(network.fetch));
  const phases:Measurement[]=[],open=network.mark();await mount();
  await network.drive(()=>expect(button('Change photo')).toBeDefined(),flush);
  phases.push(network.measure('OPEN',open));enforceBudget(phases.at(-1)!,{requests:1,reads:1,writes:0,responseBytes:256,pending:0});
  const original=view!.root.findByType('img').props.src;
  await act(async()=>view!.root.findByProps({type:'file'}).props.onChange({target:{files:[file]}}));
  const save=network.mark(),stale=button('Change photo').props.onClick;
  await act(async()=>{stale();stale()});expect(text()).toContain('Saving photo');expect(text()).not.toContain('Photo saved.');expect(view!.root.findByType('img').props.src).toBe(original);
  await network.drive(()=>expect(text()).toContain('Photo saved. Confirmed'),flush);
  phases.push(network.measure('SAVE',save));enforceBudget(phases.at(-1)!,{requests:2,reads:1,writes:1,requestBytes:file.size+2048,responseBytes:1024,pending:0});
  expect(text()).not.toContain('Selected image');expect(view!.root.findByType('img').props.src).toContain('v=9');
  await unmount();const reopen=network.mark();await mount();
  await network.drive(()=>expect(button('Change photo')).toBeDefined(),flush);
  phases.push(network.measure('REOPEN',reopen));enforceBudget(phases.at(-1)!,{requests:1,reads:1,writes:0,responseBytes:256,pending:0});
  expect(view!.root.findByType('img').props.src).toContain('v=9');expect(text()).not.toContain('Photo saved.');expect(text()).not.toContain('Selected image');
  expect(network.rows.filter(row=>row.method==='POST')).toHaveLength(1);await unmount();samples.push(phases);
 }
 summarizeWorkload('PHOTO',connection,samples);
});

it('bounds Photo uncertainty recovery to one exact-version read without another upload',async()=>{
 let saved=false,failed=false;
 const network=new WorkloadConnection(constrainedConnections[1],(_path,init)=>{
  if(init?.method==='POST'){saved=true;return{response:Response.json({ok:true,revision:9,version:newVersion})}}
  if(saved&&!failed){failed=true;return{response:Response.json({error:'Synthetic unavailable'},{status:503})}}
  return{response:Response.json({revision:saved?9:8,version:saved?newVersion:oldVersion,hasPhoto:true,cleanupPending:false,uploadPending:false})};
 });vi.stubGlobal('fetch',vi.fn(network.fetch));await mount();await network.drive(()=>expect(button('Change photo')).toBeDefined(),flush);
 await act(async()=>view!.root.findByProps({type:'file'}).props.onChange({target:{files:[file]}}));await act(async()=>button('Change photo').props.onClick());
 await network.drive(()=>{expect(text()).toContain('Save outcome unconfirmed');expect(button('Check whether it saved').props.disabled).toBe(false)},flush);
 expect(text()).toContain('synthetic.png');expect(text()).not.toContain('Photo saved.');
 const check=network.mark();await act(async()=>button('Check whether it saved').props.onClick());await network.drive(()=>expect(text()).toContain('Photo saved. Confirmed'),flush);
 enforceBudget(network.measure('CHECK',check),{requests:1,reads:1,writes:0,responseBytes:256,pending:0});expect(network.rows.filter(row=>row.method==='POST')).toHaveLength(1);
});
