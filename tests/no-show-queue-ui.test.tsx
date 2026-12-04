import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({state:{operatingDate:'2026-11-25',guestCases:[]} as any,body:{} as any,failed:false,edit:true}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:m.state})}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'front-desk',role:'Reception'},profile:{properties:'ALL',permissions:m.edit?'ALL':['GUEST_CASE_VIEW']},verification:'AUTHENTICATED'})}));
vi.mock('@/components/GuestIssueCapture311',()=>({default:()=>null}));
vi.mock('@/components/FrontDeskReturningGuests',()=>({default:()=>null}));
vi.mock('@/lib/use-cloudbeds-work-state',()=>({useCloudbedsWorkState:()=>({work:{},sync:{status:'SYNCED'}})}));
vi.mock('@/lib/use-late-checkout-state',()=>({useLateCheckoutState:()=>({state:{},sync:{status:'SYNCED'}})}));
import Actions from '@/components/FrontDeskExceptionControls311';
import Page from '@/app/operations/guest-care/page';
import {guestCareQueueTreatment} from '@/domain/guest-care-queue';
import {noShowCurrentAssessment} from '@/domain/no-show-current';
const at='2026-11-25T13:25:38Z';
const retained={id:'SYN-RETAINED',guest:'Synthetic retained',category:'No-show',status:'OPEN',severity:'medium',detail:'Original evidence',noShow:{reservationID:'R',detectionKind:'OVERDUE_NON_ARRIVAL',checkIn:'2026-09-05',checkOut:'2026-09-06',sourceStatus:'checked_out',path:'ONE_NIGHT',nights:1,lastObservedAt:'2026-09-06T15:00:00Z'}} as any;
const current={...retained,id:'SYN-CURRENT',guest:'Synthetic current',noShow:{...retained.noShow,reservationID:'C',checkIn:'2026-11-24',checkOut:'2026-11-26',sourceStatus:'confirmed',lastObservedAt:at}};
let view:ReactTestRenderer|undefined;
const text=(n:any):string=>typeof n==='string'?n:(Array.isArray(n)?n:n?.children||[]).map(text).join('');
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(at);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval:()=>1,clearInterval:()=>{}});m.state={operatingDate:'2026-11-25',guestCases:[retained,current]};m.failed=false;m.edit=true;m.body={ok:true,cases:m.state.guestCases,queue:m.state.guestCases.map((g:any)=>({sourceRef:g.id,...guestCareQueueTreatment(g,[],{operatingDate:'2026-11-25',at}),arrivalAssessment:noShowCurrentAssessment(g,{operatingDate:'2026-11-25',at})}))};vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>{if(init?.method&&init.method!=='GET')throw Error('No synthetic action writes');return url==='/api/guest-care'?Response.json(m.body):Response.json({ok:false},{status:503})}));});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.useRealTimers();vi.unstubAllGlobals();});
it('keeps each action and follow-up outside the description in the unified Guest Care card',async()=>{
 const row={...current,id:'SYN-COMPLAINT',category:'Complaint',noShow:undefined,detail:'Original unresolved quiet-room request. '.repeat(12),immediateAction:'Offer a quieter available room',followUpNote:'Ask the guest whether rest was possible'};
 m.state.guestCases=[row];m.body={ok:true,cases:[row],queue:[{sourceRef:row.id,...guestCareQueueTreatment(row,[],{operatingDate:'2026-11-25',at})}]};
 const before=JSON.stringify(m.state);
 await act(async()=>{view=create(<Actions mode="actions"/>)});
 const actionRow=view!.root.findByProps({'data-guest-action-id':row.id});
 expect(actionRow.findAllByType('summary')).toHaveLength(0);expect(text(actionRow)).toContain(row.detail);
 expect(text(actionRow)).toContain(row.immediateAction);expect(text(actionRow)).toContain(row.followUpNote);
 const controls=actionRow.findAllByType('button');expect(controls.length).toBeGreaterThan(0);
 for(const control of controls){let parent=control.parent;while(parent&&parent!==actionRow){expect(parent.type).not.toBe('details');parent=parent.parent;}}
 await act(async()=>view!.update(<Actions mode="actions"/>));expect(view!.root.findAllByType('details')).toHaveLength(0);
 expect(text(view!.toJSON())).toContain(row.detail);expect(JSON.stringify(m.state)).toBe(before);expect((fetch as any).mock.calls.every((call:any[])=>!call[1]?.method||call[1].method==='GET')).toBe(true);
});
it('Front Desk opens only current or uncertain arrival work and independent guest promises after reopen',async()=>{
 const archived=Array.from({length:314},(_,i)=>({...retained,id:'retained-'+i,guest:'Archived visitor '+i}));
 const promised={...retained,id:'promise',guest:'Guest with outstanding promise',followUpStatus:'DUE'};
 m.state.guestCases=[...archived,current,promised];
 const before=JSON.stringify(m.state);
 for(const pass of [0,1]){
  await act(async()=>{if(pass)view!.unmount();view=create(<Actions mode="actions"/>);});
  const content=text(view!.toJSON());
  expect(content).toContain('2 OPEN');
  expect(content).toContain('Synthetic current');
  expect(content).toContain('Guest with outstanding promise');
  expect(content).not.toMatch(/retained arrival outcome follow-up|Archived visitor|Review retained outcomes/i);
  expect(view!.root.findAllByType('details')).toHaveLength(0);
 }
 expect(JSON.stringify(m.state)).toBe(before);
 expect((fetch as any).mock.calls.every((call:any[])=>!call[1]?.method||call[1].method==='GET')).toBe(true);
});
it('actual Guest Care retains actions and original source clock in a separate tab after refresh/reopening',async()=>{
 await act(async()=>{view=create(<Page/>)});expect(text(view!.toJSON())).toContain('current guest-care concerns');expect(text(view!.toJSON())).not.toContain('open guest outcomes');expect(text(view!.toJSON())).toContain('Active (1)');expect(text(view!.toJSON())).not.toContain('Synthetic retained');
 const select=async()=>act(async()=>view!.root.findAllByType('button').find(b=>text(b)==='Retained arrival follow-up (1)')!.props.onClick());await select();expect(text(view!.toJSON())).toContain('Synthetic retained');expect(view!.root.findAllByType('button').some(b=>text(b)==='Start care')).toBe(true);expect(view!.root.findAllByType('time')[0].props.dateTime).toBe('2026-09-06T15:00:00Z');
 const review=()=>view!.root.findAllByType('button').find(b=>text(b)==='Review arrival outcomes');
 await act(async()=>{review()!.props.onClick();});
 const dialog=view!.root.findByProps({role:'dialog'});
 expect(text(dialog)).toContain('Synthetic retained');
 expect(dialog.findAllByType('select').map(s=>s.props.value)).toContain('NOT_RECORDED');
 await act(async()=>{dialog.findAllByType('button').find(b=>text(b)==='Cancel')!.props.onClick()});
 await act(async()=>{view!.unmount();view=create(<Page/>)});await select();expect(review()).toBeTruthy();
 m.edit=false;
 await act(async()=>{view!.unmount();view=create(<Page/>)});await select();await act(async()=>{review()!.props.onClick()});
 const readOnly=view!.root.findByProps({role:'dialog'});
 expect(readOnly.findAllByType('select').every(s=>s.props.disabled)).toBe(true);
 expect(readOnly.findAllByType('button').some(b=>text(b)==='Submit arrival review')).toBe(false);
 expect(text(view!.toJSON())).toContain('Synthetic retained');
 expect((fetch as any).mock.calls.every((call:any[])=>!call[1]?.method||call[1].method==='GET')).toBe(true);
});
