import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {rolePermissions,type AccessProfile} from '@/config/access/permissions';
const session=vi.hoisted(()=>({user:{id:'account-a',role:'Bar',displayName:'Fixture'},profile:null as AccessProfile|null,verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>session}));
vi.mock('next/link',()=>({default:({children,prefetch,...props}:any)=><a {...props}>{children}</a>}));
import ContextualHandover,{HandoverContextCard} from '@/components/ContextualHandover';
import PersonalHandover from '@/components/PersonalHandover';
import HandoverWork from '@/components/HandoverWork';
import HandoverPage from '@/app/operations/handover/page';
import {useHandoverRead} from '@/lib/use-handover-read';
import {isHandoverSummary,type HandoverContext,type HandoverSummary} from '@/domain/handover-context';
const summary=(context:HandoverContext='personal',count=1):HandoverSummary=>({context,current:count,pending:count,incoming:count,outgoing:0,owned:0,readiness:'INCOMPLETE',coverage:'Available saved projection; source coverage remains incomplete.',personBound:true});
const response=(count=1)=>({ok:true,context:'personal',summary:summary('personal',count),items:count?[{id:'REQ-SYNTHETIC',priority:'HIGH',status:'OPEN',relation:'INCOMING',createdAt:'2026-11-24T23:55:00Z',deadline:'2026-11-26T00:00:00Z',requestedAt:'2026-11-25T05:55:00Z',receivedAt:'2026-11-24T23:55:00Z',acceptedAt:null,canAcceptTransfer:true,canonicalHref:null}]:[]});
const deferred=()=>{let resolve!:(r:Response)=>void;const promise=new Promise<Response>(r=>{resolve=r});return{promise,resolve}};
let renderer:ReactTestRenderer|undefined,current:ReturnType<typeof useHandoverRead<{ok:true;summary:HandoverSummary}>>;
const valid=(value:unknown):value is {ok:true;summary:HandoverSummary}=>Boolean(value&&typeof value==='object'&&'ok'in value&&value.ok===true&&'summary'in value&&isHandoverSummary(value.summary));
function Probe({context='personal'}:{context?:HandoverContext}){current=useHandoverRead(context,true,valid);return null;}
const mount=async(element:React.ReactElement)=>{await act(async()=>{renderer=create(element);});};
const update=async(element:React.ReactElement)=>{await act(async()=>{renderer!.update(element);});};
const text=()=>JSON.stringify(renderer!.toJSON());
beforeEach(()=>{vi.useFakeTimers();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval,clearInterval,location:{href:'https://fixture.test/operations/handover?context=front-desk&from=front-desk'}});session.user={id:'account-a',role:'Bar',displayName:'Fixture'};session.profile={id:'synthetic',mode:'USER',label:'Fixture',permissions:rolePermissions.Bar,properties:['8335835769864192']};session.verification='AUTHENTICATED';});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.useRealTimers();vi.unstubAllGlobals();});
it('uses the personal endpoint for default Reception rather than requesting a forbidden team queue',async()=>{session.user.role='Reception';session.profile!.permissions=rolePermissions.Reception;const fetch=vi.fn(async(_url:string,_init?:RequestInit)=>Response.json({ok:true,summary:summary()}));vi.stubGlobal('fetch',fetch);await mount(<ContextualHandover context="front-desk"/>);expect(fetch.mock.calls[0][0]).toBe('/api/handover?context=personal&summary=1');expect(text()).toContain('Your handover');expect(text()).not.toContain('HOUSE-WIDE CONTINUITY');expect(renderer!.root.findByType('a').props.href).toBe('/operations/staff-overview/handover');});
it.each(['house','front-desk'] as const)('retains full %s context for existing queue-authorized accounts',async context=>{session.profile!.permissions='ALL';const fetch=vi.fn(async(_url:string,_init?:RequestInit)=>Response.json({ok:true,summary:summary(context,3)}));vi.stubGlobal('fetch',fetch);await mount(<ContextualHandover context={context}/>);expect(fetch.mock.calls[0][0]).toBe(`/api/handover?context=${context}&summary=1`);expect(text()).toContain('3');});
it('drops a failed saved read instead of showing zero completed/current work',async()=>{const fetch=vi.fn(async(_url:string,_init?:RequestInit)=>Response.json({ok:true,summary:summary()}));vi.stubGlobal('fetch',fetch);await mount(<Probe/>);expect(current.data?.summary.current).toBe(1);fetch.mockResolvedValue(Response.json({ok:false},{status:503}));await act(async()=>current.refresh());expect(current.data).toBeNull();expect(current.error).toContain('could not be established');});
it('rejects a different-context response',async()=>{vi.stubGlobal('fetch',vi.fn(async(_url:string,_init?:RequestInit)=>Response.json({ok:true,summary:summary('house',12)})));await mount(<Probe/>);expect(current.data).toBeNull();expect(current.error).toContain('could not be established');});
it.each(['user','permission','property','verification','context'] as const)('prevents a delayed prior %s response from restoring old coverage',async kind=>{const old=deferred();vi.stubGlobal('fetch',vi.fn(()=>old.promise));await mount(<Probe/>);let context:HandoverContext='personal';if(kind==='user')session.user.id='account-b';if(kind==='permission')session.profile!.permissions=[];if(kind==='property')session.profile!.properties=['OTHER'];if(kind==='verification')session.verification='VERIFICATION_UNAVAILABLE';if(kind==='context')context='house';await update(<Probe context={context}/>);await act(async()=>old.resolve(Response.json({ok:true,summary:summary('personal',99)})));expect(current.data).toBeNull();});
it('rejects old A response after an A→B→A transition even if transport ignores abort',async()=>{const old=deferred(),latest=deferred(),fetch=vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(new Promise(()=>{})).mockReturnValueOnce(latest.promise);vi.stubGlobal('fetch',fetch);await mount(<Probe/>);session.user.id='account-b';await update(<Probe/>);session.user.id='account-a';await update(<Probe/>);await act(async()=>latest.resolve(Response.json({ok:true,summary:summary('personal',2)})));expect(current.data!.summary.current).toBe(2);await act(async()=>old.resolve(Response.json({ok:true,summary:summary('personal',99)})));expect(current.data!.summary.current).toBe(2);});
it('does not reuse a completed A result while a fresh A read is pending after an A→B→A transition',async()=>{const fetch=vi.fn().mockResolvedValueOnce(Response.json({ok:true,summary:summary('personal',99)})).mockReturnValue(new Promise(()=>{}));vi.stubGlobal('fetch',fetch);await mount(<Probe/>);expect(current.data!.summary.current).toBe(99);session.user.id='account-b';await update(<Probe/>);session.user.id='account-a';await update(<Probe/>);expect(current.data).toBeNull();});
it('redacts malformed-response errors instead of displaying server body fragments',async()=>{vi.stubGlobal('fetch',vi.fn(async(_url:string,_init?:RequestInit)=>new Response('PRIVATE RESPONSE',{headers:{'content-type':'text/html'}})));await mount(<Probe/>);expect(current.data).toBeNull();expect(current.error).not.toContain('PRIVATE');});
it('keeps unavailable and partial/verified-empty coverage distinct with ordinary links and controls',()=>{let html=renderToStaticMarkup(<HandoverContextCard context="personal" data={null} error="Person binding unavailable" onRefresh={()=>{}}/>);expect(html).toContain('—');expect(html).toContain('Person binding unavailable');html=renderToStaticMarkup(<HandoverContextCard context="personal" data={summary('personal',0)} onRefresh={()=>{}}/>);expect(html).toContain('Partial coverage');expect(html).toContain('Refresh saved view');expect(html).not.toContain('all clear');});
it('reopens the same incoming item with original clocks and accepts only through the existing explicit action',async()=>{let accepted=false;const fetch=vi.fn(async(_url:string,init?:RequestInit)=>{if(init?.method==='PATCH'){accepted=true;return Response.json({ok:true});}return Response.json(accepted?response(0):response());});vi.stubGlobal('fetch',fetch);await mount(<PersonalHandover/>);expect(text()).toContain('Requirement awaiting your acceptance');expect(text()).toContain('Detailed Requirement access remains restricted');expect(renderer!.root.findAllByType('a')).toHaveLength(0);expect(text()).not.toContain('Staff overview');const button=renderer!.root.findAllByType('button').find(b=>b.props.children==='Accept ownership')!;await act(async()=>{button.props.onClick();button.props.onClick();});expect(fetch.mock.calls.filter(([,init])=>init?.method==='PATCH')).toHaveLength(1);expect(fetch.mock.calls.find(([,init])=>init?.method==='PATCH')).toEqual(['/api/requirements/REQ-SYNTHETIC',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({type:'ACCEPT_TRANSFER',note:'Accepted from Handover'})}]);expect(text()).toContain('Ownership accepted.');await act(async()=>renderer!.unmount());renderer=undefined;await mount(<PersonalHandover/>);expect(text()).not.toContain('Requirement awaiting your acceptance');});
it('never confirms or automatically repeats an ambiguous acceptance',async()=>{const fetch=vi.fn(async(_url:string,init?:RequestInit)=>{if(init?.method==='PATCH')throw Error('lost response');return Response.json(response());});vi.stubGlobal('fetch',fetch);await mount(<PersonalHandover/>);await act(async()=>renderer!.root.findAllByType('button').find(b=>b.props.children==='Accept ownership')!.props.onClick());expect(text()).toContain('could not be confirmed');expect(text()).not.toContain('Ownership accepted.');await act(async()=>{await vi.advanceTimersByTimeAsync(60_000);});expect(fetch.mock.calls.filter(([,init])=>init?.method==='PATCH')).toHaveLength(1);});
it('loads the authorized team context on a direct link, preserves canonical details and a permission-gated back link without writing',async()=>{session.profile!.permissions='ALL';const fetch=vi.fn(async(_url:string,_init?:RequestInit)=>Response.json({ok:true,context:'front-desk',currentPerson:{id:'person-a'},canManage:false,people:[],operatingMode:'LIVE',readiness:'COMPLETE',readinessIssueCount:0,coverage:'Saved current projection only.',rows:[{requirement:{id:'same-id',observation:'Authorized task detail',requiredOutcome:'Original outcome',source:'SYSTEM',ownerFunction:'Front Desk',priority:'HIGH',status:'OPEN',createdAt:'2026-11-24T23:00:00Z',assignedPersonId:'person-a'},canonicalHref:'/operations/requirements/same-id',ownerName:'Current owner',transfer:null,control:null,canAcceptTransfer:false,clocks:{currentDeadline:'2026-11-26T00:00:00Z'}}]}));vi.stubGlobal('fetch',fetch);await mount(<HandoverPage/>);expect(fetch.mock.calls[0][0]).toBe('/api/handover?context=front-desk');expect(text()).toContain('Authorized task detail');expect(renderer!.root.findAllByType('a').map(a=>a.props.href)).toContain('/app');expect(renderer!.root.findAllByType('a').map(a=>a.props.href)).toContain('/operations/requirements/same-id');expect(fetch.mock.calls.every(([,init])=>!init?.method)).toBe(true);});
it('preserves the original full-queue deep link and rejects a caller-controlled return destination',async()=>{session.profile!.permissions='ALL';window.location.href='https://fixture.test/operations/handover?from=https://untrusted.test';const fetch=vi.fn(async(_url:string,_init?:RequestInit)=>Response.json({ok:true,context:'house',currentPerson:null,canManage:false,people:[],operatingMode:'LIVE',readiness:'INCOMPLETE',readinessIssueCount:0,coverage:'Source coverage remains incomplete.',rows:[]}));vi.stubGlobal('fetch',fetch);await mount(<HandoverPage/>);expect(fetch.mock.calls[0][0]).toBe('/api/handover?context=house');expect(renderer!.root.findAllByType('a').every(a=>!a.props.href.includes('untrusted'))).toBe(true);expect(text()).toContain('Source coverage or policies remain incomplete.');});

