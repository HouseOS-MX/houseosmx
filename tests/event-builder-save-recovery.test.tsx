import {recurrenceSeries,recurrenceState} from './fixtures/recurring-activity';
import {recurringEventFromStandard,recurringPlanFromStandard} from '@/domain/activity-recurrence';
import {teamExperience} from '@/lib/team-experience';
import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import EventBuilder from '@/app/tools/events/page';
import {sourceState,sourceEvent} from './fixtures/event-to-activity';
import {applyToolsDelta,toolsWriteBody} from '@/domain/tools-write';
import {sameEventResults} from '@/domain/event-results-draft';
import {RejectedSharedWrite,type PreparedSharedWrite} from '@/lib/use-shared-state';
import type {EventPlan,StandardTemplateDefinition,ToolsState} from '@/domain/tools';
const mocks=vi.hoisted(()=>({runtime:{} as any,query:new URLSearchParams(),userId:'synthetic-owner',replace:vi.fn()}));
vi.mock('next/navigation',()=>({useSearchParams:()=>mocks.query,useRouter:()=>({replace:mocks.replace})}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:{permissions:'ALL',properties:'ALL'},user:{id:mocks.userId,displayName:'Synthetic Owner',role:'Owner'}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>mocks.runtime}));
vi.mock('@/components/ToolsNav',()=>({ToolsNav:()=>null}));
vi.mock('@/components/Primitives',()=>({PageHeader:()=>null}));
vi.mock('@/components/Wave2EventControlsBridge',()=>({Wave2EventControlsBridge:()=>null}));
vi.mock('@/components/EventLeadIdentityAssignment',()=>({EventLeadIdentityAssignment:()=>null}));
let renderer:ReactTestRenderer|undefined,canonical:ToolsState,revision:number,mode:'normal'|'lost-before'|'lost-after'|'rejected',cache:Map<string,string>,commands:string[],puts:string[];
const render=async()=>act(async()=>{renderer=create(<EventBuilder/>)});
const unmount=async()=>{await act(async()=>renderer!.unmount());renderer=undefined};
const button=(label:string)=>renderer!.root.findAllByType('button').find(node=>node.children.join('')===label);
const tap=async(label:string)=>act(async()=>{await button(label)!.props.onClick()});
const intention=()=>renderer!.root.findByProps({'aria-label':'Intention'});
const edit=async(value:string)=>act(async()=>intention().props.onChange({target:{value}}));
const text=()=>JSON.stringify(renderer!.toJSON());
async function submit(next:ToolsState,onPrepared?:((command:PreparedSharedWrite)=>void)){
 const body=toolsWriteBody(canonical,next,revision);onPrepared?.({body,expectedRevision:revision});commands.push(body);
 if(mode==='rejected')throw new RejectedSharedWrite('Synthetic validation rejected');
 if(mode==='lost-before')throw Error('Synthetic request outcome unknown');
 canonical=structuredClone(next);revision++;mocks.runtime.state=canonical;
 if(mode==='lost-after')throw Error('Synthetic reply lost after commit');
}
beforeEach(()=>{
 canonical=sourceState();revision=12;mode='normal';cache=new Map();commands=[];puts=[];mocks.userId='synthetic-owner';mocks.query=new URLSearchParams('event='+sourceEvent.id);mocks.replace.mockReset();
 for(const plan of canonical.eventPlans)for(const fact of Object.values(plan.performance?.facts??{}))if(fact&&typeof fact==='object'&&'verification' in fact&&fact.verification!=='UNKNOWN'){fact.actor='Synthetic historical actor';fact.source='Synthetic retained evidence';fact.recordedAt='2026-08-14T23:00:00Z';}
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{sessionStorage:{getItem:(key:string)=>cache.get(key)??null,setItem:(key:string,value:string)=>cache.set(key,value),removeItem:(key:string)=>cache.delete(key)}});
 mocks.runtime={state:canonical,sync:{status:'SYNCED',revision},generateMarketingForEvent:vi.fn(),saveStandardConfirmed:vi.fn(async(standard:StandardTemplateDefinition,expected:StandardTemplateDefinition|undefined,_source:unknown,onPrepared?:((command:PreparedSharedWrite)=>void))=>{
  const current=canonical.standards.find(row=>row.id===standard.id);if(!sameEventResults(current,expected))throw Error('Activity Standard changed. Review before saving.');
  await submit({...canonical,standards:current?canonical.standards.map(row=>row.id===standard.id?standard:row):[...canonical.standards,standard]},onPrepared);return canonical.standards.find(row=>row.id===standard.id);
 }),saveEventPlanConfirmed:vi.fn(async(plan:EventPlan,expected:EventPlan|undefined,publish:boolean,onPrepared?:((command:PreparedSharedWrite)=>void))=>{
  const current=canonical.eventPlans.find(row=>row.eventId===plan.eventId);if(!sameEventResults(current,expected))throw Error('Event plan changed. Review before saving.');
  await submit({...canonical,eventPlans:canonical.eventPlans.map(row=>row.id===plan.id?plan:row),calendarEvents:publish?canonical.calendarEvents.map(event=>event.id===plan.eventId?{...event,status:'PUBLISHED'}:event):canonical.calendarEvents},onPrepared);return canonical.eventPlans.find(row=>row.id===plan.id);
 }),readToolsConfirmed:vi.fn(async()=>{mocks.runtime.state=canonical;return{state:structuredClone(canonical),revision}})};
 vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit)=>{
  expect(url).toBe('/api/shared/tools');expect(init.method).toBe('PUT');puts.push(String(init.body));const body=JSON.parse(String(init.body));if(body.expectedRevision!==revision)return Response.json({ok:false},{status:409});canonical=applyToolsDelta(canonical,body.toolsDelta) as unknown as ToolsState;revision++;mocks.runtime.state=canonical;return Response.json({scope:'tools',revision,state:canonical});
 }));
});
afterEach(async()=>{if(renderer)await unmount();vi.unstubAllGlobals()});

