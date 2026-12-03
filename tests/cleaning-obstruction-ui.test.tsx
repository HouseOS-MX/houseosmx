import React,{useState} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({state:{cleaningObstructions:[]} as any,profile:{id:'owner',permissions:'ALL',properties:'ALL'} as any,security:{generation:1,phase:'VERIFIED',identity:'test'} as any,accept:vi.fn(),blocked:vi.fn()}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:m.state,acceptCleaningObstructionReceipt:m.accept})}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:m.profile,user:{id:'owner'}})}));
vi.mock('@/lib/client-security-context',async importOriginal=>({...await importOriginal<typeof import('@/lib/client-security-context')>(),getClientSecuritySnapshot:()=>m.security,getServerSecuritySnapshot:()=>m.security,subscribeClientSecurity:()=>()=>{},isClientSecurityCurrent:(s:any)=>s.generation===m.security.generation,rejectCurrentAuthorization:vi.fn()}));
vi.mock('@/lib/use-cloudbeds-work-state',()=>({useCloudbedsWorkState:()=>({work:{},sync:{status:'SYNCED'},commitWork:vi.fn()})}));
vi.mock('@/lib/use-late-checkout-state',()=>({useLateCheckoutState:()=>({state:{},sync:{status:'SYNCED'},act:vi.fn()})}));
vi.mock('@/components/FrontDeskReturningGuests',()=>({default:()=>null}));
import FrontDeskExceptionControls311 from '@/components/FrontDeskExceptionControls311';
import {CleaningObstructionControl,type ObstructionDraft} from '@/components/CleaningObstructionControl';
import {FrontDeskCleaningObstructions} from '@/components/FrontDeskCleaningObstructions';
const issue={id:'obstruction-1',workId:'work-1',requirementId:'REQ-1',date:'2026-11-11',unitId:'unit-1',location:'Room 24 · Bed 5',reason:'GUEST_BELONGINGS',note:'Bag remains on bed',status:'OPEN',version:1,reportedAt:'2026-11-11T16:00:00Z',reportedBy:'Synthetic Cleaner'} as const;
let view:ReactTestRenderer|undefined;
const txt=(n:any):string=>typeof n==='string'?n:(n?.children||[]).map(txt).join('');
const output=()=>txt(view!.toJSON());
const click=async(label:string)=>{await act(async()=>{await view!.root.findAllByType('button').find(b=>txt(b)===label)!.props.onClick();});};
function Cleaner(){const[draft,setDraft]=useState<ObstructionDraft>({reason:'GUEST_BELONGINGS',note:''});return <CleaningObstructionControl workId="work-1" date="2026-11-11" issue={m.state.cleaningObstructions[0]} enabled draft={draft} onDraft={setDraft} onBlocked={m.blocked}/>;}
beforeEach(()=>{(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;m.state={cleaningObstructions:[]};m.security={generation:1,phase:'VERIFIED',identity:'test'};m.profile={id:'owner',permissions:'ALL',properties:'ALL'};m.blocked.mockClear();m.accept.mockReset();m.accept.mockImplementation(s=>{m.state={...m.state,cleaningObstructions:[s.obstruction]};});});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals();});
const reply=(obstruction:any)=>Response.json({ok:true,propertyId:'8335835769864192',auditId:'synthetic-receipt',houseRevision:2,obstruction});
it('Cleaner reports the selected exact work once, sees saved pause and performs no screen refresh/provider reads',async()=>{
 const fetch=vi.fn(async(_input:unknown,_init?:RequestInit)=>reply(issue));vi.stubGlobal('fetch',fetch);await act(async()=>{view=create(<Cleaner/>);});await click('Cannot clean');
 await act(async()=>view!.root.findByType('textarea').props.onChange({target:{value:'Bag remains on bed'}}));await click('Send to Front Desk');
 expect(fetch).toHaveBeenCalledTimes(1);expect(JSON.parse(fetch.mock.calls[0][1]!.body as string)).toMatchObject({action:'REPORT',workId:'work-1',date:'2026-11-11',reason:'GUEST_BELONGINGS',note:'Bag remains on bed'});
 expect(output()).toContain('Paused · Front Desk investigation');expect(m.blocked).toHaveBeenCalledTimes(1);
 await act(async()=>{view!.unmount();view=create(<Cleaner/>);});expect(output()).toContain(issue.id);
});
it('retains the entered observation on failed or lost response; no auto replay on rerender',async()=>{
 const fetch=vi.fn(async()=>{throw Error('Network response lost');});vi.stubGlobal('fetch',fetch);await act(async()=>{view=create(<Cleaner/>);});await click('Cannot clean');await act(async()=>view!.root.findByType('textarea').props.onChange({target:{value:'Keep this observation'}}));await click('Send to Front Desk');
 expect(view!.root.findByType('textarea').props.value).toBe('Keep this observation');expect(output()).toContain('Network response lost');await act(async()=>view!.update(<Cleaner/>));expect(fetch).toHaveBeenCalledTimes(1);expect(m.accept).not.toHaveBeenCalled();
});
it('keeps saved clearance feedback and history without leaving an empty investigation card',async()=>{
 m.state={cleaningObstructions:[issue]};const cleared={...issue,status:'CLEARED',version:2,clearedAt:'2026-11-11T16:02:00Z',clearedBy:'Synthetic FD',clearanceNote:'Investigated; physical obstruction removed'};vi.stubGlobal('fetch',vi.fn(async()=>reply(cleared)));
 await act(async()=>{view=create(<FrontDeskCleaningObstructions/>);});expect(output()).toContain('1 awaiting Front Desk');await act(async()=>view!.root.findByType('textarea').props.onChange({target:{value:cleared.clearanceNote}}));await click('Clear obstruction for Cleaning');
 expect(view!.root.findAllByProps({'aria-label':'Cleaning investigations'})).toHaveLength(0);expect(output()).not.toContain('0 awaiting Front Desk');expect(output()).toContain('Normal Cleaning and independent verification remain required');expect(output()).toContain(cleared.clearanceNote);expect(output()).toContain(issue.id);expect(output()).not.toContain('Verified ready');
 const saved=structuredClone(m.state);await click('Dismiss saved clearance');expect(view!.toJSON()).toBeNull();expect(m.state).toEqual(saved);expect(fetch).toHaveBeenCalledTimes(1);
 await act(async()=>{view!.unmount();view=create(<FrontDeskCleaningObstructions/>);});expect(view!.toJSON()).toBeNull();expect(m.state).toEqual(saved);
 await act(async()=>{view!.unmount();view=create(<Cleaner/>);});expect(output()).toContain(cleared.clearanceNote);expect(m.state).toEqual(saved);expect(fetch).toHaveBeenCalledTimes(1);
});
it('hides clearance from a reader lacking reconciliation authority',async()=>{m.profile.permissions=['FRONT_DESK_VIEW'];m.state={cleaningObstructions:[issue]};await act(async()=>{view=create(<FrontDeskCleaningObstructions/>);});expect(output()).toContain('Cleaning paused');expect(view!.root.findAllByType('textarea')).toHaveLength(0);});
it('ignores an old-session response instead of restoring another user state',async()=>{
 let resolve:any;vi.stubGlobal('fetch',vi.fn(()=>new Promise(r=>resolve=r)));await act(async()=>{view=create(<Cleaner/>);});await click('Cannot clean');await act(async()=>{void view!.root.findAllByType('button').find(b=>txt(b)==='Send to Front Desk')!.props.onClick();});m.security={generation:2,phase:'SIGNED_OUT',identity:null};await act(async()=>{resolve(reply(issue));});expect(m.accept).not.toHaveBeenCalled();expect(m.blocked).not.toHaveBeenCalled();
});
it('the same mounted Cleaner reconciles newer remote clearance and can make a new genuine report',async()=>{
 const fetch=vi.fn(async()=>reply(issue));vi.stubGlobal('fetch',fetch);await act(async()=>{view=create(<Cleaner/>);});await click('Cannot clean');await click('Send to Front Desk');expect(output()).toContain('Paused');
 m.state={cleaningObstructions:[{...issue,status:'CLEARED',version:2,clearedAt:'2026-11-11T16:01:00Z',clearanceNote:'Removed and inspected'}]};await act(async()=>view!.update(<Cleaner/>));expect(output()).not.toContain('Paused');expect(output()).toContain('Cannot clean');expect(output()).toContain('Removed and inspected');
 fetch.mockImplementation(async()=>reply({...issue,id:'obstruction-2',reportedAt:'2026-11-11T16:02:00Z'}));await click('Cannot clean');await click('Send to Front Desk');expect(output()).toContain('Paused');expect(output()).toContain('obstruction-2');expect(fetch).toHaveBeenCalledTimes(2);
});
it('rejected receipt stays explicitly unconfirmed without replay or a false local success',async()=>{
 m.accept.mockImplementation(()=>{throw Error('Other draft pending');});vi.stubGlobal('fetch',vi.fn(async()=>reply(issue)));await act(async()=>{view=create(<Cleaner/>);});await click('Cannot clean');await click('Send to Front Desk');expect(output()).not.toContain('Paused');expect(output()).toContain('Action saved; its display receipt could not be confirmed');expect(m.blocked).not.toHaveBeenCalled();expect(view!.root.findAllByProps({role:'alert'})).toHaveLength(1);
});

