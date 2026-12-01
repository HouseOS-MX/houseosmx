import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {publishedActivityBriefOwner} from '@/domain/activity-brief-owner';
import {compactCoverageSegments} from '@/domain/coverage-compact-segments';
import {coverageActivityOwner,type CoverageActivityOwnerSource} from '@/domain/coverage-activity-owner';
import type {CalendarEvent,RosterPerson} from '@/domain/tools';
import type {CoverageShift} from '@/domain/staff-overview';
import type {AccessProfile} from '@/config/access/permissions';
const auth=vi.hoisted(()=>({user:{id:'synthetic-reader',role:'Owner'},profile:{permissions:'ALL',properties:['8335835769864192']} as any,verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>auth}));
vi.mock('@/components/StandingResponsibilities',()=>({StandingResponsibilities:({render}:any)=>render({oversight:null,house:<span>Standing House</span>,night:<span>Jose Luis</span>,feedback:null})}));
import {HouseCoverage} from '@/components/HouseCoverage';
const date='2026-12-01',property='8335835769864192',at=date+'T14:00:00Z';
const profile=(permissions:AccessProfile['permissions']='ALL'):AccessProfile=>({id:'synthetic-profile',label:'Synthetic profile',mode:'USER',permissions,properties:[property]});
const actor={id:'synthetic-reader',userCode:'91'};
const event=(patch:Partial<CalendarEvent>={}):CalendarEvent=>({id:'synthetic-activity',type:'ACTIVITY',title:'Lucha Libre',date,start:'TBD',end:'00:00',owner:'Ellie',location:'As recorded',guestFacing:true,status:'PUBLISHED',...patch});
const source=():CoverageActivityOwnerSource=>({propertyId:property,date,section:{state:'CURRENT',asOf:at,source:'Synthetic saved occurrence',data:[{...event(),type:'ACTIVITY',readiness:'UNKNOWN',activityBrief:publishedActivityBriefOwner(event(),profile(),actor,[])}]}});
const shift=(id:string,patch:Partial<CoverageShift>={}):CoverageShift=>({id,personId:'synthetic-maike',person:'maike',function:'Bar',position:'Bar volunteer coverage',date,start:'17:00',end:'18:00',active:false,...patch});
const maike=()=>[shift('early'),shift('late',{position:'Bar volunteer late · Dec 1',start:'19:00',end:'00:00',endDate:'2026-12-02'})];
const night=()=>[shift('previous',{personId:'synthetic-efrain',person:'Efrain',function:'Night',position:'Night coverage',date:'2026-11-30',start:'20:00',end:'05:00',endDate:date}),shift('tonight',{personId:'synthetic-efrain',person:'Efrain',function:'Night',position:'Night coverage · Dec 1',start:'20:00',end:'05:00',endDate:'2026-12-02'})];
const department=(html:string,name:string)=>html.split(`data-coverage-department="${name}"`)[1]?.split('data-coverage-department=')[0]||'';
const view=(rows:CoverageShift[]=[],s=source(),currentSource=true)=>renderToStaticMarkup(<HouseCoverage operatingDate={date} currentSource={currentSource} assignments={[]} projection={{scope:'PROPERTY',scheduleStatus:'PUBLISHED',shifts:rows}} scheduleStatus="PUBLISHED" activitySource={s}/>);
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date(at));auth.profile=profile();auth.verification='AUTHENTICATED';vi.stubGlobal('fetch',vi.fn(()=>{throw Error('No extra source read or write')}))});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});