it('retains a lost original across same-account reopen, confirms through one saved read, and never repeats its write',async()=>{
 await render();await edit('Synthetic submitted planning');mode='lost-after';await tap('Save draft');expect(commands,renderer!.root.findAllByProps({role:'alert'}).map(node=>node.children.join('')).join(' ')).toHaveLength(1);expect(button('Save draft')!.props.disabled).toBe(true);expect(commands).toHaveLength(1);expect(text()).toContain('Checking whether it saved');
 await unmount();await render();expect(intention().props.value).toBe('Synthetic submitted planning');await tap('Check saved brief');expect(text()).toContain('Event plan saved to shared state');expect(commands).toHaveLength(1);expect(puts).toHaveLength(0);expect(mocks.runtime.readToolsConfirmed).toHaveBeenCalledTimes(1);
});
it('retries only the exact original command/revision and preserves later typing after canonical confirmation',async()=>{
 await render();await edit('Synthetic original planning');mode='lost-before';await tap('Save draft');await edit('Synthetic newer planning');await tap('Retry original Builder save');
 expect(puts).toEqual([commands[0]]);expect(canonical.eventPlans[0].intention).toBe('Synthetic original planning');expect(intention().props.value).toBe('Synthetic newer planning');expect(text()).toContain('Newer planning edits remain unsaved');expect(mocks.runtime.readToolsConfirmed).toHaveBeenCalledTimes(2);
});
it('never replaces a new Activity Standard ID after a lost reply or an explicit original retry',async()=>{
 mocks.query=new URLSearchParams('create=activity-standard&sourceEvent='+sourceEvent.id);await render();mode='lost-before';await tap('Create activity standard');const body=JSON.parse(commands[0]),id=body.toolsDelta.collections.standards.upsert[0].id;expect(id).toContain('std-activity-');expect(canonical.standards).toHaveLength(0);
 await unmount();await render();expect(button('Create activity standard')!.props.disabled).toBe(true);await tap('Retry original Builder save');expect(puts).toEqual([commands[0]]);expect(canonical.standards).toHaveLength(1);expect(canonical.standards[0].id).toBe(id);expect(mocks.runtime.saveStandardConfirmed).toHaveBeenCalledTimes(1);expect(text()).toContain('Canonical saved values confirmed');
});
it('keeps a proven Standard save visible when the canonical Standard identity arrives after its response',async()=>{
 canonical.calendarEvents[0].type='ACTIVITY';mocks.runtime.state=canonical;let accepted!:StandardTemplateDefinition;mocks.runtime.saveStandardConfirmed.mockImplementationOnce(async(standard:StandardTemplateDefinition)=>{accepted=structuredClone(standard);return accepted});await render();await tap('Create activity standard');expect(text()).toContain('saved as a draft');
 canonical={...canonical,standards:[accepted]};mocks.runtime.state=canonical;await act(async()=>renderer!.update(<EventBuilder/>));expect(button('Save standard draft')).toBeDefined();expect(text()).toContain('Activity Standard v1 saved as a draft. Canonical saved values confirmed.');
});
it('retains the original Standard identity when a committed new Standard was subsequently edited',async()=>{
 mocks.query=new URLSearchParams('create=activity-standard&sourceEvent='+sourceEvent.id);await render();mode='lost-after';await tap('Create activity standard');const id=canonical.standards[0].id;canonical={...canonical,standards:[{...canonical.standards[0],intent:'Newer independently saved intention'}]};revision++;await tap('Check saved brief');await tap('Keep draft; end original check');expect(button('Create activity standard')).toBeUndefined();expect(button('Save standard draft')).toBeDefined();mode='normal';await tap('Save standard draft');expect(canonical.standards).toHaveLength(1);expect(canonical.standards[0].id).toBe(id);expect(canonical.standards[0].intent).toBe('Newer independently saved intention');expect(text()).toContain('Activity Standard changed');expect(puts).toHaveLength(0);
});
it('uses a newer revision only for a deliberate new save after the original is fenced, preserving unrelated work',async()=>{
 await render();await edit('Synthetic original planning');mode='lost-before';await tap('Save draft');canonical={...canonical,marketingItems:[{id:'synthetic-other',title:'Independent confirmed work'} as any]};revision++;await tap('Check saved brief');expect(text()).toContain('original command cannot commit later');expect(puts).toHaveLength(0);await tap('Keep draft; end original check');mode='normal';await tap('Save draft');
 expect(canonical.eventPlans[0].intention).toBe('Synthetic original planning');expect(canonical.marketingItems[0].title).toBe('Independent confirmed work');expect(JSON.parse(commands[1]).expectedRevision).toBe(13);expect(puts).toHaveLength(0);
});
it('does not overwrite a changed same-plan baseline when ending an uncertain original check',async()=>{
 await render();await edit('Synthetic retained planning');mode='lost-before';await tap('Save draft');canonical={...canonical,eventPlans:[{...canonical.eventPlans[0],notes:'Newer saved note'}]};revision++;await tap('Check saved brief');await tap('Keep draft; end original check');mode='normal';await tap('Save draft');
 expect(text()).toContain('Event plan changed');expect(intention().props.value).toBe('Synthetic retained planning');expect(canonical.eventPlans[0].notes).toBe('Newer saved note');expect(commands).toHaveLength(1);expect(puts).toHaveLength(0);
});
it('never restores another account’s fields or original write',async()=>{
 await render();await edit('Synthetic private draft');mode='lost-before';await tap('Save draft');await unmount();mocks.userId='synthetic-other';await render();expect(intention().props.value).not.toBe('Synthetic private draft');expect(button('Check saved brief')).toBeUndefined();expect(commands).toHaveLength(1);
});
it('clears the earlier account’s unsaved editor when identity changes in the same mounted Builder',async()=>{
 await render();await edit('Synthetic earlier account fields');mode='lost-before';await tap('Save draft');mocks.userId='synthetic-other';await act(async()=>renderer!.update(<EventBuilder/>));expect(intention().props.value).not.toBe('Synthetic earlier account fields');expect(button('Check saved brief')).toBeUndefined();expect(commands).toHaveLength(1);
});
it('also clears an unsaved standalone Standard when the account changes without remounting',async()=>{
 mocks.query=new URLSearchParams('create=activity-standard&sourceEvent='+sourceEvent.id);await render();await edit('Synthetic earlier standalone fields');mode='lost-before';await tap('Create activity standard');mocks.userId='synthetic-other';await act(async()=>renderer!.update(<EventBuilder/>));expect(intention().props.value).not.toBe('Synthetic earlier standalone fields');expect(button('Check saved brief')).toBeUndefined();expect(puts).toHaveLength(0);
});
it('keeps an unavailable confirmation uncertain and never replays a write from a failed read',async()=>{
 await render();await edit('Synthetic uncertain planning');mode='lost-before';await tap('Save draft');mocks.runtime.readToolsConfirmed.mockRejectedValueOnce(Error('Synthetic saved-only read unavailable'));await tap('Retry original Builder save');expect(intention().props.value).toBe('Synthetic uncertain planning');expect(text()).toContain('Checking whether it saved');expect(puts).toHaveLength(0);expect(commands).toHaveLength(1);
});
it('retains all input on a definitive validation rejection and permits a corrected deliberate save',async()=>{
 await render();await edit('Synthetic editable rejection');mode='rejected';await tap('Save draft');expect(text()).toContain('Not saved.');expect(button('Save draft')!.props.disabled).toBe(false);expect(intention().props.value).toBe('Synthetic editable rejection');mode='normal';await tap('Save draft');expect(text()).toContain('Event plan saved to shared state');
});
it('blocks duplicate taps synchronously while a slow save is pending',async()=>{
 let release!:(plan:EventPlan)=>void;mocks.runtime.saveEventPlanConfirmed.mockImplementationOnce(async(_plan:EventPlan)=>new Promise(resolve=>{release=resolve}));await render();await edit('Synthetic slow plan');await act(async()=>{button('Save draft')!.props.onClick();button('Save draft')!.props.onClick()});expect(mocks.runtime.saveEventPlanConfirmed).toHaveBeenCalledTimes(1);expect(text()).toContain('Saving…');await act(async()=>release({...canonical.eventPlans[0],intention:'Synthetic slow plan'}));expect(text()).toContain('Event plan saved to shared state');
});

