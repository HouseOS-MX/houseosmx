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
const text=()=>JSON.stringify(view?.toJSON());
const setRole=(next:Position)=>{role=next;user={id:'synthetic-'+next,userCode:'91',displayName:'Synthetic '+next,role:next,active:true};profile={id:'synthetic',mode:'ROLE',label:'Synthetic '+next,permissions:expandPermissionCompatibility(rolePermissions[next]),properties:[STAFF_OVERVIEW_PROPERTY]}};
function payload():StaffOverview{
 const access=staffOverviewAccess(profile),section=<T,>(allowed:boolean,data:T|null)=>({state:allowed?'CURRENT' as const:'RESTRICTED' as const,data:allowed?data:null,asOf:'2026-10-27T19:00:00Z',source:'Synthetic canonical projection'});
 return {ok:true,propertyId:STAFF_OVERVIEW_PROPERTY,operatingDate:'2026-10-27',operatingDateConfirmed:true,weatherAllowed:access.weather,asOf:'2026-10-27T19:00:00Z',condition:section(access.condition,null),context:section(access.weather||access.turnover,{turnovers:3,awaitingVerification:1,birthdays:null}),programming:section(access.programming,[{id:'activity',type:'ACTIVITY',title:'SYNTHETIC_PROGRAM_'+role,start:'20:00',end:'23:00',location:'4F',owner:'Synthetic lead',readiness:'UNKNOWN'}]),coverage:section(access.schedule,{scope:access.coverage?'PROPERTY':'OWN',shifts:[]}),countries:section(access.countries,null),map:section(access.map,null),today:section(access.picture,{date:'2026-10-27',occupancyPct:81.97,occupiedUnits:100,guests:3,arrivals:2,departures:1}),yesterday:section(access.picture,null),experience:section(access.experience,null),priorities:section(access.priorities,null)};
}
function StandardRuntime(){standardMounts++;return <div>OWNER RUNTIME MUST NOT MOUNT ON STAFF ROUTE</div>}
const mount=()=>act(async()=>{view=create(<AccessGate><StaffOverviewRoute standard={<StandardRuntime/>}><StaffOverviewPage/></StaffOverviewRoute></AccessGate>)});
const focus=()=>act(async()=>{window.dispatchEvent(new Event('focus'));});
const tick=(ms:number)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms);});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-27T19:00:00Z'));clearClientSecurity();setRole('Owner');fixture.path='/operations/staff-overview';network=[];pending=[];standardMounts=0;signedOut=false;status=200;held=false;
 vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);const events=new EventTarget();Object.assign(events,{location:{origin:'http://house.test'},setTimeout,clearTimeout,setInterval,clearInterval});vi.stubGlobal('window',events);
 vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL,options?:RequestInit)=>{const url=String(input);network.push({url,method:options?.method||'GET'});
  if(url==='/api/auth/status')return Response.json(signedOut?{authenticated:false,user:null,profile:null,needsBootstrap:false}:{authenticated:true,user,profile,needsBootstrap:false});
  if(url==='/api/auth/logout'){signedOut=true;return Response.json({ok:true})}
  if(url==='/api/operations/staff-overview'){if(held)return new Promise<Response>(resolve=>pending.push(resolve));return status===200?Response.json(payload()):Response.json({error:'Synthetic source denied/unavailable'},{status})}
  if(url.startsWith('https://api.open-meteo.com/'))return Response.json({current:{temperature_2m:21,weather_code:0}});
  if(url==='/api/staff-responsibilities')return Response.json({revision:1,responsibilities:[]});
  throw Error('Unexpected source request: '+url);
 }));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;clearClientSecurity();vi.useRealTimers();vi.unstubAllGlobals()});
describe('actual Staff page, authenticated shell and read lifecycle',()=>{
 it.each(positions)('%s mounts no financial source or mutable global provider',async role=>{setRole(role);await mount();expect(text()).toContain('Staff overview');expect(network.some(r=>r.url==='/api/operations/staff-overview')).toBe(true);expect(network.filter(r=>/finance|management|parrot|accommodation|shared\/|daily-house-brief/.test(r.url))).toEqual([]);expect(standardMounts).toBe(0);expect(network.filter(r=>r.method!=='GET')).toEqual([])});
 it('renders all ten operational sections without empty financial cards',async()=>{await mount();for(const name of ['House condition','Today’s context','House programming','House coverage','House makeup · countries represented','House map','Today’s operating picture','Yesterday’s operating picture','Guest experience','Operating priorities'])expect(text()).toContain(name);for(const term of ['Money collected','Room revenue','Bar sales','ADR','RevPAR','Financial health'])expect(view!.root.findAllByType('h3').map(h=>h.children.join('')).join(' ')).not.toContain(term)});
 it('late Owner operational response is discarded after Reception account transition',async()=>{held=true;const old=payload();await mount();const finishOld=pending.shift()!;setRole('Reception');await focus();held=false;await act(async()=>finishOld(Response.json(old)));expect(text()).not.toContain('SYNTHETIC_PROGRAM_Owner');await act(async()=>{for(const finish of pending.splice(0))finish(Response.json(payload()))});expect(text()).toContain('SYNTHETIC_PROGRAM_Reception')});
 it('same-user permission revocation immediately removes protected cards',async()=>{await mount();expect(text()).toContain('SYNTHETIC_PROGRAM_Owner');profile={...profile,permissions:['SCHEDULE_OWN_VIEW']};await focus();expect(text()).not.toContain('SYNTHETIC_PROGRAM_Owner');expect(text()).toContain('Access restricted')});
 it('property revocation denies direct route and removes retained operational truth',async()=>{await mount();profile={...profile,properties:['other']};await focus();expect(text()).not.toContain('SYNTHETIC_PROGRAM_Owner');expect(text()).toContain('Access restricted')});
 it.each([401,403])('source HTTP %i clears rather than retains the prior protected snapshot',async code=>{await mount();status=code;await tick(60000);expect(text()).not.toContain('SYNTHETIC_PROGRAM_Owner');expect(text()).toContain('Protected information cleared')});
 it('temporary source failure retains data only within the still-authorized account',async()=>{await mount();status=503;await tick(60000);expect(text()).toContain('LAST CONFIRMED');expect(text()).toContain('SYNTHETIC_PROGRAM_Owner');setRole('Reception');await focus();expect(text()).not.toContain('SYNTHETIC_PROGRAM_Owner')});
 it('confirmed sign-out removes all Staff page data',async()=>{await mount();signedOut=true;await focus();expect(text()).not.toContain('SYNTHETIC_PROGRAM_Owner');expect(text()).not.toContain('Today’s operating picture')});
 it('returning/reopening requests canonical truth rather than a completed-value cache',async()=>{await mount();await act(async()=>view!.unmount());view=undefined;setRole('Reception');await mount();expect(text()).toContain('SYNTHETIC_PROGRAM_Reception');expect(network.filter(r=>r.url==='/api/operations/staff-overview')).toHaveLength(2)});
 it('all other routes continue to mount the unchanged standard runtime',async()=>{fixture.path='/operations/overview';await mount();expect(standardMounts).toBeGreaterThan(0);expect(text()).toContain('OWNER RUNTIME');expect(network.some(r=>r.url==='/api/operations/staff-overview')).toBe(false)});
});