it('resumes the authorized Handover read once and cancels it on navigation',async()=>{
  session.profile!.permissions='ALL';
  const tab=Object.assign(new EventTarget(),{visibilityState:'hidden'});
  vi.stubGlobal('document',tab);
  const pending=deferred();
  const fetch=vi.fn((_url:string,_options:RequestInit)=>pending.promise);
  vi.stubGlobal('fetch',fetch);
  await mount(<HandoverPage/>);
  await act(async()=>{await vi.advanceTimersByTimeAsync(60_000);});
  expect(fetch).not.toHaveBeenCalled();
  tab.visibilityState='visible';
  tab.dispatchEvent(new Event('visibilitychange'));
  await act(async()=>{await vi.advanceTimersByTimeAsync(30_000);});
  expect(fetch).toHaveBeenCalledTimes(1);
  const signal=fetch.mock.calls[0][1].signal;
  await act(async()=>renderer!.unmount());renderer=undefined;
  expect(signal?.aborted).toBe(true);
  pending.resolve(Response.json({ok:false}));
});

it('keeps compact handover counts, source uncertainty and incoming action outside quiet details',()=>{
 const html=renderToStaticMarkup(<HandoverContextCard compact context="front-desk" data={{...summary('front-desk',11),pending:0,incoming:2}} onRefresh={()=>{}}/>);
 const beforeDetails=html.split('<details')[0];expect(beforeDetails).toContain('11');expect(beforeDetails).toContain('transfers awaiting acceptance');expect(beforeDetails).toContain('2 handovers');expect(beforeDetails).toContain('Review handover');expect(beforeDetails).toContain('Partial coverage');expect(html).toContain('Handover details and saved source');expect(html).toContain('Refresh saved view');
});

