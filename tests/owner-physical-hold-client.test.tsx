import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {masterAccessProfile} from '@/config/access/permissions';
import GuestCarePage from '@/app/operations/guest-care/page';
const auth=vi.hoisted(()=>({user:{id:'synthetic-owner',role:'Owner'},profile:null as any}));
const house=vi.hoisted(()=>({state:{operatingDate:'2026-11-18',guestCases:[] as any[]},sync:{status:'SYNCED',revision:10}}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>auth}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>house}));
vi.mock('@/components/GuestIssueCapture311',()=>({default:()=>null}));
import {OwnerPhysicalHoldClearance} from '@/components/OwnerPhysicalHoldClearance';
import {FrontDeskRoomMoveReconciliation} from '@/components/FrontDeskRoomMoveReconciliation';
let view:ReactTestRenderer,cache:Map<string,string>,fetcher:ReturnType<typeof vi.fn>,saved:any,mode:string;
const preview={ok:true,preparedAt:'2026-11-18T16:00:00Z',expectedHouseRevision:10,expectedSourceRevision:20,sourceAt:'2026-11-18T15:59:00Z',cases:Array.from({length:5},(_,i)=>({id:`synthetic-case-${i}`,label:`Synthetic Room ${i+1} · Bed 1`,fingerprint:`synthetic-fingerprint-${i}`,expectedVersion:0}))};
beforeEach(()=>{
 cache=new Map();saved=null;mode='';house.state.guestCases=[];auth.user={id:'synthetic-owner',role:'Owner'};auth.profile=masterAccessProfile;vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{sessionStorage:{getItem:(k:string)=>cache.get(k)??null,setItem:(k:string,v:string)=>cache.set(k,v),removeItem:(k:string)=>cache.delete(k)}});
 fetcher=vi.fn(async(url:string,init?:RequestInit)=>{if(!init?.method){if(url.includes('operationId='))return Response.json(saved||{ok:false,error:'No saved receipt'}, {status:saved?200:404});return Response.json(preview);}const c=JSON.parse(init.body as string);saved={ok:true,auditId:'synthetic-audit',receipts:c.cases.map((row:any)=>({caseId:row.id,auditId:'synthetic-audit',actorId:auth.user.id,actorName:'Synthetic Owner',recordedAt:'2026-11-18T16:00:00Z',unitId:row.id}))};if(mode==='lost-response')throw Error('Connection interrupted after save');if(mode==='conflict'){saved=null;return Response.json({ok:false,committed:false,error:'Canonical evidence changed'}, {status:409});}return Response.json(saved);});vi.stubGlobal('fetch',fetcher);
});afterEach(async()=>{if(view)await act(async()=>view.unmount());vi.unstubAllGlobals();});
async function mount(){await act(async()=>{view=create(<OwnerPhysicalHoldClearance/>);});}
const text=()=>JSON.stringify(view.toJSON());
const button=(name:string)=>view.root.findAllByType('button').find(x=>x.children.join('')===name)!;
async function click(name:string){await act(async()=>{await button(name).props.onClick();});}
async function select(){await click('Review historical physical holds');for(let i=0;i<5;i++)await act(async()=>view.root.findAllByType('input')[i].props.onChange());await act(async()=>view.root.findByType('textarea').props.onChange({target:{value:'Owner confirms all five exact synthetic beds were physically checked.'}}));await act(async()=>view.root.findAllByType('input')[5].props.onChange({target:{checked:true}}));}
it('does not fetch on mount, requires explicit selected beds and physical confirmation, and shows confirmed receipts',async()=>{await mount();expect(fetcher).not.toHaveBeenCalled();await click('Review historical physical holds');expect(button('Clear selected physical holds').props.disabled).toBe(true);expect(text()).toContain(preview.sourceAt);for(let i=0;i<5;i++)await act(async()=>view.root.findAllByType('input')[i].props.onChange());await act(async()=>view.root.findByType('textarea').props.onChange({target:{value:'Synthetic physical inspection.'}}));expect(button('Clear selected physical holds').props.disabled).toBe(true);await act(async()=>view.root.findAllByType('input')[5].props.onChange({target:{checked:true}}));await click('Clear selected physical holds');const posts=fetcher.mock.calls.filter((c:any[])=>c[1]?.method==='POST');expect(posts).toHaveLength(1);expect(JSON.parse(posts[0][1].body).cases).toHaveLength(5);expect(text()).toContain('5 historical physical holds cleared and read back');expect(text()).toContain('Original case retained');expect(text()).toContain('guest recovery unchanged');});
it('finds the same saved result after a lost response and component reopening without replaying a write',async()=>{await mount();await select();mode='lost-response';await click('Clear selected physical holds');expect(text()).toContain('Connection interrupted');expect(cache.size).toBe(1);await act(async()=>view.unmount());await mount();await click('Review historical physical holds');expect(text()).toContain('earlier decision is retained');await click('Check saved result');expect(text()).toContain('5 historical physical holds cleared and read back');expect(fetcher.mock.calls.filter((c:any[])=>c[1]?.method==='POST')).toHaveLength(1);});
it('keeps exact immutable command on uncertain retry and does not invent a new operation',async()=>{await mount();await select();mode='lost-response';await click('Clear selected physical holds');mode='';await click('Retry exact decision');const posts=fetcher.mock.calls.filter((c:any[])=>c[1]?.method==='POST');expect(posts).toHaveLength(2);expect(posts[0][1].body).toBe(posts[1][1].body);});
it('known conflict requires explicit review and another deliberate selection, without an automatic retry',async()=>{await mount();await select();mode='conflict';await click('Clear selected physical holds');expect(text()).toContain('Canonical evidence changed');expect(fetcher.mock.calls.filter((c:any[])=>c[1]?.method==='POST')).toHaveLength(1);await click('Review current holds again');expect(button('Clear selected physical holds').props.disabled).toBe(true);expect(cache.size).toBe(0);});
it('browser storage failure prevents submission rather than losing operation identity',async()=>{await mount();await select();window.sessionStorage.setItem=()=>{throw Error('Storage unavailable');};await click('Clear selected physical holds');expect(text()).toContain('Storage unavailable');expect(fetcher.mock.calls.filter((c:any[])=>c[1]?.method==='POST')).toHaveLength(0);});
it('non-Owner and denied-property readers get no action or source read',async()=>{auth.user.role='Reception';await mount();expect(view.toJSON()).toBeNull();expect(fetcher).not.toHaveBeenCalled();await act(async()=>view.unmount());auth.user.role='Owner';auth.profile={...masterAccessProfile,properties:['OTHER']};await mount();expect(view.toJSON()).toBeNull();expect(fetcher).not.toHaveBeenCalled();});
it('lets the Owner reopen all five receipts from Guest Care History after the last active hold disappears',async()=>{
 house.state.guestCases=preview.cases.map(c=>({...c,blockedUnitIds:[],roomMoveHoldClearances:[{operationId:'synthetic-saved-operation'}]}));
 cache.set('houseos:physical-hold-clearance:synthetic-owner:8335835769864192',JSON.stringify({operationId:'synthetic-saved-operation',cases:preview.cases}));
 saved={ok:true,auditId:'synthetic-audit',receipts:preview.cases.map(c=>({caseId:c.id,auditId:'synthetic-audit',actorId:'synthetic-owner',actorName:'Synthetic Owner',unitId:c.id,recordedAt:'2026-11-18T16:00:00Z'}))};
 Object.assign(window,{setInterval:vi.fn(),clearInterval:vi.fn()});
 const requests=vi.fn(async(url:string,init?:RequestInit)=>url==='/api/guest-care'?Response.json({ok:true,cases:[],queue:[]}):fetcher(url,init));
 vi.stubGlobal('fetch',requests);
 await act(async()=>{view=create(<GuestCarePage/>);});
 expect(button('Review historical physical holds')).toBeUndefined();
 await click('History (0)');expect(button('Review historical physical holds')).toBeDefined();
 expect(requests.mock.calls.map(([url])=>url)).toEqual(['/api/guest-care']);
 await click('Review historical physical holds');await click('Check saved result');
 expect(text()).toContain('5 historical physical holds cleared and read back');
 for(const receipt of saved.receipts)expect(text()).toContain(receipt.unitId);
 expect(requests.mock.calls.map(([url])=>url)).toEqual(['/api/guest-care','/api/housekeeping/room-move-reconciliation?operationId=synthetic-saved-operation']);
 expect(requests.mock.calls.every(([,init])=>!init?.method)).toBe(true);
});
it('keeps historical moves and the Owner control off Front Desk even when a historical case remains open',async()=>{
 house.state.guestCases=[{id:'FD-AUTO-MOVE-SYNTHETIC-123-1-2026-11-10',reservationID:'SYNTHETIC',roomId:'room-1',category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',status:'OPEN',severity:'medium',blockedUnitIds:['123-1']}];
 const before=JSON.stringify(house.state.guestCases);
 await act(async()=>{view=create(<FrontDeskRoomMoveReconciliation queue={null} work={{}} workRevision={1}/>);});
 expect(view.toJSON()).toBeNull();expect(fetcher).not.toHaveBeenCalled();expect(JSON.stringify(house.state.guestCases)).toBe(before);
});
it.each(['Reception','denied-property','denied-permission'])('does not offer Owner clearance in Guest Care history for %s',async kind=>{
 if(kind==='Reception')auth.user.role='Reception';else if(kind==='denied-property')auth.profile={...masterAccessProfile,properties:['OTHER']};else auth.profile={...masterAccessProfile,permissions:['FRONT_DESK_VIEW']};
 Object.assign(window,{setInterval:vi.fn(),clearInterval:vi.fn()});
 fetcher.mockImplementationOnce(async()=>Response.json({ok:true,cases:[],queue:[]}));
 await act(async()=>{view=create(<GuestCarePage/>);});await click('History (0)');
 expect(button('Review historical physical holds')).toBeUndefined();
 expect(fetcher.mock.calls.map(([url])=>url)).toEqual(['/api/guest-care']);
});
