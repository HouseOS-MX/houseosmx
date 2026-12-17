import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {AccessGate,type SessionUser} from '@/components/AccessGate';
import {StaffOverviewRoute} from '@/components/StaffOverviewRoute';
import {StaffOverviewPage} from '@/components/StaffOverview';
import {clearClientSecurity} from '@/lib/client-security-context';
import {rolePermissions,positions,type AccessProfile,type Position} from '@/config/access/permissions';
import {expandPermissionCompatibility} from '@/config/access/permission-compat';
import {staffOverviewAccess,type StaffOverview,STAFF_OVERVIEW_PROPERTY} from '@/domain/staff-overview';
const fixture=vi.hoisted(()=>({path:'/operations/staff-overview'}));
vi.mock('next/navigation',()=>({usePathname:()=>fixture.path,useRouter:()=>({push:vi.fn(),prefetch:vi.fn()})}));
vi.mock('next/link',()=>({default:({children,prefetch,...props}:React.ComponentProps<'a'>&{prefetch?:boolean})=>React.createElement('a',props,children)}));
let view:ReactTestRenderer|undefined,role:Position,user:SessionUser,profile:AccessProfile,signedOut:boolean,status:number,held:boolean;
let network:Array<{url:string;method:string}>,pending:Array<(r:Response)=>void>,standardMounts:number;
let payloadOverride:(v:StaffOverview)=>StaffOverview,weatherStatus:number;
let progressiveResponse:Response|null;
const text=()=>JSON.stringify(view?.toJSON());
const setRole=(next:Position)=>{role=next;user={id:'synthetic-'+next,userCode:'91',displayName:'Synthetic '+next,role:next,active:true};profile={id:'synthetic',mode:'ROLE',label:'Synthetic '+next,permissions:expandPermissionCompatibility(rolePermissions[next]),properties:[STAFF_OVERVIEW_PROPERTY]}};
function payload():StaffOverview{
 const access=staffOverviewAccess(profile,'staff'),section=<T,>(allowed:boolean,data:T|null)=>({state:allowed?'CURRENT' as const:'RESTRICTED' as const,data:allowed?data:null,asOf:'2026-10-27T19:00:00Z',source:'Synthetic canonical projection'});
 return {ok:true,propertyId:STAFF_OVERVIEW_PROPERTY,operatingDate:'2026-10-27',operatingDateConfirmed:true,weatherAllowed:access.weather,asOf:'2026-10-27T19:00:00Z',condition:section(access.condition,null),context:section(access.weather||access.turnover,{turnovers:3,awaitingVerification:1,birthdays:null}),programming:section(access.programming,[{id:'activity',type:'ACTIVITY',title:'SYNTHETIC_PROGRAM_'+role,start:'20:00',end:'23:00',location:'4F',owner:'Synthetic lead',readiness:'UNKNOWN'}]),coverage:section(access.schedule,{scope:access.coverage?'PROPERTY':'OWN',shifts:[]}),countries:section(access.countries,null),map:section(access.map,null),today:section(access.picture,{date:'2026-10-27',occupancyPct:81.97,occupiedUnits:100,guests:3,arrivals:2,departures:1}),yesterday:section(access.picture,null),experience:section(access.experience,null),priorities:section(access.priorities,null)};
}
function StandardRuntime(){standardMounts++;return <div>OWNER RUNTIME MUST NOT MOUNT ON STAFF ROUTE</div>}
function currentContext(v:StaffOverview){const evidence={state:'CURRENT' as const,asOf:v.asOf,detail:'Confirmed synthetic metric evidence'};v.context.data={turnovers:14,awaitingVerification:0,birthdays:0,turnoverEvidence:evidence,verificationEvidence:evidence,birthdayEvidence:evidence};return v;}
const mount=()=>act(async()=>{view=create(<AccessGate><StaffOverviewRoute standard={<StandardRuntime/>}><StaffOverviewPage/></StaffOverviewRoute></AccessGate>)});
const focus=()=>act(async()=>{window.dispatchEvent(new Event('focus'));});
const tick=(ms:number)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms);});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-27T19:00:00Z'));clearClientSecurity();setRole('Owner');fixture.path='/operations/staff-overview';network=[];pending=[];standardMounts=0;signedOut=false;status=200;held=false;payloadOverride=v=>v;weatherStatus=200;progressiveResponse=null;
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);const events=new EventTarget();Object.assign(events,{location:{origin:'http://house.test'},setTimeout,clearTimeout,setInterval,clearInterval});vi.stubGlobal('window',events);
 vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL,options?:RequestInit)=>{const url=String(input);network.push({url,method:options?.method||'GET'});
  if(url==='/api/auth/status')return Response.json(signedOut?{authenticated:false,user:null,profile:null,needsBootstrap:false}:{authenticated:true,user,profile,needsBootstrap:false});
  if(url==='/api/auth/logout'){signedOut=true;return Response.json({ok:true})}
  if(url==='/api/operations/staff-overview?sections=1'){if(progressiveResponse)return progressiveResponse;if(held)return new Promise<Response>(resolve=>pending.push(resolve));return status===200?Response.json(payloadOverride(payload())):Response.json({error:'Synthetic source denied/unavailable'},{status})}
  if(url.startsWith('https://api.open-meteo.com/'))return Response.json(weatherStatus===200?{current:{temperature_2m:21,weather_code:0}}:{error:'Synthetic weather unavailable'},{status:weatherStatus});
  if(url.startsWith('/api/staff-responsibilities'))return Response.json({revision:1,responsibilities:[]});
  throw Error('Unexpected source request: '+url);
 }));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;clearClientSecurity();vi.useRealTimers();vi.unstubAllGlobals()});