let frames:Array<()=>void>=[];const timed=()=>{teamExperience.reset();teamExperience.configure(true,'SYNTHETIC_MOBILE');frames=[];vi.stubGlobal('document',{visibilityState:'visible'});vi.stubGlobal('requestAnimationFrame',(f:()=>void)=>{frames.push(f);return frames.length})};const paint=async()=>act(async()=>{frames.splice(0).forEach(f=>f());frames.splice(0).forEach(f=>f())});const timings=(metric:string)=>teamExperience.snapshot().samples.filter(s=>s.metric===metric);afterEach(()=>teamExperience.reset());
it('keeps Builder SAVE timing on the original tap through same-body retry and exact confirmed values',async()=>{timed();await render();await edit('Synthetic timed planning');mode='lost-before';await tap('Save draft');await paint();expect(timings('SAVE')).toMatchObject([{outcome:'UNCONFIRMED'}]);await tap('Retry original Builder save');await paint();expect(timings('SAVE')).toMatchObject([{outcome:'CONFIRMED',confirmation:'AFTER_CHECKING'}]);expect(puts).toEqual([commands[0]]);expect(timings('REOPEN')).toEqual([])});
it('times a restored Builder REOPEN only on exact read-only original proof, keeping the earlier SAVE uncertain',async()=>{timed();await render();await edit('Synthetic saved Builder');mode='lost-after';await tap('Save draft');await paint();await unmount();await render();await paint();expect(timings('REOPEN')).toEqual([]);await tap('Check saved brief');await paint();expect(timings('REOPEN')).toMatchObject([{outcome:'CONFIRMED'}]);expect(timings('SAVE')).toMatchObject([{outcome:'UNCONFIRMED'}]);expect(commands).toHaveLength(1);expect(puts).toHaveLength(0);expect(JSON.stringify(teamExperience.snapshot().samples)).not.toContain('Synthetic saved Builder')});
it('never calls a fenced old Builder command saved and does not backfill a retry as prior durability',async()=>{timed();await render();await edit('Synthetic unsaved Builder');mode='lost-before';await tap('Save draft');await paint();await unmount();await render();await tap('Check saved brief');await paint();expect(timings('REOPEN')).toMatchObject([{outcome:'UNCONFIRMED'}]);await tap('Retry original Builder save');await paint();expect(timings('REOPEN')).toMatchObject([{outcome:'UNAVAILABLE'}]);expect(timings('SAVE')).toMatchObject([{outcome:'UNCONFIRMED'}]);expect(puts).toEqual([commands[0]])});

