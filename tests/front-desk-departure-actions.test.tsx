import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {GuestCase} from '@/domain/types';
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
const m=vi.hoisted(()=>({state:{operatingDate:'2026-12-03',guestCases:[]} as any,pms:{} as any,controls:{} as any,poll:undefined as undefined|(()=>Promise<unknown>)}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:m.state,addGuestCase:vi.fn(),addAudit:vi.fn()})}));
vi.mock('@/lib/use-cloudbeds-work-state',()=>({useCloudbedsWorkState:()=>({work:{},sync:{status:'SYNCED'}})}));
vi.mock('@/lib/use-late-checkout-state',()=>({useLateCheckoutState:()=>({state:m.controls,sync:{status:'SYNCED'}})}));
vi.mock('@/lib/front-desk-source-read',async original=>({...await original<typeof import('@/lib/front-desk-source-read')>(),readFrontDeskSource:async(url:string)=>({ok:true,status:200,body:url.endsWith('/today')?structuredClone(m.pms):{ok:true,date:m.state.operatingDate,turnover:[]}})}));
import {FrontDeskExceptionControls} from '@/components/FrontDeskExceptionControls311';
const resolution={savedCases:{},feedback:[],profile:{permissions:'ALL',properties:'ALL'},paused:false,locked:()=>false,scope:'synthetic'} as any;
const stay=(id:string)=>({reservationID:id,guestName:'Synthetic '+id,status:'checked_in',checkIn:'2026-12-01',checkOut:'2026-12-03',assignedRooms:[]});
const guestCase=(id:string,patch:Partial<GuestCase>={}):GuestCase=>({id,guest:'Synthetic '+id,time:'2026-12-03T16:00:00Z',category:'Complaint',detail:'Guest requested assistance.',status:'OPEN',severity:'medium',guestOwner:'Reception',opsOwner:'Reception',followUpStatus:'DUE',guestOutcome:'UNKNOWN',...patch});
const automatic=()=>guestCase('FD-AUTO-LATE-2026-12-03-R:unit',{category:'Late checkout',reservationID:'R',followUpStatus:'NOT_REQUIRED',immediateAction:'AUTO_DETECTED · Late checkout',detail:'Cloudbeds shows the scheduled departure still checked in after the effective checkout time. Confirm extension/override truth, contact the guest, and protect physical turnover before release.'});
let view:ReactTestRenderer|undefined;
const text=(n:any):string=>typeof n==='string'?n:(Array.isArray(n)?n:n?.children||[]).map(text).join('');
const output=()=>text(view!.toJSON());
const render=async()=>act(async()=>{view=create(<FrontDeskExceptionControls mode="actions" resolution={resolution}/>)});
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime('2026-12-03T19:00:00Z');vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 m.state={operatingDate:'2026-12-03',guestCases:[]};m.controls={};m.poll=undefined;
 m.pms={ok:true,date:'2026-12-03',departures:[stay('R'),stay('OTHER')],inHouse:[],housekeeping:[],rooms:[]};
 vi.stubGlobal('window',{setInterval:(fn:()=>Promise<unknown>)=>{m.poll=fn;return 1},clearInterval:()=>{}});
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:true,profile:{label:'Synthetic Reception'}})));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.useRealTimers();vi.unstubAllGlobals()});
it('omits routine PMS departures and untouched automatic reminders from both list and count, also after reopening',async()=>{
 m.state.guestCases=[automatic()];const before=JSON.stringify(m);
 for(const pass of [0,1]){
  if(pass)await act(async()=>view!.unmount());await render();
  expect(output()).toContain('0 OPEN');expect(output()).toContain('No open guest action currently requires Front Desk attention.');
  expect(output()).not.toContain('Departure exception');expect(output()).not.toContain('Synthetic R');
 }
 expect(JSON.stringify(m)).toBe(before);expect(vi.mocked(fetch).mock.calls.every(([,init])=>!init?.method||init.method==='GET')).toBe(true);
});
it('retains a mixed list of real complaints, requests and due late-checkout work for the same routine reservation',async()=>{
 m.state.guestCases=[automatic(),guestCase('complaint'),guestCase('request',{category:'Guest request'}),guestCase('late-request',{category:'Late checkout',reservationID:'R'})];
 const before=JSON.stringify(m.state);await render();
 expect(output()).toContain('3 OPEN');for(const id of ['complaint','request','late-request'])expect(view!.root.findByProps({'data-guest-action-id':id})).toBeTruthy();
 expect(output()).not.toContain('Departure exception');expect(JSON.stringify(m.state)).toBe(before);
 expect(view!.root.findAllByType('button').length).toBeGreaterThan(0);
});
it('keeps explicitly approved overdue checkout and recorded departure contact, without adding routine departures',async()=>{
 m.controls={R:{reservationID:'R',guestName:'Synthetic R',checkoutMinute:750,checkoutTime:'12:30',approvedAt:'2026-12-03T17:00:00Z',approvedBy:'Synthetic Reception'},CONTACT:{reservationID:'CONTACT',guestName:'Synthetic CONTACT',contactAt:'2026-12-03T18:00:00Z',contactBy:'Synthetic Reception'}};
 m.state.guestCases=[automatic(),guestCase('real-late',{category:'Late checkout',reservationID:'R'})];
 m.pms.departures.push(stay('CONTACT'));await render();
 expect(output()).toContain('2 OPEN');expect(output()).toContain('OVERDUE');expect(output()).toContain('LATE CHECKOUT 12:30');expect(output()).toContain('CONTACT RECORDED BY Synthetic Reception');expect(output()).not.toContain('Synthetic OTHER');
 expect(view!.root.findAllByProps({'data-guest-action-id':automatic().id})).toHaveLength(0);
 expect(view!.root.findByProps({'data-guest-action-id':'real-late'})).toBeTruthy();
});
it('refresh removes a departed controlled row, preserves a real case and never regenerates routine work',async()=>{
 m.controls={R:{reservationID:'R',guestName:'Synthetic R',checkoutMinute:750,checkoutTime:'12:30'}};
 m.state.guestCases=[guestCase('request')];await render();expect(output()).toContain('2 OPEN');
 m.pms.departures=[{...stay('R'),status:'checked_out'},stay('OTHER')];await act(async()=>{await m.poll!()});
 expect(output()).toContain('1 OPEN');expect(output()).not.toContain('LATE CHECKOUT');expect(output()).toContain('Synthetic request');
 m.state={...m.state,guestCases:[guestCase('request',{status:'RESOLVED'})]};await act(async()=>view!.update(<FrontDeskExceptionControls mode="actions" resolution={resolution}/>));expect(output()).toContain('0 OPEN');
});
it('does not present a previous operating date departure as current while the dated source reloads',async()=>{
 m.controls={R:{reservationID:'R',guestName:'Synthetic R',checkoutMinute:750,checkoutTime:'12:30'}};await render();expect(output()).toContain('1 OPEN');
 m.state={...m.state,operatingDate:'2026-12-04'};await act(async()=>view!.update(<FrontDeskExceptionControls mode="actions" resolution={resolution}/>));
 expect(output()).toContain('0 OPEN');expect(output()).not.toContain('LATE CHECKOUT');
});
it.each([{followUpNote:'Guest asked for a callback'},{followUpStatus:'DUE'},{lifecycleHistory:[{action:'START_CARE'}]},{detail:'Guest explicitly requested late checkout.'},{operationalHandoff:{requirementId:'REQ'}},{blockedUnitIds:['unit']}])('preserves actual recorded work on an automatic-origin row: %j',patch=>{
 m.state.guestCases=[{...automatic(),...patch}];return render().then(()=>{expect(output()).toContain('1 OPEN');expect(view!.root.findByProps({'data-guest-action-id':automatic().id})).toBeTruthy()});
});