it('does not duplicate the Cleaning investigation in generic Front Desk exceptions or offer generic resolution',async()=>{m.state={operatingDate:issue.date,cleaningObstructions:[issue],guestCases:[{id:issue.id,status:'OPEN',category:'Cleaning obstruction',severity:'medium',guest:'Cleaning obstruction',detail:'Bag remains',blockedUnitIds:[issue.unitId],cleaningObstruction:{unitId:issue.unitId}}]};vi.stubGlobal('window',{setInterval:()=>1,clearInterval:()=>{}});vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:false},{status:503})));await act(async()=>{view=create(<div><FrontDeskExceptionControls311 mode="actions"/><FrontDeskCleaningObstructions/></div>)});expect(output()).toContain('1 awaiting Front Desk');expect(view!.root.findAllByType('button').filter(b=>txt(b)==='Confirm resolved')).toHaveLength(0);expect(view!.root.findAllByType('textarea')).toHaveLength(1);});

it('does not claim an empty Front Desk investigation queue when its canonical projection is missing',async()=>{m.state={};await act(async()=>{view=create(<FrontDeskCleaningObstructions/>)});expect(output()).toContain('Unavailable');expect(output()).not.toContain('No saved Cleaning obstruction');});

it('omits the whole card on a known empty source, including after reopening, without reading or writing',async()=>{
 vi.stubGlobal('fetch',vi.fn());const saved=structuredClone(m.state);
 for(let reopen=0;reopen<2;reopen++){await act(async()=>{view=create(<FrontDeskCleaningObstructions/>)});expect(view!.toJSON()).toBeNull();await act(async()=>view!.unmount());view=undefined;}
 expect(m.state).toEqual(saved);expect(fetch).not.toHaveBeenCalled();
});
it('keeps a fresh history-only source quiet without dropping its saved records',async()=>{
 const cleared={...issue,status:'CLEARED',version:2,clearedAt:'2026-11-11T16:02:00Z',clearedBy:'Synthetic FD',clearanceNote:'Original physical clearance'};m.state={cleaningObstructions:[cleared]};const saved=structuredClone(m.state);vi.stubGlobal('fetch',vi.fn());
 await act(async()=>{view=create(<FrontDeskCleaningObstructions/>)});expect(view!.toJSON()).toBeNull();expect(m.state).toEqual(saved);expect(fetch).not.toHaveBeenCalled();
});
it('keeps the affected physical bed, obstruction and authorized action with other retained history',async()=>{
 m.state={cleaningObstructions:[issue,{...issue,id:'cleared-older',status:'CLEARED',clearanceNote:'Earlier saved physical clearance',clearedAt:'2026-11-10T16:00:00Z',clearedBy:'Synthetic FD'}]};const saved=structuredClone(m.state);vi.stubGlobal('fetch',vi.fn());
 await act(async()=>{view=create(<FrontDeskCleaningObstructions/>)});expect(output()).toContain('1 awaiting Front Desk');expect(output()).toContain('Room 24 · Bed 5');expect(output()).toContain('Guest belongings on bed');expect(output()).toContain('Bag remains on bed');expect(view!.root.findAllByType('textarea')).toHaveLength(1);
 expect(view!.root.findAllByType('button').find(b=>txt(b)==='Clear obstruction for Cleaning')!.props.disabled).toBe(true);await click('Cleared obstruction history (1)');expect(output()).toContain('Earlier saved physical clearance');expect(m.state).toEqual(saved);expect(fetch).not.toHaveBeenCalled();
});
it.each([null,{}])('keeps unavailable source feedback for a missing/malformed projection %j',async projection=>{
 m.state={cleaningObstructions:projection};vi.stubGlobal('fetch',vi.fn());await act(async()=>{view=create(<FrontDeskCleaningObstructions/>)});expect(output()).toContain('Unavailable');expect(output()).toContain('No empty queue or physical clearance was inferred');expect(output()).not.toContain('0 awaiting Front Desk');expect(fetch).not.toHaveBeenCalled();
});
