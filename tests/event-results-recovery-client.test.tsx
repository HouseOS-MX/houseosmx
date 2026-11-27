import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {luchaResultsRecoveryFixture,luchaRecoveryEventId,recoveryDebrief} from './fixtures/lucha-results-recovery';
import type {EventPlan} from '@/domain/tools';
const runtime=vi.hoisted(()=>({userId:'synthetic-manager',plan:null as EventPlan|null,refresh:vi.fn()}));
vi.mock('next/navigation',()=>({useParams:()=>({id:'synthetic-lucha-2026-10-20'})}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:runtime.userId,displayName:'Synthetic Manager'},profile:{permissions:'ALL',properties:'ALL'}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{eventPlans:runtime.plan?[runtime.plan]:[],calendarEvents:[]},refreshToolsConfirmed:runtime.refresh})}));
vi.mock('@/components/EventCommandExecution',()=>({EventCommandExecution:()=>null}));
import EventCommandPage from '@/app/operations/events/[id]/page';
let renderer:ReactTestRenderer|undefined,canonical:EventPlan,fetcher:ReturnType<typeof vi.fn>,cache:Map<string,string>;
const payload=()=>({ok:true,revision:3,event:luchaResultsRecoveryFixture().calendarEvents[1],plan:canonical,nightBarRevenue:{state:'UNKNOWN'},canEditDebrief:true,debriefPeople:[{id:'synthetic-owner',name:'Synthetic Manager',active:true,primaryFunction:'Management',functions:[],phone:''}],approvedActions:[],requirements:[],requirementsState:'AVAILABLE',requirementCounts:null,marketing:[],history:[]});
const mount=async()=>act(async()=>{renderer=create(<EventCommandPage/>)});
const field=(label:string)=>renderer!.root.findByProps({'aria-label':label});
const button=(name:string)=>renderer!.root.findAllByType('button').find(b=>b.children.join('')===name)!;
const edit=async(label:string,value:string)=>act(async()=>field(label).props.onChange({target:{value}}));
const text=()=>JSON.stringify(renderer!.toJSON());
const requestBodies=()=>fetcher.mock.calls.filter(([,init])=>init?.method==='PATCH').map(([,init])=>JSON.parse(init!.body as string));
beforeEach(()=>{
 canonical=luchaResultsRecoveryFixture().eventPlans[1];runtime.plan=canonical;runtime.userId='synthetic-manager';runtime.refresh=vi.fn(async()=>{runtime.plan=canonical});cache=new Map();
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{sessionStorage:{getItem:(k:string)=>cache.get(k)??null,setItem:(k:string,v:string)=>cache.set(k,v),removeItem:(k:string)=>cache.delete(k)}});
 fetcher=vi.fn(async(_url:string,init?:RequestInit)=>{if(!init?.method)return Response.json(payload());const body=JSON.parse(init.body as string);canonical=body.results?{...canonical,...body.results}:{...canonical,debrief:body.debrief};return Response.json({ok:true,revision:3,plan:canonical})});vi.stubGlobal('fetch',fetcher);
});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals()});