describe('published dated brief is the official Activity responsibility',()=>{
 it('renders the compact title/lead from the actual brief owner field without a staffing warning, Calendar boilerplate, invented hours or a new read',()=>{
  const s=source(),before=structuredClone(s),html=department(view([],s),'Activities');expect(html).toContain('<span>Activities</span>');expect(html).toContain('Activity lead · Lucha Libre');expect(html).toContain('Ellie');expect(html.indexOf('Ellie')).toBeLessThan(html.indexOf('Lucha Libre'));expect(html).not.toContain('<b>Lucha Libre</b>');expect(html).not.toContain('No published');expect(html).not.toContain('Calendar ·');expect(html).not.toContain(date);expect(html).not.toContain('TBD');expect(html).not.toContain('data-coverage-shift');expect(s).toEqual(before);expect(fetch).not.toHaveBeenCalled();
 });
 it('keeps independently published Sophie staffing and exact hours without making the brief owner a shift',()=>{
  const rows=[shift('host',{personId:'synthetic-sophie',person:'Sophie',function:'Activities',position:'Host',start:'18:00',end:'23:00'})],before=structuredClone(rows),html=department(view(rows),'Activities');expect(html).toContain('Ellie');expect(html).toContain('Activity lead');expect(html).toContain('Sophie');expect(html).toContain('18:00–23:00');expect(html.match(/data-coverage-shift=/g)).toHaveLength(1);expect(html).not.toContain('Staff photo for Ellie');expect(rows).toEqual(before);
 });
 it('follows the bound brief owner when a Calendar display snapshot differs',()=>{const s=source();s.section!.data![0].owner='Different Calendar snapshot';expect(department(view([],s),'Activities')).toContain('Ellie');expect(department(view([],s),'Activities')).not.toContain('Different Calendar snapshot')});
 it.each(['missing','wrong-id','wrong-date','wrong-property','draft','blank','wrong-kind'] as const)('does not present %s brief evidence as official and retains the prior fallback',kind=>{
  const s=source(),row=s.section!.data![0];if(kind==='missing')delete row.activityBrief;else if(kind==='wrong-id')row.activityBrief!.eventId='another';else if(kind==='wrong-date')row.activityBrief!.date='2026-11-30';else if(kind==='wrong-property')row.activityBrief!.propertyId='another';else if(kind==='draft')(row.activityBrief as any).status='DRAFT';else if(kind==='blank')row.activityBrief!.owner=' ';else (row.activityBrief as any).source='UNVERIFIED';const html=department(view([],s),'Activities');expect(html).not.toContain('Activity lead');expect(html).toContain('No published Activities shift');expect(html).toContain('Calendar · '+date);
 });
 it.each(['LAST_CONFIRMED','INCOMPLETE','UNAVAILABLE','RESTRICTED'] as const)('does not call %s evidence official',state=>{const s=source();s.section!.state=state;expect(view([],s)).not.toContain('Activity lead');expect(s.section!.asOf).toBe(at)});
 it('does not silently use a previous operating date or missing source clock',()=>{const s=source();s.date='2026-11-30';expect(view([],s)).not.toContain('Activity lead');s.date=date;s.section!.asOf=null;expect(view([],s)).not.toContain('Activity lead');expect(view([],s)).toContain('INCOMPLETE')});
 it.each(['EVENTS_VIEW','EVENT_EDIT','EVENT_PUBLISH','EVENT_PERFORMANCE_VIEW'] as const)('retains the public Staff summary with existing %s detailed-brief permission',permission=>{expect(publishedActivityBriefOwner(event(),profile([permission,'STAFF_OVERVIEW_VIEW']),actor,[],'staff')).toMatchObject({eventId:event().id,date,owner:'Ellie',status:'PUBLISHED'})});
 it('retains the existing public Calendar/Staff owner summary without granting private brief or Person access',()=>{expect(publishedActivityBriefOwner(event(),profile(['TOOLS_CALENDAR']),actor,[])?.owner).toBe('Ellie');expect(publishedActivityBriefOwner(event(),profile(['STAFF_OVERVIEW_VIEW']),actor,[],'staff')?.owner).toBe('Ellie');for(const p of [profile(['STAFF_OVERVIEW_VIEW']),profile(['SCHEDULE_PROPERTY_VIEW'])])expect(publishedActivityBriefOwner(event(),p,actor,[])).toBeUndefined();expect(publishedActivityBriefOwner(event(),{...profile(),properties:['other']},actor,[])).toBeUndefined()});
 it('retains the existing explicit active Person lead grant, never a same-name or inactive binding',()=>{
  const person:RosterPerson={id:'synthetic-lead',name:'Ellie',primaryFunction:'Activities',functions:['Activities'],phone:'',active:true,authUserId:actor.id,userCode:actor.userCode},e=event({eventLeadPersonId:person.id});expect(publishedActivityBriefOwner(e,profile(['STAFF_OVERVIEW_VIEW']),actor,[person],'staff')?.personId).toBe(person.id);expect(publishedActivityBriefOwner(e,profile(['STAFF_OVERVIEW_VIEW']),actor,[{...person,active:false}],'staff')?.personId).toBeUndefined();const publicOnly=publishedActivityBriefOwner(e,profile(['STAFF_OVERVIEW_VIEW']),actor,[{...person,authUserId:'someone-else',userCode:'99'}],'staff');expect(publicOnly?.owner).toBe('Ellie');expect(publicOnly?.personId).toBeUndefined();
 });
 it('uses only an explicit active matching Person link for a lead portrait, never a name search or another person’s image',()=>{
  const person:RosterPerson={id:'synthetic-ellie',name:'Ellie',primaryFunction:'Activities',functions:['Activities'],phone:'',active:true};
  expect(publishedActivityBriefOwner(event(),profile(),actor,[person])?.personId).toBeUndefined();
  const linked=event({eventLeadPersonId:person.id});expect(publishedActivityBriefOwner(linked,profile(),actor,[person])?.personId).toBe(person.id);
  expect(publishedActivityBriefOwner(linked,profile(),actor,[{...person,name:'Different person'}])?.personId).toBeUndefined();expect(publishedActivityBriefOwner(linked,profile(),actor,[{...person,active:false}])?.personId).toBeUndefined();
  const s=source();s.section!.data![0].activityBrief=publishedActivityBriefOwner(linked,profile(),actor,[person]);const owner=department(view([],s),'Activities');expect(owner).toContain('Staff photo for Ellie');expect(owner).toContain('surface=PEOPLE');
  auth.profile=profile(['HOUSE_COVERAGE_VIEW','SCHEDULE_PROPERTY_VIEW','EVENTS_VIEW']);const viewer=department(view([],s),'Activities');expect(viewer).toContain('Initials for Ellie');expect(viewer).not.toContain('Staff photo for Ellie');expect(viewer).not.toContain('/api/staff-photos');
 });
 it.each([{status:'DRAFT'},{status:'ARCHIVED'},{type:'EVENT'},{briefArchive:{reason:'OTHER'}},{recurrenceArchived:true},{date:'2026-02-31'},{owner:''}] as Partial<CalendarEvent>[])('does not certify unpublished or invalid occurrence %j',patch=>{expect(publishedActivityBriefOwner(event(patch),profile(),actor,[])).toBeUndefined()});
});

