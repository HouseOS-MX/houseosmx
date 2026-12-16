import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {CoverageShift,StaffCoverage} from '@/domain/staff-overview';
import {coverageActivityOwner,type CoverageActivityOwnerSource} from '@/domain/coverage-activity-owner';
import {apapachoOnCall247People} from '@/config/properties/apapacho-on-call';
import {overviewOperationalFixture} from './helpers/overview-operational-fixture';

const auth=vi.hoisted(()=>({user:{id:'synthetic-owner',role:'Owner'},profile:{permissions:'ALL',properties:['8335835769864192']} as any,verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>auth}));
vi.mock('@/components/StandingResponsibilities',()=>({StandingResponsibilities:({render}:any)=>render({oversight:null,house:<span>Standing House</span>,night:<span>Standing Night</span>,feedback:null})}));
vi.mock('next/link',()=>({default:({children,...props}:React.ComponentProps<'a'>)=><a {...props}>{children}</a>}));
import {HouseCoverage} from '@/components/HouseCoverage';
import {HouseProgrammingPanel} from '@/components/HouseTodayPanels';
import {OverviewOperationalSurface} from '@/components/OverviewOperationalSurface';

const date='2026-12-01',asOf=date+'T13:00:00Z',propertyId='8335835769864192';
const efrain='PERSON-bc91e28f-920a-47e4-aae9-8c8902b0bc28';
const night=(id:string,patch:Partial<CoverageShift>={}):CoverageShift=>({id,personId:efrain,person:'Efrain',function:'Night',position:'Night coverage',date:'2026-11-30',start:'20:00',end:'05:00',endDate:date,active:false,...patch});
const nights=()=>[night('next',{date,endDate:'2026-12-02'}),night('ended')];
const activity=()=>({id:'synthetic-lucha',type:'ACTIVITY' as const,title:'Lucha Libre',owner:'Ellie',start:'TBD',end:'TBD',location:'As recorded',readiness:'UNKNOWN'});
const source=():CoverageActivityOwnerSource=>({propertyId,date,section:{state:'CURRENT',asOf,source:'Synthetic published Calendar',data:[activity()]}});
function render(rows=nights(),activitySource:CoverageActivityOwnerSource|undefined=source(),props:Partial<React.ComponentProps<typeof HouseCoverage>>={}){
 return renderToStaticMarkup(<HouseCoverage operatingDate={date} currentSource assignments={[]} projection={{scope:'PROPERTY',scheduleStatus:'PUBLISHED',shifts:rows}} scheduleStatus="PUBLISHED" activitySource={activitySource} {...props}/>);
}
const department=(html:string,name:string)=>html.split(`data-coverage-department="${name}"`)[1]?.split('data-coverage-department=')[0]||'';
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date(date+'T13:30:00Z'));auth.profile={permissions:'ALL',properties:[propertyId]};auth.verification='AUTHENTICATED';vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Display must add no reads or writes')}))});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});