it('House carry-forward count matches only its cards and keeps policy guidance subordinate to current work',async()=>{
 session.profile!.permissions='ALL';window.location.href='https://fixture.test/operations/handover?context=house&from=house';
 const requirement=(id:string,assignedPersonId?:string)=>({id,observation:'Saved '+id,requiredOutcome:'Retain the original next action',source:'HANDOVER',ownerFunction:'Front Desk',priority:'HIGH',status:'OPEN',createdAt:'2026-12-03T17:00:00Z',assignedPersonId,policy:{}});
 const rows=[{requirement:requirement('owned','person-a')},{requirement:requirement('carry-a')},{requirement:requirement('carry-b')}].map(row=>({...row,canonicalHref:'/operations/requirements/'+row.requirement.id,ownerName:'Synthetic owner',transfer:null,control:null,canAcceptTransfer:false,clocks:{}}));
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:true,context:'house',currentPerson:{id:'person-a'},canManage:false,people:[],operatingMode:'LIVE',readiness:'INCOMPLETE',readinessIssueCount:1,coverage:'Saved current work; partial source.',rows})));
 await mount(<HandoverPage/>);const carry=renderer!.root.findAllByType('section').find(section=>section.findAllByType('h3').some(h=>h.props.children==='House carry-forward'))!;
 expect(carry.findAllByType('span').map(node=>node.props.children)).toContain('2 RETAINED REQUIREMENTS');expect(text()).not.toContain('3 RETAINED REQUIREMENTS');expect(text()).toContain('Coverage incomplete · available handoff work is shown.');
 expect(renderer!.root.findAllByType('summary').map(node=>node.props.children)).toContain('Coverage and continuity details');expect(renderer!.root.findAllByType('h3').some(node=>node.props.children==='Continuity rule')).toBe(false);
});
it('places each handover in one queue and flags only confirmed past deadlines',async()=>{
 session.profile!.permissions='ALL';
 window.location.href='https://fixture.test/operations/handover?context=house';
 const row=(id:string,assignedPersonId:string,nextPersonId?:string)=>({
  requirement:{id,observation:id,requiredOutcome:'Review',source:'HANDOVER',ownerFunction:'Bar',priority:'HIGH',status:'OPEN',assignedPersonId,policy:id==='team'?{deadlineIssue:'unknown'}:{}},
  canonicalHref:'/operations/requirements/'+id,ownerName:'Test',control:null,
  transfer:nextPersonId?{pending:true,nextPersonId,nextPersonName:'Test'}:null,
  clocks:{currentDeadline:'2001-01-01T10:00:00Z'},canAcceptTransfer:nextPersonId==='a'
 });
 const rows=[row('incoming','b','a'),row('pending','a','b'),row('mine','a'),row('team','b')];
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:true,context:'house',currentPerson:{id:'a'},canManage:false,people:[],operatingMode:'LIVE',readiness:'INCOMPLETE',rows})));
 await mount(<HandoverPage/>);
 for(const id of ['incoming','pending','mine','team']){
  const section=renderer!.root.findByProps({id});
  expect(section.findAllByType('article')).toHaveLength(1);
  expect(section.findByType('a').props.href).toBe('/operations/requirements/'+id);
  expect(section.findAllByType('button')).toHaveLength(id==='incoming'?1:0);
  expect(section.findAllByType('span').some(n=>n.children.includes('Overdue'))).toBe(id!=='team');
 }
});
it('keeps past reminders out of the default list and makes their original record accessible on demand',async()=>{
 const item={key:'repair',title:'Replace the switch',source:'Requirement',department:'Maintenance',priority:'NORMAL',status:'OPEN',
  views:['house'],owner:'Unassigned',period:'Current',age:120,history:[],actions:[],requirementId:'switch'};
 const reminder={...item,key:'target',title:'Bar target · 2026-11-24',department:'Bar',period:'Past reminders',overdue:true,
  due:'2026-11-25T05:59:59Z',requirementId:'target',href:'/operations/requirements/target'};
 const board={rows:[item,reminder],views:['house'],issues:[],recipients:[],team:[],bound:true};
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:true,board})));
 await mount(<HandoverWork initial="house" transferTargets={new Set(['switch'])}/>);
 const shown=()=>renderer!.root.findAllByType('details').map(row=>row.props['data-key']);
 const period=(name:string)=>renderer!.root.findAllByType('button').find(btn=>btn.children[0]===name);
 expect(shown()).toEqual(['repair']);
 expect(period('Current')?.children.join('')).toBe('Current · 1');
 expect(period('Past events')).toBeUndefined();
 expect(period('Transfer details')).toBeDefined();
 await act(async()=>period('Past reminders')!.props.onClick());
 expect(shown()).toEqual(['target']);
 expect(text()).not.toContain('Overdue · ');
 expect(renderer!.root.findByType('a').props.href).toBe(reminder.href);
 expect(period('Transfer details')).toBeUndefined();
});