it('opens a clean old tab on the newest plan, then combines recovered disjoint edits without writing',async()=>{
 await render();await unmount();
 canonical={...canonical,eventPlans:[{...canonical.eventPlans[0],intention:'Latest shared intent'}]};revision++;mocks.runtime.state=canonical;
 await render();expect(intention().props.value).toBe('Latest shared intent');expect(button('Review latest plan')).toBeUndefined();
 await edit('Retained intention');await unmount();
 canonical={...canonical,eventPlans:[{...canonical.eventPlans[0],notes:'Another editor’s notes'}]};revision++;
 mocks.runtime.state={...canonical,eventPlans:[]};mocks.runtime.sync.status='LOADING';await render();
 mocks.runtime.state=canonical;mocks.runtime.sync.status='SYNCED';await act(async()=>renderer!.update(<EventBuilder/>));
 expect(intention().props.value).toBe('Retained intention');await tap('Review latest plan');
 expect(text()).toContain('Saved changes combined');expect(commands).toHaveLength(0);
 await unmount();await render();expect(intention().props.value).toBe('Retained intention');await tap('Save draft');
 expect(canonical.eventPlans[0]).toMatchObject({intention:'Retained intention',notes:'Another editor’s notes'});expect(commands).toHaveLength(1);
});

it.each(['Keep mine','Use saved'])('requires a choice for overlapping edits and another explicit save after %s',async choice=>{
 await render();await edit('My intention');
 canonical={...canonical,eventPlans:[{...canonical.eventPlans[0],intention:'Latest intention'}]};revision++;
 await tap('Save draft');await tap('Review latest plan');
 expect(button('Save draft')!.props.disabled).toBe(true);expect(button('Apply choices')!.props.disabled).toBe(true);
 expect(text()).toContain('Latest intention');await tap(choice);await tap('Apply choices');
 const selected=choice==='Keep mine'?'My intention':'Latest intention';
 expect(intention().props.value).toBe(selected);expect(commands).toHaveLength(0);expect(canonical.eventPlans[0].intention).toBe('Latest intention');
 await tap('Save draft');expect(commands).toHaveLength(1);expect(canonical.eventPlans[0].intention).toBe(selected);
});