describe('actual Staff page, authenticated shell and read lifecycle',()=>{
 it('shows compact country and at-risk results while supporting Context and the final response remain pending',async()=>{
  const value=payload(),countries={...value.countries,data:{countries:[{code:'MX',name:'Mexico',count:2},{code:'CA',name:'Canada',count:1}],representedGuests:3,totalGuests:3,unknownGuests:0,uniqueCountries:2}},priorities={...value.priorities,data:{population:'COMPLETE' as const,active:4000,atRisk:19,alertCounts:{atRisk:12,overdue:0,escalated:0,verificationRequired:0},criticalAtRisk:0,overdue:0,escalated:0,verificationRequired:0,governed:0,sourceTruth:4000,governanceGaps:0,ambiguous:0}},first={...value,pendingSections:['countries','priorities','context'] as Array<'countries'|'priorities'|'context'>};
  let controller!:ReadableStreamDefaultController<Uint8Array>;
  progressiveResponse=new Response(new ReadableStream({start(c){controller=c}}),{headers:{'content-type':'application/x-ndjson'}});
  const send=(row:unknown)=>controller.enqueue(new TextEncoder().encode(JSON.stringify(row)+'\n'));
  await mount();await act(async()=>send({type:'sections',value:first}));
  expect(view!.root.findByProps({'data-overview-slot':'countries'}).props['aria-busy']).toBe(true);
  const target={ok:true,propertyId:value.propertyId,operatingDate:value.operatingDate,operatingDateConfirmed:true,calendarDate:value.calendarDate,asOf:value.asOf};
  await act(async()=>{send({type:'sections',value:{...target,key:'countries',section:countries}});send({type:'sections',value:{...target,key:'priorities',section:priorities}})});
  expect(view!.root.findByProps({'data-overview-slot':'countries'}).props['aria-busy']).toBe(false);
  expect(view!.root.findByProps({'data-overview-slot':'attention'}).props['aria-busy']).toBe(false);
  expect(view!.root.findByProps({'data-overview-slot':'context'}).props['aria-busy']).toBe(true);
  expect(text()).toContain('12 Requirements at risk');expect(text()).not.toContain('19 Requirements at risk');
  expect(view!.root.findAll(node=>node.props['data-country-count']!==undefined).map(node=>node.children.join('')).sort()).toEqual(['1','2']);
  expect(text()).not.toContain('Saved operational sources loaded');
  await act(async()=>{send({type:'complete',value:{...value,countries,priorities}});controller.close()});
  expect(text()).toContain('Saved operational sources loaded');expect(text()).toContain('12 Requirements at risk');
 });
 it('keeps incomplete Context and birthday qualifications with a compact turnover count',async()=>{payloadOverride=v=>{v.context.state='INCOMPLETE';v.context.data={turnovers:14,awaitingVerification:0,birthdays:0,verificationEvidence:{state:'INCOMPLETE',asOf:v.asOf,detail:'No saved Housekeeping work; completion and verified readiness are not established.'},birthdayEvidence:{state:'INCOMPLETE',asOf:v.asOf,detail:'Complete birthday source · partial guest DOB coverage. Zero does not prove all DOBs are known.'}};return v};await mount();expect(text()).toContain('Turnover units');expect(text()).toContain('"14"');expect(text()).toContain('No birthday alert');expect(text()).not.toContain('saved submissions awaiting independent verification');expect(text()).toContain('partial guest DOB coverage');expect(view!.root.findAllByProps({'data-source-state':'INCOMPLETE'}).length).toBeGreaterThan(0)});
 it('unknown work verification does not become a confirmed zero or a current Context',async()=>{payloadOverride=v=>{v.context.data={turnovers:14,awaitingVerification:null,birthdays:0,verificationEvidence:{state:'UNAVAILABLE',asOf:null,detail:'Housekeeping work read unavailable.'}};return v};await mount();expect(text()).toContain('Turnover units');expect(text()).toContain('"14"');expect(text()).not.toContain('0 saved submissions');expect(view!.root.findAllByProps({'data-source-state':'INCOMPLETE'}).length).toBeGreaterThan(0)});
 it('a legacy CURRENT Context with an unavailable metric is visibly incomplete',async()=>{await mount();expect(view!.root.findAllByProps({'data-source-state':'INCOMPLETE'}).length).toBeGreaterThan(0)});
 it('fully confirmed metrics and weather can still display CURRENT with genuine zeros',async()=>{payloadOverride=currentContext;await mount();expect(view!.root.findByProps({title:'Today · context'}).findAllByProps({'data-source-state':'CURRENT'})).toHaveLength(1);expect(text()).toContain('No birthday alert')});
 it('weather failure prevents a fully current Context label without changing the available counts',async()=>{weatherStatus=503;payloadOverride=currentContext;await mount();expect(text()).toContain('No birthday alert');expect(view!.root.findByProps({title:'Today · context'}).findAllByProps({'data-source-state':'INCOMPLETE'})).toHaveLength(1)});
 it('whole-response retention cannot leave Context labeled CURRENT',async()=>{payloadOverride=currentContext;await mount();status=503;await tick(60000);expect(view!.root.findByProps({title:'Today · context'}).findAllByProps({'data-source-state':'LAST_CONFIRMED'})).toHaveLength(1);expect(text()).toContain('No birthday alert')});
 it.each(positions)('%s sees every operational card, N/A financial slots and no mutable/financial readers',async role=>{setRole(role);await mount();for(const name of ['Staff overview','House condition','Today · context','house programming','House coverage','House makeup · countries represented','House map','Today','Yesterday','Guest experience','Operational Requirements'])expect(text()).toContain(name);for(const tile of view!.root.findAll(node=>node.type==='article'&&Boolean(node.props['data-overview-hero-pulse'])))expect(tile.findAllByType('b').map(b=>b.children.join(''))).toEqual(['N/A','N/A']);expect(network.some(r=>r.url==='/api/operations/staff-overview?sections=1')).toBe(true);expect(network.filter(r=>/finance|management|parrot|accommodation|shared\/|daily-house-brief/.test(r.url))).toEqual([]);expect(standardMounts).toBe(0);expect(network.filter(r=>r.method!=='GET')).toEqual([])});
 it('renders the shared operational layout with explicit N/A revenue slots and no financial readers',async()=>{await mount();for(const name of ['House condition','Today · context','house programming','House coverage','House makeup · countries represented','House map','Today','Yesterday','Guest experience','Operational Requirements'])expect(text()).toContain(name);for(const term of ['Money collected','Room revenue','Bar sales','ADR','RevPAR','Financial health'])expect(view!.root.findAllByType('h3').map(h=>h.children.join('')).join(' ')).not.toContain(term);const tiles=view!.root.findAll(node=>node.type==='article'&&Boolean(node.props['data-overview-hero-pulse']));expect(tiles).toHaveLength(2);for(const tile of tiles)expect(tile.findAllByType('b').map(b=>b.children.join(''))).toEqual(['N/A','N/A']);expect(network.some(r=>/finance|management|parrot|accommodation/.test(r.url))).toBe(false)});
 it('late Owner operational response is discarded after Reception account transition',async()=>{held=true;const old=payload();await mount();const finishOld=pending.shift()!;setRole('Reception');await focus();held=false;await act(async()=>finishOld(Response.json(old)));expect(text()).not.toContain('SYNTHETIC_PROGRAM_Owner');await act(async()=>{for(const finish of pending.splice(0))finish(Response.json(payload()))});expect(text()).toContain('SYNTHETIC_PROGRAM_Reception')});
 it('same-user permission revocation immediately removes protected cards',async()=>{await mount();expect(text()).toContain('SYNTHETIC_PROGRAM_Owner');profile={...profile,permissions:['SCHEDULE_OWN_VIEW']};await focus();expect(text()).not.toContain('SYNTHETIC_PROGRAM_Owner');expect(text()).toContain('Access restricted')});
 it('property revocation denies direct route and removes retained operational truth',async()=>{await mount();profile={...profile,properties:['other']};await focus();expect(text()).not.toContain('SYNTHETIC_PROGRAM_Owner');expect(text()).toContain('Access restricted')});
 it.each([401,403])('source HTTP %i clears rather than retains the prior protected snapshot',async code=>{await mount();status=code;await tick(60000);expect(text()).not.toContain('SYNTHETIC_PROGRAM_Owner');expect(text()).toContain('Protected information cleared')});
 it('temporary source failure retains data only within the still-authorized account',async()=>{await mount();status=503;await tick(60000);expect(text()).toContain('LAST CONFIRMED');expect(text()).toContain('SYNTHETIC_PROGRAM_Owner');setRole('Reception');await focus();expect(text()).not.toContain('SYNTHETIC_PROGRAM_Owner')});
 it('confirmed sign-out removes all Staff page data',async()=>{await mount();signedOut=true;await focus();expect(text()).not.toContain('SYNTHETIC_PROGRAM_Owner');expect(text()).not.toContain('Today’s operating picture')});
 it('returning/reopening requests canonical truth rather than a completed-value cache',async()=>{await mount();await act(async()=>view!.unmount());view=undefined;setRole('Reception');await mount();expect(text()).toContain('SYNTHETIC_PROGRAM_Reception');expect(network.filter(r=>r.url==='/api/operations/staff-overview?sections=1')).toHaveLength(2)});
 it('all other routes continue to mount the unchanged standard runtime',async()=>{fixture.path='/operations/overview';await mount();expect(standardMounts).toBeGreaterThan(0);expect(text()).toContain('OWNER RUNTIME');expect(network.some(r=>r.url==='/api/operations/staff-overview?sections=1')).toBe(false)});
});