describe('canonical Night identity and independent Activity ownership',()=>{
 it('renders one real identity/photo for consecutive Night dates and every interval/status, chronologically without mutating input',()=>{
  const rows=nights(),before=structuredClone(rows),html=render(rows),nightHtml=department(html,'Night');
  expect(nightHtml.match(/Staff photo for Efrain/g)).toHaveLength(1);
  expect(nightHtml.match(/surface=COVERAGE/g)).toHaveLength(1);
  expect(nightHtml.match(/data-coverage-shift=/g)).toHaveLength(2);
  expect(nightHtml).toContain('Nov 30–Dec 1 · 20:00–05:00');expect(nightHtml).toContain('Dec 1–2 · 20:00–05:00');
  expect(nightHtml).toContain('Ended today');expect(nightHtml).toContain('Starts tonight');
  expect(nightHtml.indexOf('data-coverage-shift="ended"')).toBeLessThan(nightHtml.indexOf('data-coverage-shift="next"'));
  expect(nightHtml).not.toContain('On call 24/7');expect(rows).toEqual(before);expect(fetch).not.toHaveBeenCalled();
 });
 it.each([{personId:'different-person'},{personId:null},{personId:'bad/id'},{date:undefined},{start:'',end:''},{position:''}])('does not combine different or unestablished Night identity/context %j',patch=>{
  const rows=nights();rows[1]={...rows[1],...patch};const html=department(render(rows),'Night');expect(html.match(/Staff photo for Efrain|Initials for Efrain/g)).toHaveLength(2);expect(html.match(/data-coverage-shift=/g)).toHaveLength(2);
 });
 it('keeps other departments date-bound and retains Night source uncertainty',()=>{
  const rows=nights().map(r=>({...r,function:'Bar'}));expect(department(render(rows),'Bar').match(/Staff photo for Efrain/g)).toHaveLength(2);
  const retained=render(nights(),source(),{currentSource:false});expect(retained).toContain('Last confirmed roster');expect(retained).not.toContain('Next scheduled');expect(retained).not.toContain('Ended');expect(department(retained,'Night').match(/Staff photo for Efrain/g)).toHaveLength(1);
 });
 it('shows the same Calendar Activity owner while an uploaded draft roster remains unstaffed',()=>{
  const s=source(),before=structuredClone(s),coverage=render([],s,{definitionState:{scheduleAssignments:[{id:'uploaded',date,person:'Sophie',personId:'synthetic-sophie',function:'Activities',position:'Host',start:'18:00',end:'23:00',location:'Apapacho',status:'DRAFT'}]}}),calendar=renderToStaticMarkup(<HouseProgrammingPanel operatingDate={date} rows={s.section!.data} eventPreflight={{}}/>),html=department(coverage,'Activities');
  for(const text of ['Ellie','Lucha Libre','Activity owner']){expect(html).toContain(text);expect(calendar).toContain(text)}
  expect(html).toContain('No published Activities shift');expect(html).not.toContain('Sophie');expect(html).not.toContain('TBD–TBD');expect(html).not.toContain('/api/staff-photos');expect(s).toEqual(before);expect(fetch).not.toHaveBeenCalled();
 });
 it('keeps a genuine published Sophie shift separate from Ellie ownership without borrowing an identity or hours',()=>{
  const rows=[night('host',{person:'Sophie',personId:'synthetic-sophie',function:'Activities',position:'Host',date,start:'18:00',end:'23:00',endDate:undefined})],html=department(render(rows),'Activities');
  expect(html).toContain('Ellie');expect(html).toContain('Activity owner · Lucha Libre');expect(html).toContain('Sophie');expect(html).toContain('18:00–23:00');expect(html).not.toContain('No published Activities shift');expect(html).not.toContain('Staff photo for Ellie');expect(html.match(/data-coverage-shift=/g)).toHaveLength(1);
 });
 it.each(['denied','property','unverified'])('does not expose the new Activity source under %s access',kind=>{
  if(kind==='denied')auth.profile.permissions=['HOUSE_COVERAGE_VIEW','SCHEDULE_PROPERTY_VIEW'];if(kind==='property')auth.profile.properties=['other'];if(kind==='unverified')auth.verification='VERIFICATION_UNAVAILABLE';expect(render()).not.toContain('Ellie');expect(fetch).not.toHaveBeenCalled();
 });
 it('retains the selected owner’s original source state/clock and never supplies a person when owner is blank',()=>{
  const s=source();s.section!.state='LAST_CONFIRMED';const html=department(render([],s),'Activities');expect(html).toContain('LAST CONFIRMED');expect(html).toContain(asOf);s.section!.data![0].owner='';expect(render([],s)).toContain('Not recorded');expect(render([],s)).not.toContain('Ellie');
 });
 it('uses the parent’s existing authorized programming section without a new read, and rejects operating/calendar date disagreement',()=>{
  auth.profile.permissions=['HOUSE_COVERAGE_VIEW','SCHEDULE_PROPERTY_VIEW','EVENTS_VIEW'];
  const d=overviewOperationalFixture({date,asOf});d.coverage.date=date;d.programming=source().section!;d.coverage.data={scope:'PROPERTY',scheduleStatus:'PUBLISHED',shifts:nights()};
  const view=()=>renderToStaticMarkup(<OverviewOperationalSurface data={d} source={{state:'CURRENT',value:d,latestAttempt:'SUCCESS'} as any} weather={{state:'UNAVAILABLE'} as any}/>);
  expect(department(view(),'Activities')).toContain('Ellie');d.operatingDate='2026-11-30';expect(department(view(),'Activities')).not.toContain('Ellie');expect(department(view(),'Activities')).toContain('Activity owner unavailable');expect(fetch).not.toHaveBeenCalled();
 });
 it('keeps failed/pending parent sources qualified without blocking the ready published Night roster',()=>{
  auth.profile.permissions=['HOUSE_COVERAGE_VIEW','SCHEDULE_PROPERTY_VIEW','EVENTS_VIEW'];const d=overviewOperationalFixture({date,asOf});d.coverage.date=date;d.programming=source().section!;d.coverage.data={scope:'PROPERTY',shifts:nights()};
  const view=(latestAttempt:string)=>renderToStaticMarkup(<OverviewOperationalSurface data={d} source={{state:'CURRENT',value:d,latestAttempt} as any} weather={{state:'UNAVAILABLE'} as any}/>);
  const failed=department(view('FAILED'),'Activities');expect(failed).toContain('Ellie');expect(failed).toContain('LAST CONFIRMED');expect(failed).toContain(asOf);d.pendingSections=['programming'];const pending=view('SUCCESS');expect(department(pending,'Activities')).toContain('Reading saved Activity owner');expect(department(pending,'Activities')).not.toContain('Ellie');expect(department(pending,'Night')).toContain('Efrain');expect(fetch).not.toHaveBeenCalled();
 });
});