it('does not drop newer typing or silently save when another change lands during review',async()=>{
 await render();await edit('My pending intention');
 canonical={...canonical,eventPlans:[{...canonical.eventPlans[0],intention:'Another editor'}]};revision++;
 await tap('Save draft');await tap('Review latest plan');await tap('Use saved');await edit('Later typing');await tap('Apply choices');
 expect(intention().props.value).toBe('Later typing');expect(text()).toContain('draft changed during review');
 await tap('Review latest plan');await tap('Keep mine');await tap('Apply choices');
 canonical={...canonical,eventPlans:[{...canonical.eventPlans[0],notes:'Just saved'}]};revision++;
 await tap('Save draft');expect(text()).toContain('Event plan changed');expect(commands).toHaveLength(0);expect(intention().props.value).toBe('Later typing');
});

it('checks a rejected revision before allowing review and never repeats the failed PUT',async()=>{
 await render();await edit('Local change');
 mocks.runtime.saveEventPlanConfirmed.mockImplementationOnce(async(plan:EventPlan,_expected:EventPlan,_publish:boolean,prepared:(command:PreparedSharedWrite)=>void)=>{
  const body=toolsWriteBody(canonical,{...canonical,eventPlans:[plan]},revision);prepared({body,expectedRevision:revision});
  canonical={...canonical,eventPlans:[{...canonical.eventPlans[0],notes:'Shared update'}]};revision++;throw new RejectedSharedWrite('Changed on another device',true);
 });
 await tap('Save draft');expect(button('Check saved brief')).toBeUndefined();expect(mocks.runtime.readToolsConfirmed).toHaveBeenCalledTimes(1);
 await tap('Review latest plan');expect(puts).toHaveLength(0);expect(commands).toHaveLength(0);await tap('Save draft');
 expect(canonical.eventPlans[0]).toMatchObject({notes:'Shared update',intention:'Local change'});expect(commands).toHaveLength(1);
});