it('Staff Overview excludes financial-only desktop and mobile links even for Owner',async()=>{await mount();for(const href of ['/owner','/operations/cloudbeds/finance','/operations/money'])expect(view!.root.findAllByProps({href})).toHaveLength(0);const more=view!.root.findAll(node=>node.type==='button'&&node.props['aria-expanded']!==undefined)[0];await act(async()=>more.props.onClick());for(const href of ['/owner','/operations/cloudbeds/finance','/operations/money'])expect(view!.root.findAllByProps({href})).toHaveLength(0);expect(text()).not.toContain('Money control');expect(network.some(r=>/finance|management|parrot|accommodation/.test(r.url))).toBe(false)});


it.each(['Owner','Reception'] as const)('%s sees the inspection card itself after refresh, retention and reopen without a turnover percentage',async nextRole=>{
 setRole(nextRole);payloadOverride=v=>({...v,inspections:{date:v.operatingDate,completed:{state:'CURRENT',data:7,asOf:v.asOf,source:'Complete saved inspections'},awaiting:{state:'CURRENT',data:0,asOf:v.asOf,source:'Current queue'}}});
 const card=()=>view!.root.findByProps({'aria-label':"Today's bed inspections"});
 await mount();
 const summary=()=>view!.root.findByProps({'data-testid':'overview-inspection-day-summary'});
 const content=(node:any):string=>typeof node==='string'||typeof node==='number'?String(node):node.children.map(content).join('');
 expect(content(summary())).toContain('7 inspections completed today');expect(content(summary())).toContain('No beds awaiting inspection');expect(card().findAllByProps({role:'progressbar'})).toHaveLength(0);
 expect(network.filter(r=>r.url==='/api/operations/staff-overview?sections=1')).toHaveLength(1);
 status=503;await tick(60000);expect(content(summary())).toContain('Last confirmed · 7 inspections completed today');expect(content(summary())).toContain('Awaiting inspection count unconfirmed');expect(content(summary())).not.toContain('No beds awaiting inspection');
 status=200;await tick(60000);expect(content(summary())).toContain('No beds awaiting inspection');
 await act(async()=>view!.unmount());view=undefined;await mount();expect(content(summary())).toContain('7 inspections completed today');expect(content(summary())).toContain('No beds awaiting inspection');expect(network.filter(r=>r.method!=='GET')).toEqual([]);
});