describe('Activity owner date/property/source boundary',()=>{
 it.each(['wrong-property','wrong-date','section-date','bad-date','missing-section','unavailable','malformed-row','duplicate-id','malformed-clock'] as const)('fails closed for %s without changing the saved source',kind=>{
  const s=source();if(kind==='wrong-property')s.propertyId='other';if(kind==='wrong-date')s.date='2026-11-30';if(kind==='section-date')s.section!.date='2026-11-30';if(kind==='missing-section')s.section=undefined;if(kind==='unavailable')s.section!.state='UNAVAILABLE';if(kind==='malformed-row')s.section!.data=[null as any];if(kind==='duplicate-id')s.section!.data!.push(activity());if(kind==='malformed-clock')s.section!.asOf='invalid';const before=structuredClone(s),r=coverageActivityOwner(s,kind==='bad-date'?'2026-02-31':date,true);expect(r?.state).toBe('UNAVAILABLE');expect(r?.activity).toBeNull();expect(s).toEqual(before);
 });
 it('treats pending, restricted, legacy absent source, empty list and missing clock truthfully',()=>{
  const s=source();s.pending=true;expect(coverageActivityOwner(s,date,true)?.state).toBe('LOADING');delete s.pending;s.section!.state='RESTRICTED';expect(coverageActivityOwner(s,date,true)).toBeNull();expect(coverageActivityOwner(undefined,date,true)).toBeNull();expect(coverageActivityOwner(source(),date,false)).toBeNull();s.section!.state='CURRENT';s.section!.asOf=null;expect(coverageActivityOwner(s,date,true)).toMatchObject({state:'INCOMPLETE',asOf:null});s.section!.data=[];expect(coverageActivityOwner(s,date,true)?.activity).toBeNull();
 });
});

describe('24/7 on-call is a Person designation, not a shift status',()=>{
 it.each(apapachoOnCall247People)('keeps $name marked outside shift hours only by its confirmed canonical ID',person=>{
  const row=night('on-call',{personId:person.personId,person:person.name,function:'Front Desk',position:'Reception',date,start:'20:00',end:'23:00',endDate:undefined});const html=department(render([row]),'Front Desk');expect(html).toContain('Next scheduled');expect(html.match(/aria-label="On call 24\/7"/g)).toHaveLength(1);
 });
 it('uses Scheduled now text without a green status dot, and does not inherit on-call from a name, role or Maintenance',()=>{
  const rows=[night('active',{person:'Michael',personId:'substitute-michael',function:'Front Desk',date,start:'07:00',end:'14:00',endDate:undefined}),night('maintenance',{person:'Samuel',personId:'PERSON-412a02fb-4de4-47f2-a9e5-99c1a4a2320b',function:'Maintenance',date,start:'07:00',end:'14:00',endDate:undefined})];const html=render(rows);expect(html.match(/aria-label="Scheduled now"/g)).toHaveLength(2);expect(html).not.toContain('role="img" aria-label="Scheduled now"');expect(html).not.toContain('aria-label="On call 24/7"');expect(html).not.toContain('scheduledDot');
 });
});

it('reserves the active carryover for details and shows tonight without an extra caption',()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date(date+'T09:00:00Z'));
 const html=department(render(),'Night');
 expect(html).toContain('data-coverage-shift="ended" data-previous-night="true"');
 expect(html).not.toContain('data-coverage-shift="next" data-previous-night');
 expect(html).not.toContain('until 05:00');
 expect(html).not.toContain('Tonight · ');
 expect(html).toContain('20:00–05:00');
 expect(html.match(/Staff photo for Efrain/g)).toHaveLength(1);
});

it('retains the dated shift when the operating calendar is still yesterday',()=>{
 const s=source();s.date='2026-11-30';
 const html=department(render([night('host',{function:'Activities',date,activityId:'new',position:'Karaoke',start:'19:45',end:'23:00',endDate:date})],s),'Activities');
 expect(html).toContain('Karaoke · 19:45–23:00');
 expect(html).not.toContain('Ellie');
 expect(html).toMatch(/class="[^"]*extra[^"]*"><small[^>]*>Activity owner unavailable/);
});
it('shows only confirmed full-scope unassigned times with a direct route to their day',()=>{
 const projection:StaffCoverage={scope:'PROPERTY',shifts:[],openings:[{id:'slot',name:'FD Volunteer AM',department:'Front Desk',start:'10:30',end:'12:00',remaining:1}]};
 const html=render([],source(),{projection});
 expect(html).toContain('FD Volunteer AM · 10:30–12:00');
 expect(html).toContain('/tools/schedule?day='+date);
 expect(render([],source(),{projection,currentSource:false})).not.toContain('FD Volunteer AM');
 expect(render([],source(),{projection:{...projection,scope:'OWN'}})).not.toContain('FD Volunteer AM');
});