it('keeps an uncertain conflict locked until a higher saved revision actually fences the original write',async()=>{
 await render();await edit('Unconfirmed change');
 mocks.runtime.saveEventPlanConfirmed.mockImplementationOnce(async(plan:EventPlan,_expected:EventPlan,_publish:boolean,prepared:(command:PreparedSharedWrite)=>void)=>{
  prepared({body:toolsWriteBody(canonical,{...canonical,eventPlans:[plan]},revision),expectedRevision:revision});
  throw new RejectedSharedWrite('Changed on another device',true);
 });
 await tap('Save draft');
 expect(button('Review latest plan')).toBeUndefined();expect(button('Save draft')!.props.disabled).toBe(true);
 await tap('Check saved brief');expect(button('Keep draft; end original check')).toBeUndefined();
 revision++;await tap('Check saved brief');expect(text()).toContain('original command cannot commit later');
 await tap('Keep draft; end original check');expect(button('Save draft')!.props.disabled).toBe(false);
 expect(intention().props.value).toBe('Unconfirmed change');expect(puts).toHaveLength(0);expect(commands).toHaveLength(0);
});

it('edits a dated weekly revision, recovering and saving only the original Standard clock changes',async()=>{
 canonical=recurrenceState();mocks.runtime.state=canonical;
 const published=canonical.standards[0],definition=published.activityDefinition!;
 definition.successMeasures=[];
 definition.departmentWork=[
  {id:'check',task:'Set up',department:'Bar',phase:'BEFORE',stage:'flight',scheduledAt:'2026-11-18T19:30',status:'OPEN'},
  {id:'host',task:'Host',department:'Activities',phase:'DURING',stage:'live',scheduledAt:'2026-11-18T20:00',status:'OPEN'},
  {id:'sing',task:'Sing',department:'Activities',phase:'DURING',stage:'live',scheduledAt:'2026-11-25T21:00',status:'OPEN'},
  {id:'review',task:'Review',department:'Bar',phase:'AFTER',stage:'after',scheduledAt:'2026-11-26T09:00',status:'OPEN'},
 ];
 const series={...recurrenceSeries(),weekday:3,startDate:'2026-11-18'};
 canonical.activityRecurrenceSeries=[series];
 canonical.calendarEvents=['2026-12-30','2027-01-06'].map(date=>recurringEventFromStandard(series,date,published));
 canonical.eventPlans=canonical.calendarEvents.map(event=>recurringPlanFromStandard(event.id,published));
 canonical.standards.push({...structuredClone(published),id:'revision',version:4,status:'DRAFT'});
 const original=structuredClone(canonical);
 const fields=()=>renderer!.root.findAllByProps({'data-review-field':'timing'});
 const times=()=>fields().map(field=>field.props.value);
 mocks.query=new URLSearchParams('event='+canonical.calendarEvents[0].id);
 await render();
 const dates=['2026-12-30T19:30','2026-12-30T20:00','2026-12-30T21:00','2026-12-31T09:00'];
 expect(times()).toEqual(dates);
 await tap('Save standard draft');
 const unchanged=canonical.standards.find(row=>row.id==='revision')!.activityDefinition!.departmentWork;
 expect(unchanged.map(row=>[row.id,row.scheduledAt])).toEqual(definition.departmentWork.map(row=>[row.id,row.scheduledAt]));
 await act(async()=>renderer!.root.findAllByProps({'data-review-field':'stage'})[0].props.onChange({target:{value:'prep'}}));
 expect(times()).toEqual(dates);
 await act(async()=>renderer!.root.findAllByProps({'aria-label':'Phase'})[0].props.onChange({target:{value:'DURING'}}));
 expect(times()).toEqual(dates);
 dates[2]='2026-12-30T21:20';
 await act(async()=>fields()[2].props.onChange({target:{value:dates[2]}}));
 await unmount();await render();
 expect(times()).toEqual(dates);
 mode='lost-before';await tap('Save standard draft');
 await unmount();await render();
 expect(times()).toEqual(dates);
 await tap('Retry original Builder save');
 const work=canonical.standards.find(row=>row.id==='revision')!.activityDefinition!.departmentWork;
 expect(work[0]).toMatchObject({phase:'DURING',stage:'prep'});
 expect(work.map(row=>row.scheduledAt)).toEqual(['2026-11-18T19:30','2026-11-18T20:00','2026-11-25T21:20','2026-11-26T09:00']);
 expect(canonical.eventPlans).toEqual(original.eventPlans);
 expect(canonical.calendarEvents).toEqual(original.calendarEvents);
 expect(canonical.standards[0]).toEqual(original.standards[0]);
 await unmount();
 mocks.query=new URLSearchParams('event='+canonical.calendarEvents[1].id);
 await render();
 expect(times()).toEqual(['2027-01-06T19:30','2027-01-06T20:00','2027-01-06T21:20','2027-01-07T09:00']);
});