describe('compact Night and Bar split intervals',()=>{
 it('keeps one Efrain photo/name, two unambiguous overnight dates and both different statuses without repeated Night captions',()=>{
  const rows=night(),before=structuredClone(rows),html=department(view(rows),'Night'),group=html.slice(html.indexOf('data-coverage-split-shifts'));expect(html.match(/Staff photo for Efrain/g)).toHaveLength(1);expect(html.match(/data-coverage-shift=/g)).toHaveLength(2);expect(html).toContain('aria-label="Nov 30–Dec 1 · 20:00–05:00"');expect(html).toContain('aria-label="Dec 1–2 · 20:00–05:00"');expect(html).toContain('Ended today');expect(html).toContain('Starts tonight');expect(group).not.toContain('Night coverage');expect(html).not.toContain('ends 2026');expect(rows).toEqual(before);
 });
 it('preserves Maike’s two separated intervals/role distinction, shares only their identical status and keeps Chervyn independent',()=>{
  const rows=[...maike(),shift('chervyn',{personId:'synthetic-chervyn',person:'chervyn',start:'22:00',end:'00:00',endDate:'2026-12-02'})],before=structuredClone(rows),html=department(view(rows),'Bar'),model=compactCoverageSegments(maike(),date,true,new Date(at));expect(html.match(/Staff photo for maike/g)).toHaveLength(1);expect(html.match(/Staff photo for chervyn/g)).toHaveLength(1);expect(html.match(/data-coverage-shift=/g)).toHaveLength(3);expect(html).toContain('>17:00–18:00</span>');expect(html).toContain('>19:00–00:00</span>');expect(html).not.toContain('Volunteer');expect(html).not.toContain('(+1d)');expect(html).toContain('22:00–00:00');expect(html).not.toContain('17:00–00:00');expect(model.sharedStatus).toBe('Next scheduled');expect(model.segments.map(s=>s.role)).toEqual(['','']);expect(html.match(/data-shared-coverage-status/g)).toHaveLength(1);expect(rows).toEqual(before);
 });
 it.each([['2026-12-01T23:30:00Z',['Scheduled now','Next scheduled']],['2026-12-02T00:30:00Z',['Ended','Next scheduled']],['2026-12-02T01:30:00Z',['Ended','Scheduled now']]])('keeps distinct interval status at %s instead of sharing across the gap', (now,statuses)=>{const model=compactCoverageSegments(maike(),date,true,new Date(now));expect(model.sharedStatus).toBeNull();expect(model.segments.map(s=>s.status)).toEqual(statuses)});
 it('does not invent a current status from retained coverage and preserves unknown role/date captions',()=>{expect(compactCoverageSegments(maike(),date,false).segments.every(s=>s.status===null)).toBe(true);expect(department(view(maike(),source(),false),'Bar')).not.toContain('Next scheduled');const rows=maike();rows[1].position='Bar special lead · Dec 2';expect(compactCoverageSegments(rows,date,false).segments[1].role).toBe('Special lead · Dec 2')});
 it('makes year rollover explicit and retains the original unmodified intervals',()=>{const rows=night().map((r,i)=>({...r,date:i?'2027-01-01':'2026-12-31',endDate:i?'2027-01-02':'2027-01-01'})),before=structuredClone(rows),model=compactCoverageSegments(rows,'2026-12-31',false);expect(model.segments[0].label).toBe('Dec 31, 2026–Jan 1, 2027 · 20:00–05:00');expect(model.segments[1].label).toBe('Jan 1, 2027–Jan 2, 2027 · 20:00–05:00');expect(rows).toEqual(before)});
});