it('names missing provenance, keeps every entered section, and confirms only the corrected canonical save',async()=>{
 await mount();await edit('Average attendance value','24');await edit('Average attendance verification','VERIFIED_MANUAL');await edit('What worked?','Synthetic retained learning');
 await act(async()=>button('Save event results').props.onClick());
 expect(requestBodies()).toEqual([]);expect(text()).toContain('NOT SAVED');expect(text()).toContain('Average attendance');expect(text()).toContain('A verified fact requires a named source or observation method.');
 expect(field('Average attendance value').props.value).toBe(24);expect(field('What worked?').props.value).toBe('Synthetic retained learning');expect(cache.size).toBe(1);
 const link=renderer!.root.findAllByType('a').find(a=>a.props.href==='#event-fact-AVERAGE_ATTENDANCE-source');expect(link).toBeTruthy();
 await edit('Average attendance source','Synthetic count sheet');await act(async()=>button('Save event results').props.onClick());
 expect(canonical.performance!.facts!.AVERAGE_ATTENDANCE!.value).toBe(24);expect(canonical.debrief!.worked).toBe('Synthetic retained learning');expect(text()).toContain('Canonical readback confirmed for 2026-10-20');expect(cache.size).toBe(0);
});
it('shows closeout from saved canonical data even when a complete unsaved debrief is rejected',async()=>{
 await mount();for(const [key,label] of [['worked','What worked?'],['improve','What needs improvement?'],['surprised','What surprised us?'],['nextChange','What should change next time?']] as const)await edit(label,recoveryDebrief[key]);
 await edit('Improvement owner','synthetic-owner');await edit('Average attendance verification','VERIFIED_MANUAL');await act(async()=>button('Save event results').props.onClick());
 const closeout=renderer!.root.findByProps({'aria-label':'Event closeout'});expect(closeout.findAllByType('b').map(b=>b.children.join('')).slice(-2)).toEqual(['Missing','Missing']);expect(canonical.debrief).toBeUndefined();
 expect(text()).toContain('Closeout reflects saved information.');expect(text()).toContain('Unsaved Results or debrief entries');
});
it('explicitly saves only debrief while invalid Results and newer typing remain unsaved and recoverable',async()=>{
 await mount();await edit('Average attendance value','24');await edit('Average attendance verification','VERIFIED_MANUAL');await edit('What worked?','Synthetic valid debrief');
 await act(async()=>button('Save debrief only').props.onClick());
 const body=requestBodies()[0];expect(Object.keys(body)).toEqual(['requestId','occurrenceDate','debrief','expectedPlan']);expect(canonical.performance!.facts).toBeUndefined();expect(canonical.debrief!.worked).toBe('Synthetic valid debrief');
 expect(field('Average attendance value').props.value).toBe(24);expect(text()).toContain('Only debrief was submitted; any Results edits remain unsaved.');expect(cache.size).toBe(1);
 await act(async()=>renderer!.unmount());renderer=undefined;await mount();expect(field('Average attendance value').props.value).toBe(24);expect(field('What worked?').props.value).toBe('Synthetic valid debrief');
});
it('explicitly saves only Results without submitting or erasing the debrief draft',async()=>{
 await mount();await edit('Average attendance value','24');await edit('What worked?','Synthetic still unsaved debrief');await act(async()=>button('Save Results only').props.onClick());
 expect(requestBodies()[0].results.debrief).toBeUndefined();expect(canonical.debrief).toBeUndefined();expect(canonical.performance!.facts!.AVERAGE_ATTENDANCE!.value).toBe(24);expect(field('What worked?').props.value).toBe('Synthetic still unsaved debrief');expect(cache.size).toBe(1);expect(text()).toContain('Only Results were submitted');
});
it('points an unconfirmed full-night sales basis to its exact control and retains all typed values',async()=>{
 await mount();await edit('BAR REVENUE FOR THE NIGHT value','1000');await edit('BAR REVENUE FOR THE NIGHT verification','VERIFIED_MANUAL');await edit('BAR REVENUE FOR THE NIGHT source','Synthetic net ledger');await edit('What worked?','Synthetic kept debrief');
 await act(async()=>button('Save event results').props.onClick());expect(requestBodies()).toEqual([]);expect(text()).toContain('Confirm Net finished-order sales.');expect(renderer!.root.findAllByType('a').some(a=>a.props.href==='#event-fact-FULL_NIGHT_BAR_REVENUE-basis')).toBe(true);expect(field('BAR REVENUE FOR THE NIGHT value').props.value).toBe(1000);expect(field('What worked?').props.value).toBe('Synthetic kept debrief');
});
it('keeps newer typing when an earlier debrief-only receipt arrives and clears only acknowledged fields',async()=>{
 let release!:(response:Response)=>void;const pending=new Promise<Response>(resolve=>{release=resolve});
 await mount();await edit('Average attendance value','24');await edit('What worked?','Synthetic submitted learning');
 fetcher.mockImplementationOnce(async(_url:string,init:RequestInit)=>{const body=JSON.parse(init.body as string);canonical={...canonical,debrief:body.debrief};return pending});
 await act(async()=>{button('Save debrief only').props.onClick()});await edit('What worked?','Synthetic newer unsaved learning');await act(async()=>release(Response.json({ok:true,revision:3,plan:canonical})));
 expect(canonical.debrief!.worked).toBe('Synthetic submitted learning');expect(field('What worked?').props.value).toBe('Synthetic newer unsaved learning');expect(field('Average attendance value').props.value).toBe(24);expect(cache.size).toBe(1);expect(text()).toContain('Newer edits remain unsaved');
});
it('does not claim section success when a durable receipt cannot be confirmed by canonical readback',async()=>{
 const digest=crypto.subtle.digest.bind(crypto.subtle);let releaseHash!:()=>void;const heldHash=new Promise<void>(resolve=>{releaseHash=resolve});const hash=vi.spyOn(crypto.subtle,'digest').mockImplementationOnce(async(...args)=>{await heldHash;return digest(...args)});
 try{
 await mount();await edit('What worked?','Synthetic retained until confirmed');let accepted=false;
 fetcher.mockImplementation(async(_url:string,init?:RequestInit)=>{if(init?.method){accepted=true;canonical={...canonical,debrief:JSON.parse(init.body as string).debrief};return Response.json({ok:true,revision:3,plan:canonical})}return accepted?Response.json({ok:false,error:'Synthetic unavailable readback'},{status:503}):Response.json(payload())});
 await act(async()=>button('Save debrief only').props.onClick());expect(text()).toContain('Saving…');expect(text()).not.toContain('Debrief saved.');expect(requestBodies()).toHaveLength(0);
 releaseHash();await vi.waitFor(async()=>{await act(async()=>{});expect(text()).toContain('Save accepted, but persistence confirmation is incomplete.');});
 expect(text()).not.toContain('Debrief saved.');expect(field('What worked?').props.value).toBe('Synthetic retained until confirmed');expect(cache.size).toBe(2);expect([...cache.keys()].filter(key=>key.includes(':pending:v1:'))).toHaveLength(1);expect(requestBodies()).toHaveLength(1);expect(text()).not.toContain('Saving…');
 }finally{await act(async()=>releaseHash());hash.mockRestore();}
});
it.each([400,401,403,409,503,'network'] as const)('preserves sections and distinguishes rejection from uncertainty for %s',async status=>{
 await mount();await edit('What worked?','Synthetic do not lose');fetcher.mockImplementationOnce(async()=>{if(status==='network')throw Error('Synthetic network loss');return Response.json({ok:false,error:'Synthetic failure '+status},{status})});
 await act(async()=>button('Save debrief only').props.onClick());expect(field('What worked?').props.value).toBe('Synthetic do not lose');expect(cache.size).toBe(status===503||status==='network'?2:1);expect(text()).not.toContain('Debrief saved.');
 expect(text()).toContain(status==='network'||status===503?'Save outcome unconfirmed':'NOT SAVED');
});
it('checks a committed lost response without sending the combined Results and learning twice',async()=>{
 await mount();await edit('What worked?','Synthetic whole brief retained');await edit('Average attendance value','24');
 fetcher.mockImplementation(async(_url:string,init?:RequestInit)=>{
  if(init?.method==='PATCH'){const input=JSON.parse(String(init.body));canonical={...canonical,...input.results};throw Error('Synthetic response lost after commit')}
  return Response.json({...payload(),receipt:{status:'CONFIRMED',requestId:requestBodies()[0]?.requestId,revision:3}});
 });
 await act(async()=>button('Save event results').props.onClick());
 expect(requestBodies()).toHaveLength(1);expect(requestBodies()[0].results.debrief.worked).toBe('Synthetic whole brief retained');
 expect(requestBodies()[0].results.performance.facts.AVERAGE_ATTENDANCE.value).toBe(24);
 expect(text()).toContain('Saved values match your submitted entries');expect(field('What worked?').props.value).toBe('Synthetic whole brief retained');
 await act(async()=>button('Save event results').props.onClick());expect(requestBodies()).toHaveLength(1);
});
it('retains an unknown submission across reopen and permits only read-only confirmation, not another write',async()=>{
 await mount();await edit('What worked?','Synthetic unknown outcome');
 fetcher.mockImplementation(async(_url:string,init?:RequestInit)=>{if(init?.method==='PATCH')throw Error('Synthetic lost response');return Response.json(payload())});
 await act(async()=>button('Save event results').props.onClick());expect(button('Save event results').props.disabled).toBe(true);expect(text()).toContain('Checking whether it saved');expect(requestBodies()).toHaveLength(1);
 await act(async()=>renderer!.unmount());renderer=undefined;await mount();expect(field('What worked?').props.value).toBe('Synthetic unknown outcome');expect(button('Save event results').props.disabled).toBe(true);
 await act(async()=>button('Check whether it saved').props.onClick());expect(requestBodies()).toHaveLength(1);expect(text()).not.toContain('Results saved.');
});
it('allows only an explicit same-ID original retry after a lost response, preserving newer typing until exact confirmation',async()=>{
 await mount();await edit('What worked?','Synthetic original learning');let writes=0,committed=false;
 fetcher.mockImplementation(async(_url:string,init?:RequestInit)=>{
  if(init?.method==='PATCH'){writes++;if(writes===1)throw Error('Synthetic lost request');const input=JSON.parse(String(init.body));canonical={...canonical,...input.results};committed=true;return Response.json({ok:true,revision:3,plan:canonical})}
  return Response.json({...payload(),receipt:{status:committed?'CONFIRMED':'ABSENT',requestId:requestBodies()[0]?.requestId,revision:3}});
 });
 await act(async()=>button('Save event results').props.onClick());await edit('What worked?','Synthetic newer unsaved learning');expect(requestBodies()).toHaveLength(1);
 await act(async()=>button('Retry original save').props.onClick());expect(requestBodies()).toHaveLength(2);expect(requestBodies()[1]).toEqual(requestBodies()[0]);expect(canonical.debrief!.worked).toBe('Synthetic original learning');expect(field('What worked?').props.value).toBe('Synthetic newer unsaved learning');expect(text()).toContain('Canonical readback confirmed');expect(button('Save event results').props.disabled).toBe(false);
});
it('reopens a retained rejected original for review without a replacement write or permanent UNKNOWN',async()=>{
 await mount();await edit('What worked?','Synthetic pending original');let rejected=false;
 fetcher.mockImplementation(async(_url:string,init?:RequestInit)=>{if(init?.method==='PATCH'){if(!rejected)throw Error('Synthetic lost request');return Response.json({ok:false,saveState:'REJECTED'},{status:409})}return Response.json({...payload(),receipt:{status:rejected?'REJECTED':'ABSENT',requestId:requestBodies()[0]?.requestId,revision:3}})});
 await act(async()=>button('Save event results').props.onClick());rejected=true;await act(async()=>button('Retry original save').props.onClick());expect(requestBodies()).toHaveLength(2);expect(requestBodies()[1]).toEqual(requestBodies()[0]);expect(text()).toContain('original command was rejected');expect(button('Retry original save')).toBeUndefined();expect(field('What worked?').props.value).toBe('Synthetic pending original');
});
it('distinguishes a proven pre-write source rejection from an unknown response and keeps the form editable',async()=>{
 await mount();await edit('What worked?','Synthetic retained on source failure');fetcher.mockImplementationOnce(async()=>Response.json({ok:false,saveState:'REJECTED',error:'Canonical source could not be verified. Nothing was saved.'},{status:503}));
 await act(async()=>button('Save event results').props.onClick());expect(requestBodies()).toHaveLength(1);expect(button('Save event results').props.disabled).toBe(false);expect(text()).toContain('NOT SAVED');expect(text()).not.toContain('Save outcome unconfirmed');expect(field('What worked?').props.value).toBe('Synthetic retained on source failure');
});
it('does not recover another account’s pending submission on reopen',async()=>{
 await mount();await edit('What worked?','Synthetic private draft');fetcher.mockImplementationOnce(async()=>{throw Error('Synthetic unknown')});await act(async()=>button('Save event results').props.onClick());await act(async()=>renderer!.unmount());renderer=undefined;runtime.userId='synthetic-other';await mount();expect(field('What worked?').props.value).not.toBe('Synthetic private draft');expect(button('Retry original save')).toBeUndefined();expect(requestBodies()).toHaveLength(1);
});
it('discards the earlier editor immediately when the account changes without unmounting the page',async()=>{
 await mount();await edit('What worked?','Synthetic earlier account draft');fetcher.mockImplementationOnce(async()=>{throw Error('Synthetic unknown')});await act(async()=>button('Save event results').props.onClick());runtime.userId='synthetic-other';await act(async()=>renderer!.update(<EventCommandPage/>));
 expect(field('What worked?').props.value).not.toBe('Synthetic earlier account draft');expect(button('Retry original save')).toBeUndefined();expect(requestBodies()).toHaveLength(1);
});

it('shows exact occurrence confirmation before a slow broader Tools refresh and preserves that success if the refresh fails',async()=>{
 await mount();await edit('What worked?','Synthetic immediate confirmed learning');let reject!:(e:Error)=>void;runtime.refresh.mockImplementationOnce(()=>new Promise<void>((_resolve,failed)=>{reject=failed}));
 await act(async()=>{button('Save event results').props.onClick()});
 try{expect(text()).toContain('Results saved. Debrief saved. Canonical readback confirmed');expect(button('Save event results').props.disabled).toBe(false);expect(text()).toContain('Updating the other shared views');}
 finally{await act(async()=>reject(Error('Synthetic broad refresh unavailable')));}
 expect(text()).toContain('Results saved. Debrief saved.');expect(text()).toContain('Results persisted, but the shared view could not refresh');expect(requestBodies()).toHaveLength(1);expect(field('What worked?').props.value).toBe('Synthetic immediate confirmed learning');
});