it.each(['attribution','conflict','duplicate','different revision'])('protects a recovered optimistic Standard clone on save: %s',async change=>{
 canonical=recurrenceState();mocks.runtime.state=canonical;
 const published=canonical.standards[0],series=recurrenceSeries();
 const event=recurringEventFromStandard(series,series.startDate,published);
 canonical.calendarEvents=[event];canonical.activityRecurrenceSeries=[series];
 canonical.eventPlans=[recurringPlanFromStandard(event.id,published)];
 const draft:StandardTemplateDefinition={...structuredClone(published),id:'draft',status:'DRAFT',version:published.version+1};
 canonical.standards.push(draft);
 mocks.query=new URLSearchParams('event='+event.id);
 await render();await edit('My draft intention');await unmount();
 const current=structuredClone(draft);
 current.humanAttribution={created:{actorUserId:'synthetic-owner',actorName:'Synthetic Owner',actorUserCode:'01',actorRole:'Owner'}};
 if(change==='conflict')current.activityDefinition!.notes='Another saved edit';
 canonical.standards=[published,current];
 if(change==='duplicate')canonical.standards.push(structuredClone(current));
 if(change==='different revision')canonical.standards.push({...current,id:'newer',version:current.version+1});
 const before=structuredClone(canonical);
 await render();expect(intention().props.value).toBe('My draft intention');
 await tap('Save standard draft');
 if(change==='attribution'){
  expect(commands).toHaveLength(1);
  expect(canonical.standards.find(row=>row.id==='draft')).toMatchObject({humanAttribution:current.humanAttribution,activityDefinition:{intention:'My draft intention'}});
  expect(text()).toContain('Canonical saved values confirmed.');
 }else{
  expect(commands).toHaveLength(0);expect(puts).toHaveLength(0);
  expect(canonical).toEqual(before);
  expect(intention().props.value).toBe('My draft intention');
  expect(text()).toContain('Activity Standard changed');
 }
});

it('opens a newer weekly revision over an untouched tab, retaining genuinely unsaved local work',async()=>{
 canonical=recurrenceState();mocks.runtime.state=canonical;
 const published=canonical.standards[0],series=recurrenceSeries();
 const event=recurringEventFromStandard(series,series.startDate,published);
 canonical.calendarEvents=[event];canonical.activityRecurrenceSeries=[series];
 canonical.eventPlans=[recurringPlanFromStandard(event.id,published)];
 mocks.query=new URLSearchParams('event='+event.id);
 await render();await unmount();
 const draft:StandardTemplateDefinition={...structuredClone(published),id:'later',status:'DRAFT',version:published.version+1};
 draft.activityDefinition!.intention='Newer shared draft';
 canonical.standards.push(draft);
 await render();
 expect(intention().props.value).toBe('Newer shared draft');
 expect(text()).not.toContain('Recovered your Builder fields');
 await unmount();
 const later=structuredClone(draft);
 later.activityDefinition!.intention='Another shared edit';
 canonical.standards[1]=later;
 await render();
 expect(intention().props.value).toBe('Another shared edit');
 await edit('Unsubmitted local change');await unmount();
 const latest=structuredClone(later);
 latest.activityDefinition!.intention='Shared edit after mine';
 canonical.standards[1]=latest;
 await render();
 expect(intention().props.value).toBe('Unsubmitted local change');
 expect(text()).toContain('Recovered your Builder fields');
 expect(commands).toHaveLength(0);
});