it('resets stale filters on staff changes and counts the selected period across people and views',async()=>{
 const base={department:'Front Desk',source:'Event',priority:'NORMAL',status:'OPEN',period:'Current',age:10,history:[],actions:[],views:['house','team']};
 const rows=[{...base,key:'repair',title:'Replace the switch',owner:'Alice',reports:['a'],source:'Maintenance'},
  {...base,key:'opening',title:'Confirm the briefing',owner:'Bob',reports:['b']},
  {...base,key:'prep',title:'Prepare the bar',period:'Upcoming',owner:'Bob',reports:['b']},
  {...base,key:'music',title:'Set up the speakers',period:'Upcoming',owner:'Bob',reports:['b']}];
 const board={rows,views:['house','team'],issues:[],recipients:[],team:[{id:'a',name:'Alice'},{id:'b',name:'Bob'}],bound:true};
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:true,board})));
 await mount(<HandoverWork initial="team"/>);
 const btn=(name:string)=>renderer!.root.findAllByType('button').find(b=>b.children[0]===name)!;
 const click=async(name:string)=>{await act(async()=>{btn(name).props.onClick()})};
 const shown=()=>renderer!.root.findAllByType('details').map(row=>row.props['data-key']);
 const filter=()=>renderer!.root.findByProps({'aria-label':'Filter work'});
 await click('Alice');
 await act(async()=>{filter().props.onChange({target:{value:'Maintenance'}})});
 await click('Bob');
 expect(filter().props.value).toBe('All');
 expect(shown()).toEqual(['opening']);
 await click('Upcoming');
 expect(shown()).toEqual(['prep','music']);
 expect(btn('Alice').children.join('')).toBe('Alice · 0');
 expect(btn('Bob').children.join('')).toBe('Bob · 2');
 expect(btn('My team').findByType('b').children).toEqual(['2']);
 await click('House');
 expect(btn('Upcoming').props['aria-pressed']).toBe(true);
 expect(shown()).toEqual(['prep','music']);
});
