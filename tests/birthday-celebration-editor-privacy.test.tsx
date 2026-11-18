import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {BirthdayCelebrationPlans} from '@/components/BirthdayCelebrationPlans';
import type {BirthdayCelebrationProjection} from '@/domain/birthday-celebration';
import type {GuestMomentState} from '@/domain/guest-moments';
const date='2026-11-16',at=date+'T18:00:00Z',parent='SYN-P',child=parent+':celebration';
const candidate={parentKey:parent,guestName:'Synthetic editor guest',guestID:'SYN-G',reservationID:'SYN-R',birthdayDate:'2026-11-15',checkIn:'2026-11-14',checkOut:'2026-11-20',confirmedAt:at};
const projection:BirthdayCelebrationProjection={date,phase:'CURRENT',confirmedAt:at,candidates:[candidate],detail:'Synthetic saved evidence'};
const initial=():GuestMomentState=>{const record={key:parent,kind:'BIRTHDAY' as const,reservationID:'SYN-R',guestID:'SYN-G',guestName:'Synthetic editor guest',birthdayDate:'2026-11-15',operatingDate:date,createdAt:at,status:'MISSED' as const,observations:[],personalizationRetention:'ALLOWED' as const};return{[parent]:record,[child]:{...record,key:child,celebrationForKey:parent,celebrationDate:date,status:'AUTHORIZED',decision:{fact:'Known preference',recommendation:'Quiet greeting',plan:'SYNTHETIC PRIVATE EDITOR PLAN',owner:'Front Desk',readyBy:'Today',estimatedSpendMxn:0,decidedAt:at,decidedBy:'Synthetic Reception',work:[],generatedTaskIds:[]}}};};
let tree:ReactTestRenderer|undefined;
const refresh=vi.fn(async()=>initial());
const view=(state:GuestMomentState,p=projection)=><BirthdayCelebrationPlans projection={p} state={state} refresh={refresh} enabled/>;
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(date+'T18:01:00Z');vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:false,error:'Synthetic save interruption'},{status:503})));refresh.mockReset().mockResolvedValue(initial());});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;vi.useRealTimers();vi.unstubAllGlobals();});
async function open(state=initial()){await act(async()=>{tree=create(view(state),{createNodeMock:element=>element.type==='dialog'?{showModal(){},close(){}}:null})});await act(async()=>tree!.root.findAllByType('button').find(b=>b.children.join('')==='Review linked plan')!.props.onClick());expect(tree!.root.findAllByType('dialog')).toHaveLength(1);return tree!.root.findAllByType('textarea').find(t=>t.props.name==='plan')!;}
it.each(['parent-privacy','child-privacy','parent-no-attention','child-no-attention'])('erases the already-open editor and its save path after %s',async boundary=>{
 await open();const next=initial(),target=boundary.startsWith('parent')?parent:child;
 if(boundary.endsWith('privacy'))next[target]={...next[target],personalizationRetention:'DO_NOT_RETAIN',decision:undefined};else next[target]={...next[target],status:'PREFERS_NO_ATTENTION'};
 await act(async()=>tree!.update(view(next,{...projection,candidates:[]})));
 expect(tree!.root.findAllByType('dialog')).toHaveLength(0);expect(tree!.root.findAllByType('textarea').filter(t=>t.props.name==='plan')).toHaveLength(0);expect(tree!.root.findAllByType('button').some(b=>b.children.join('')==='Save linked celebration')).toBe(false);expect(fetch).not.toHaveBeenCalled();
 // A later harmless rerender cannot resurrect the withdrawn uncontrolled form.
 await act(async()=>tree!.update(view(next,{...projection,candidates:[]})));expect(tree!.root.findAllByType('dialog')).toHaveLength(0);
});
it('retains an uncertain ordinary draft when source evidence becomes unavailable',async()=>{
 const field=await open();await act(async()=>tree!.update(view(initial(),{...projection,phase:'UNAVAILABLE',candidates:[]})));
 expect(tree!.root.findAllByType('dialog')).toHaveLength(1);expect(tree!.root.findAllByType('textarea').find(t=>t.props.name==='plan')).toBe(field);expect(field.props.defaultValue).toBe('SYNTHETIC PRIVATE EDITOR PLAN');expect(fetch).not.toHaveBeenCalled();
});
it('cannot resurrect an editor or announce its save when withdrawal occurs during an in-flight request',async()=>{
 await open();const values:Record<string,string>={celebrationDate:date,fact:'Known preference',recommendation:'Quiet greeting',plan:'SYNTHETIC UNSAVED PRIVATE DRAFT',owner:'Front Desk',readyBy:'Today',estimatedSpendMxn:'0'};vi.stubGlobal('FormData',class{get(k:string){return values[k]??null}});
 let resolve!:(value:Response)=>void;vi.stubGlobal('fetch',vi.fn(()=>new Promise<Response>(r=>{resolve=r})));let saving!:Promise<unknown>;await act(async()=>{saving=tree!.root.findByType('dialog').findByType('form').props.onSubmit({preventDefault(){},currentTarget:{}})});
 const withdrawn=initial();withdrawn[parent]={...withdrawn[parent],personalizationRetention:'DO_NOT_RETAIN'};withdrawn[child]={...withdrawn[child],personalizationRetention:'DO_NOT_RETAIN',decision:undefined};refresh.mockResolvedValue(withdrawn);
 await act(async()=>tree!.update(view(withdrawn,{...projection,candidates:[]})));expect(tree!.root.findAllByType('dialog')).toHaveLength(0);
 await act(async()=>{resolve(Response.json({ok:true}));await saving});expect(tree!.root.findAllByType('dialog')).toHaveLength(0);expect(JSON.stringify(tree!.toJSON())).not.toContain('Linked celebration plan saved and confirmed.');expect(JSON.stringify(tree!.toJSON())).not.toContain('Your entered plan is retained.');
});
