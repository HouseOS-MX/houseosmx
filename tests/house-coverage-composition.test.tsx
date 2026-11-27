import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {compactCoverageShifts,coverageSchedule,coverageShiftStatus} from '@/domain/house-coverage';
import type {ScheduleAssignment,ToolsState} from '@/domain/tools';
import type {StaffCoverage} from '@/domain/staff-overview';
const auth=vi.hoisted(()=>({profile:{id:'fixture',label:'Owner',mode:'USER',permissions:'ALL',properties:['8335835769864192']} as any,verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({...auth,user:{id:'fixture-owner',role:'Owner'}})}));
vi.mock('@/components/StandingResponsibilities',()=>({StandingResponsibilities:({render,showLinkControls}:any)=>{expect(showLinkControls).toBe(false);return render({oversight:<><div>Deanna</div><div>Michael</div><div>Jorge</div></>,house:<div>Responsible for house<b>Tanya</b><small>Standing responsibility · not a shift or attendance claim</small></div>,night:<div data-standing-responsibility="night"><b>Fixture guard</b></div>,feedback:null});}}));
vi.mock('@/components/StaffIdentity',()=>({StaffIdentity:({name,personId,nameSuffix,context,surface}:any)=><span data-person-id={personId} data-photo-context={context} data-photo-surface={surface}>{name}{nameSuffix}</span>}));
import {HouseCoverage} from '@/components/HouseCoverage';
import styles from '@/components/HouseCoverageLayout.module.css';
const date='2026-11-10',week='2026-11-09';
const row=(id:string,patch:Partial<ScheduleAssignment>={}):ScheduleAssignment=>({id,date,function:'Cleaning',position:'Housekeeping 1',person:'Fixture '+id,personId:'person-'+id,start:'08:00',end:'16:00',location:'Apapacho',status:'PUBLISHED',templateWeekId:'week',templateSlotId:'hk-1',...patch});
const positions=Array.from({length:5},(_,i)=>({id:'hk-'+(i+1),name:'Housekeeping '+(i+1),department:'Cleaning' as const,start:'',end:'',dailyHours:true as const,weekdays:[0,1,2,3,4,5,6],headcount:1,eligibleFunctions:['Cleaning' as const],required:false,severity:'INFORM' as const,order:i,archived:false}));
const state=():Partial<ToolsState>=>({scheduleTemplateWeeks:[{id:'week',propertyId:'8335835769864192',weekStart:week,templateId:'APAPACHO-OPERATING-RESPONSIBILITIES',templateVersion:1,templateName:'Apapacho operating schedule',slots:positions,overrides:{},published:true}],scheduleAssignments:[row('one'),row('two',{person:'Second cleaner',templateSlotId:'hk-1',notes:'Apoyo',start:'09:00'}),row('night',{templateSlotId:'hk-2',position:'Housekeeping 2',date:'2026-11-09',start:'23:00',end:'07:00',endDate:date}),row('later',{date:'2026-11-12',templateSlotId:'hk-3',position:'Housekeeping 3'}),row('draft',{status:'DRAFT'}),row('other-week',{date:'2026-11-20'})]});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-10T12:00:00Z'));auth.profile={id:'fixture',label:'Owner',mode:'USER',permissions:'ALL',properties:['8335835769864192']};auth.verification='AUTHENTICATED';});
afterEach(()=>vi.useRealTimers());
const view=(data:StaffCoverage={scope:'PROPERTY',scheduleStatus:'PUBLISHED',...coverageSchedule(state(),date)},surface:'house'|'staff'='house')=>renderToStaticMarkup(<HouseCoverage currentSource surface={surface} projection={data} operatingDate={date} assignments={[]} scheduleStatus="PUBLISHED"/>);
describe('three-row canonical coverage composition',()=>{
 it.each(['house','staff'] as const)('shows one %s date warning instead of repeated per-person unknown status, preserving exact shift facts',surface=>{
  vi.setSystemTime(new Date('2026-11-11T11:00:00Z'));
  const data:StaffCoverage={scope:'PROPERTY',scheduleStatus:'PUBLISHED',...coverageSchedule(state(),date)};
  data.shifts.push({id:'overnight-bar',personId:'bar-person',person:'Overnight Bar',function:'Bar',position:'Bar',date,start:'23:00',end:'07:00',endDate:'2026-11-11',active:false});
  const before=structuredClone(data),html=view(data,surface);
  expect(html.match(/Current shift status is not established for this dated roster\./g)).toHaveLength(1);
  expect(html).not.toContain('current status unknown');expect(html).not.toContain('Dated schedule ·');expect(html).not.toContain('<br');
  for(const term of ['Fixture one','Second cleaner','Apoyo','09:00–16:00','2026-11-09 · 23:00–07:00','Overnight Bar','23:00–07:00 · ends 2026-11-11','Schedule not set'])expect(html).toContain(term);
  expect(html).not.toContain('Scheduled now');expect(html).not.toContain('Next scheduled');expect(data).toEqual(before);
 });
 it('keeps missing-date and missing-hour evidence explicit without inventing a current shift',()=>{
  vi.setSystemTime(new Date('2026-11-11T11:00:00Z'));
  const shifts=[{id:'unknown-date',personId:'person-a',person:'Date not confirmed',function:'Front Desk',position:'FD',start:'08:00',end:'16:00',active:false},{id:'unknown-hours',personId:'person-b',person:'Hours not confirmed',function:'Bar',position:'Bar',date,start:'',end:'',active:false}];
  const html=view({scope:'PROPERTY',shifts});expect(html).toContain('Published shift · date not established');expect(html).toContain('Hours not set');expect(html).not.toContain('current status unknown');expect(html).not.toContain('Scheduled now');
 });
 it.each(['house','staff'] as const)('groups the unchanged visible %s roster by department for horizontal person rows',surface=>{
  const shifts=[['fd-one','Front Desk'],['fd-two','Front Desk'],['bar-one','Bar'],['bar-two','Bar'],['host','Activities']].map(([id,fn])=>({id,personId:id,person:id,function:fn,position:fn,date,start:'07:00',end:'14:00',active:false}));
  const data:StaffCoverage={scope:'PROPERTY',scheduleStatus:'PUBLISHED',shifts},before=structuredClone(data),html=view(data,surface);
  const department=(name:string)=>html.split(`data-coverage-department="${name}"`)[1]?.split('data-coverage-department=')[0]||'';
  for(const [fn,ids] of [['Front Desk',['fd-one','fd-two']],['Bar',['bar-one','bar-two']],['Activities',['host']]] as const){for(const id of ids)expect(department(fn)).toContain(`data-coverage-shift="${id}"`);expect(department(fn)).toContain('07:00–14:00')}
  expect(department('Night')).toContain('Fixture guard');expect(department('Night')).toContain('Schedule not set');expect(html.match(/data-coverage-department=/g)).toHaveLength(surface==='house'?5:4);expect(html.match(/data-coverage-shift=/g)).toHaveLength(5);expect(data).toEqual(before);
 });
 it('keeps the standing Night guard in one existing Night tile with no shift claim, preserving later published Night staffing separately',()=>{
  const data:StaffCoverage={scope:'PROPERTY',...coverageSchedule(state(),date)},before=structuredClone(data),html=view(data),oversight=html.slice(0,html.indexOf('data-coverage-group="house"'));
  expect(oversight).not.toContain('Fixture guard');expect(html.match(/data-standing-responsibility="night"/g)).toHaveLength(1);expect(html).toContain('Schedule not set');expect(html).not.toContain('Published Night coverage');expect(data).toEqual(before);
  data.shifts.push({id:'real-night-shift',personId:'night-person',person:'Published Night person',function:'Night',position:'Night coverage',date,start:'23:00',end:'07:00',endDate:'2026-11-11',active:false});const staffed=view(data);expect(staffed).toContain('Published Night coverage');expect(staffed).toContain('Published Night person');expect(staffed).toContain('23:00–07:00');expect(staffed).toContain('Fixture guard');expect(staffed.split('data-coverage-department="Night"')[1].split('data-coverage-department=')[0]).not.toContain('Schedule not set');expect(data.shifts.filter(r=>r.person==='Fixture guard')).toHaveLength(0);
 });
 it('shows the full daily roster including ended, current and every upcoming shift',()=>{
  vi.setSystemTime(new Date('2026-11-10T14:00:00Z'));
  const shifts=[['ended','05:00','07:00'],['current','07:00','14:00'],['next-a','11:00','16:00'],['next-b','11:00','15:00'],['later','16:00','21:00']].map(([id,start,end])=>({id,person:id,personId:id,function:'Front Desk',position:'FD',date,start,end,active:false}));
  const data:StaffCoverage={scope:'PROPERTY',scheduleStatus:'PUBLISHED',shifts,weekShifts:shifts,cleaningPositions:positions.map(({id,name})=>({id,name}))},before=structuredClone(data),html=view(data),compact=html.slice(0,html.indexOf('data-coverage-group="cleaning"'));
  for(const name of ['ended','current','next-a','next-b','later'])expect(compact).toContain(`data-coverage-shift="${name}"`);

  expect(compact).not.toContain('other dated shifts in Schedule');expect(html).toContain('href="/tools/schedule"');expect(compact).not.toContain('<span>Cleaning</span>');expect(html.match(/data-cleaning-position=/g)).toHaveLength(5);expect(data).toEqual(before);
 });
 it('distinguishes ended coverage from an unassigned department without losing the ended person',()=>{
  vi.setSystemTime(new Date('2026-11-10T18:00:00Z'));
  const ended={id:'ended',personId:'ended',person:'Finished host',function:'Activities',position:'Host',date,start:'07:00',end:'10:00',active:false};
  const html=view({scope:'PROPERTY',shifts:[ended],weekShifts:[ended]}),compact=html.split('<details')[0];
  expect(compact).toContain('Ended');expect(html).toContain('Finished host');expect(html).toContain('href="/tools/schedule"');expect(ended.person).toBe('Finished host');
 });
 it.each(['house','staff'] as const)('keeps %s coverage summary-only without a week expander or embedded roster',surface=>{
  const data:StaffCoverage={scope:'PROPERTY',scheduleStatus:'PUBLISHED',...coverageSchedule(state(),date)},before=structuredClone(data),html=view(data,surface);
  expect(html).not.toContain('<details');expect(html).not.toContain('Full week');expect(html).not.toContain('in Details');expect(html).not.toContain('2026-11-12');expect(html).toContain('href="/tools/schedule"');expect(html).toContain('Tanya');expect(html.match(/data-cleaning-position=/g)).toHaveLength(5);expect(data).toEqual(before);
 });
 it('does not direct a Staff reader without Schedule access to the removed roster or a denied destination',()=>{
  vi.setSystemTime(new Date('2026-11-10T14:00:00Z'));auth.profile.permissions=['STAFF_OVERVIEW_VIEW'];
  const shifts=[['ended','05:00','07:00'],['current','07:00','14:00'],['next','11:00','16:00'],['later','16:00','21:00']].map(([id,start,end])=>({id,personId:id,person:id,function:'Front Desk',position:'FD',date,start,end,active:false}));
  const html=view({scope:'PROPERTY',shifts,weekShifts:shifts},'staff');expect(html).toContain('current');expect(html).not.toContain('other dated');expect(html).not.toContain('href="/tools/schedule"');expect(html).not.toContain('Details');
  const ended=view({scope:'PROPERTY',shifts:[shifts[0]],weekShifts:shifts},'staff');expect(ended).toContain('ended');expect(ended).not.toContain('see Schedule');
 });
 it('uses the published dated House responsibility in the primary tile before its hours start without altering the standing link',()=>{const data:StaffCoverage={scope:'PROPERTY',scheduleStatus:'PUBLISHED',...coverageSchedule(state(),date)};data.shifts.push({id:'dated-house',personId:'dated-person',person:'Dated cover',function:'Management',position:'House responsible',date,start:'12:00',end:'20:00',active:false});const before=structuredClone(data),html=view(data),house=html.slice(html.indexOf('data-coverage-group="house"'),html.indexOf('data-coverage-group="cleaning"'));expect(house).toContain('Dated cover');expect(house).not.toContain('Tanya');expect(house).toContain('data-dated-house-responsibility');expect(house).toContain('Next scheduled');expect(house.match(/Dated cover/g)).toHaveLength(1);expect(data).toEqual(before);});
 it('keeps one black House responsible tile with standing identity, separate from a real published Management shift',()=>{const data:StaffCoverage={scope:'PROPERTY',scheduleStatus:'PUBLISHED',...coverageSchedule(state(),date)};data.shifts.push({id:'actual-manager-shift',personId:'actual-manager',person:'Scheduled manager',function:'Management',position:'Manager on Duty',date,start:'07:00',end:'14:00',active:true});const html=view(data);expect(html.split(`class="${styles.cell} ${styles.lead}"`)).toHaveLength(2);expect(html.match(/Responsible for house/g)).toHaveLength(1);expect(html).toContain('Tanya');expect(html).toContain('Standing responsibility');expect(html).toContain('Published management coverage');expect(html).toContain('Scheduled manager');expect(data.shifts.filter(row=>row.person==='Tanya')).toHaveLength(0);});
 it('keeps five stable position IDs and every dated published shift; does not mutate the source or create a schedule',()=>{const input=state(),before=structuredClone(input),data=coverageSchedule(input,date);expect(data.cleaningPositions).toEqual(positions.map(({id,name})=>({id,name})));expect(data.shifts.map(r=>r.id)).toEqual(['one','two','night']);expect(data.shifts.find(r=>r.id==='two')?.support).toBe(true);expect(data.shifts.find(r=>r.id==='night')).toMatchObject({date:'2026-11-09',endDate:date});expect(data.weekShifts.map(r=>r.id)).toContain('later');expect(data.weekShifts.map(r=>r.id)).not.toContain('draft');expect(data.weekShifts.map(r=>r.id)).not.toContain('other-week');expect(input).toEqual(before);});
 it('puts oversight first, House second and all five Cleaning positions third, without repeating a full Cleaning roster in the House row',()=>{const html=view();expect(html.match(/<section\b/g)).toHaveLength(1);expect(html.match(/data-coverage-group=/g)).toHaveLength(3);expect(html).not.toContain('published assignments for');expect(html.indexOf('data-coverage-group="oversight"')).toBeLessThan(html.indexOf('data-coverage-group="house"'));expect(html.indexOf('data-coverage-group="house"')).toBeLessThan(html.indexOf('data-coverage-group="cleaning"'));expect(html.match(/data-cleaning-position=/g)).toHaveLength(5);const house=html.slice(html.indexOf('data-coverage-group="house"'),html.indexOf('data-coverage-group="cleaning"'));expect(house).toContain('Tanya');expect(house).not.toContain('Second cleaner');expect(house).toContain('Standing responsibility');const cleaning=html.slice(html.indexOf('data-coverage-group="cleaning"'));expect(cleaning).toContain('Second cleaner');expect(cleaning).toContain('Apoyo');expect(cleaning).toContain('09:00–16:00');expect(cleaning).toContain('2026-11-09 · 23:00–07:00');expect(cleaning).toContain('No published shift for 2026-11-10');expect(html).not.toContain('<details');expect(html).not.toContain('2026-11-12');expect(html).toContain('Open Schedule');});
 it('distinguishes scheduled now, next, ended and unconfirmed dates without an attendance claim',()=>{const r=coverageSchedule(state(),date).shifts.find(r=>r.id==='one')!;expect(coverageShiftStatus(r,date,new Date('2026-11-10T12:00Z'))).toBe('Next scheduled');expect(coverageShiftStatus(r,date,new Date('2026-11-10T16:00Z'))).toBe('Scheduled now');expect(coverageShiftStatus(r,date,new Date('2026-11-11T00:00Z'))).toBe('Ended');expect(coverageShiftStatus(r,date,new Date('2026-11-11T12:00Z'))).toContain('current status unknown');expect(coverageShiftStatus({...r,date:undefined},date)).toContain('date not established');expect(coverageShiftStatus({...r,start:'',end:''},date)).toBe('Hours not set');});
 it('retains an overnight scheduled person and does not copy that person into another position',()=>{const data=coverageSchedule(state(),date);expect(coverageShiftStatus(data.shifts.find(r=>r.id==='night')!,date)).toBe('Scheduled now');const html=view(data);const cells=html.slice(html.indexOf('data-coverage-group="cleaning"'));expect(cells.match(/Fixture night/g)).toHaveLength(1);});
 it('shows limited scope honestly and does not expose the property’s five positions or standing identities without coverage access',()=>{auth.profile.permissions=['SCHEDULE_OWN_VIEW'];const html=view({scope:'OWN',shifts:[{id:'own',personId:'own-person',person:'Own person',function:'Front Desk',position:'FD',date,start:'07:00',end:'14:00',active:false}],cleaningPositions:positions.map(({id,name})=>({id,name}))});expect(html).toContain('Own person');expect(html).not.toContain('Deanna');expect(html).not.toContain('Tanya');expect(html).not.toContain('data-cleaning-position');expect(html).toContain('Full House coverage is unavailable');});
 it('does not trust an unscoped legacy caller to supply a complete property roster',()=>{auth.profile.permissions=['HOUSE_COVERAGE_VIEW','SCHEDULE_OWN_VIEW'];const html=renderToStaticMarkup(<HouseCoverage currentSource operatingDate={date} assignments={state().scheduleAssignments!} scheduleStatus="PUBLISHED"/>);expect(html).not.toContain('Second cleaner');expect(html).toContain('Full House coverage is unavailable');});
 it.each(['denied','wrong-property','unverified'])('preserves %s access',kind=>{if(kind==='denied')auth.profile.permissions=[];if(kind==='wrong-property')auth.profile.properties=['another'];if(kind==='unverified')auth.verification='VERIFICATION_UNAVAILABLE';expect(view()).toBe('');});
});

describe('dated House responsible selection',()=>{
 const lead=(patch:Record<string,unknown>={})=>({id:'dated-house',personId:'dated-person',person:'Dated cover',function:'Management',position:'House responsible',date,start:'12:00',end:'20:00',active:false,...patch});
 const data=(rows:any[],scope:'PROPERTY'|'OWN'='PROPERTY'):StaffCoverage=>({scope,scheduleStatus:'PUBLISHED',shifts:rows,weekShifts:rows});
 const tile=(html:string)=>html.slice(html.indexOf('data-coverage-group="house"'),html.indexOf('data-coverage-group="cleaning"'));
 it.each(['house','staff'] as const)('uses the same canonical Person ID and dated assignment context in %s, without duplicating the name',surface=>{const rows=[lead()],before=structuredClone(rows),html=tile(view(data(rows),surface));expect(html).toContain('data-person-id="dated-person"');expect(html).not.toContain('Tanya');expect(html.match(/Dated cover/g)).toHaveLength(1);expect(html).toContain('12:00–20:00');expect(html).not.toContain('Published management coverage');expect(rows).toEqual(before);});
 it.each([['2026-11-10T12:00:00Z','Next scheduled'],['2026-11-10T19:00:00Z','Scheduled now'],['2026-11-11T03:00:00Z','Ended']])('keeps the daily responsibility at %s without substituting current attendance', (now,status)=>{vi.setSystemTime(new Date(now));const html=tile(view(data([lead()])));expect(html).toContain('Dated cover');expect(html).not.toContain('Tanya');expect(html).toContain(status);expect(html).not.toContain('Standing responsibility');});
 it('does not use another date, an undated row or an unrelated Management position as today’s replacement',()=>{for(const r of [lead({date:'2026-11-11'}),lead({date:undefined}),lead({position:'Manager on Duty'}),lead({function:'Front Desk'})]){const html=tile(view(data([r])));expect(html).not.toContain('data-dated-house-responsibility');expect(html).toContain('Tanya');}});
 it('selects only published saved assignments and retains the original record and permanent identity',()=>{const input=state();input.scheduleAssignments!.push(row('draft-house',{function:'Management',position:'House responsible',person:'Unpublished cover',status:'DRAFT'}),row('published-house',{function:'Management',position:'House responsible',person:'Published cover',personId:'canonical-person'}));const before=structuredClone(input),html=tile(view({scope:'PROPERTY',scheduleStatus:'PUBLISHED',...coverageSchedule(input,date)}));expect(html).toContain('Published cover');expect(html).not.toContain('Unpublished cover');expect(html).not.toContain('Tanya');expect(input).toEqual(before);});
 it('preserves source qualification and does not present retained coverage as scheduled now',()=>{vi.setSystemTime(new Date('2026-11-10T19:00:00Z'));const html=renderToStaticMarkup(<HouseCoverage currentSource={false} projection={data([lead()])} operatingDate={date} assignments={[]} scheduleStatus="PUBLISHED"/>);expect(html).toContain('Last confirmed roster');expect(tile(html)).toContain('Dated cover');expect(html).not.toContain('aria-label="Scheduled now"');});
 it('shows both explicitly published people rather than choosing one by name or start time',()=>{const rows=[lead(),lead({id:'second',personId:'another-person',person:'Second dated cover',start:'15:00'})],html=tile(view(data(rows)));expect(html).not.toContain('Tanya');expect(html).toContain('Dated cover');expect(html).toContain('Second dated cover');expect(html).toContain('another-person');});
 it('uses one primary identity for repeated shifts of one Person but preserves every interval',()=>{const html=tile(view(data([lead(),lead({id:'later',start:'16:00',end:'22:00'})])));expect(html.match(/Dated cover/g)).toHaveLength(1);expect(html).toContain('12:00–20:00');expect(html).toContain('16:00–22:00');});
 it('does not promote a limited-scope shift to property-wide responsibility',()=>{auth.profile.permissions=['HOUSE_COVERAGE_VIEW','SCHEDULE_OWN_VIEW'];const html=tile(view(data([lead()],'OWN')));expect(html).not.toContain('data-dated-house-responsibility');expect(html).toContain('Full House coverage is unavailable');});
 it('preserves the existing standing-identity viewing boundary for a Schedule-only reader',()=>{auth.profile.permissions=['SCHEDULE_PROPERTY_VIEW'];const html=tile(view(data([lead()])));expect(html).not.toContain('data-dated-house-responsibility');expect(html).toContain('Standing responsibility outside current access');expect(html).toContain('Published management coverage');expect(html).toContain('Dated cover');});
 it('keeps missing hours and identity gaps truthful rather than inventing values or a Person mapping',()=>{const html=tile(view(data([lead({personId:null,start:'',end:''})])));expect(html).toContain('Dated cover');expect(html).toContain('Hours not set');expect(html).not.toContain('data-person-id="dated-person"');expect(html).not.toContain('00:00');});
 it('reopening the same saved source is stable and a newly published dated cover replaces the old display without writing either',()=>{const initial=data([lead()]),changed=data([lead({personId:'new-person',person:'New dated cover'})]),before=structuredClone(initial);expect(tile(view(initial))).toBe(tile(view(initial)));expect(tile(view(changed))).toContain('New dated cover');expect(tile(view(changed))).not.toContain('data-person-id="dated-person"');expect(tile(view(changed))).toContain('data-photo-context="dated-house"');expect(tile(view(changed))).toContain('data-photo-surface="COVERAGE"');expect(initial).toEqual(before);});
});

describe('House Maintenance coverage beside Night',()=>{
 it('retains a canonical published Maintenance shift once after Night without changing either source or Cleaning',()=>{
  const input=state();input.scheduleAssignments!.push(row('maintenance',{function:'Maintenance',position:'Maintenance',person:'Samuel fixture',personId:'canonical-maintenance',templateSlotId:'maintenance-day',start:'09:00',end:'18:00'}));
  const before=structuredClone(input),projection:StaffCoverage={scope:'PROPERTY',scheduleStatus:'PUBLISHED',...coverageSchedule(input,date)},html=view(projection);
  expect(html.indexOf('data-coverage-department="Night"')).toBeLessThan(html.indexOf('data-coverage-department="Maintenance"'));
  expect(html.match(/data-coverage-department="Maintenance"/g)).toHaveLength(1);expect(html.match(/data-coverage-shift="maintenance"/g)).toHaveLength(1);
  const maintenance=html.split('data-coverage-department="Maintenance"')[1].split('data-coverage-group="cleaning"')[0];
  expect(maintenance).toContain('canonical-maintenance');expect(maintenance).toContain('Samuel fixture');expect(maintenance).toContain('09:00–18:00');expect(maintenance).not.toContain('Fixture guard');
  const cleaning=html.split('data-coverage-group="cleaning"')[1];expect(cleaning).not.toContain('Samuel fixture');expect(html).toContain('Fixture guard');expect(input).toEqual(before);
 });
 it('shows the regular Maintenance contact separately from dated shifts',()=>{
  const house=view(),staff=view(undefined,'staff');expect(house).toContain('data-coverage-department="Maintenance"');const card=house.split('data-coverage-department="Maintenance"')[1].split('data-coverage-group="cleaning"')[0];expect(card).toContain('Samuel');expect(card).toContain('data-photo-surface="PEOPLE"');expect(card).toContain('Schedule not set');expect(card).not.toContain('Regular Maintenance contact');expect(card).not.toContain('No published assignment');expect(card).not.toContain('data-coverage-shift');
  expect(staff).not.toContain('data-coverage-department="Maintenance"');expect(staff).not.toContain(styles.maintenanceLayout);
 });
 it('shows Samuel once for his own shift and keeps a substitute’s hours attached to the substitute',()=>{
  const shift={id:'maintenance-shift',personId:'PERSON-412a02fb-4de4-47f2-a9e5-99c1a4a2320b',person:'Samuel',date,function:'Maintenance',position:'Maintenance',start:'09:00',end:'18:00',active:false};
  const own=view({scope:'PROPERTY',shifts:[shift]});expect(own.match(/Samuel/g)).toHaveLength(1);expect(own).toContain('09:00–18:00');
  const cover=view({scope:'PROPERTY',shifts:[{...shift,personId:'cover',person:'Maintenance cover'}]});
  expect(cover).toContain('Schedule not set');expect(cover).toContain('Maintenance cover');expect(cover.match(/09:00–18:00/g)).toHaveLength(1);
 });
 it('uses empty space for staffed positions and lists unfilled positions together',()=>{
  const data:StaffCoverage={scope:'PROPERTY',cleaningPositions:positions,shifts:[{id:'last-shift',personId:'fixture-jocelyn',person:'Jocelyn',date,function:'Cleaning',position:'Housekeeping 5',templateSlotId:'hk-5',start:'11:00',end:'19:00',active:false}]};
  const cleaning=view(data).split('data-coverage-group="cleaning"')[1];
  expect(cleaning.indexOf('data-cleaning-position="hk-5"')).toBeLessThan(cleaning.indexOf('data-cleaning-position="hk-1"'));
  expect(cleaning.match(/data-cleaning-position=/g)).toHaveLength(5);expect(cleaning.match(/No published shift for/g)).toHaveLength(1);
  expect(cleaning).toContain('Jocelyn');expect(cleaning).toContain('11:00–19:00');
 });
 it('does not introduce a property-wide Maintenance slot or identity into limited scope',()=>{
  auth.profile.permissions=['SCHEDULE_OWN_VIEW'];const html=view({scope:'OWN',shifts:[]});expect(html).not.toContain('data-coverage-department="Maintenance"');expect(html).not.toContain(styles.maintenanceLayout);expect(html).toContain('Full House coverage is unavailable');
 });
 it('leaves the standalone Front Desk caller layout unchanged',()=>{
  const html=renderToStaticMarkup(<HouseCoverage operatingDate={date} assignments={[]} scheduleStatus="PUBLISHED"/>);expect(html).not.toContain(styles.maintenanceLayout);expect(html).not.toContain('data-coverage-department="Maintenance"');
 });
});

describe('compact dated coverage selection',()=>{
 const shift=(id:string,start:string,end:string,extra:any={})=>({id,personId:id,person:id,function:'Front Desk',position:'FD',date,start,end,active:false,...extra});
 const now=new Date('2026-11-10T18:30:00Z');
 it('retains every overlapping current shift and all people tied at the earliest next start',()=>{
  const rows=[shift('one','07:00','14:00'),shift('two','11:00','16:00'),shift('next-one','14:00','21:00'),shift('next-two','14:00','22:00'),shift('later','16:00','21:00')],before=structuredClone(rows);
  expect(compactCoverageShifts(rows,date,now).map(r=>r.id)).toEqual(['one','two','next-one','next-two']);expect(rows).toEqual(before);
 });
 it('uses real interval boundaries rather than a stale active flag',()=>{
  const rows=[shift('ended','07:00','12:30',{active:true}),shift('starting','12:30','14:00'),shift('next','16:00','21:00')];
  expect(compactCoverageShifts(rows,date,now).map(r=>r.id)).toEqual(['starting','next']);
 });
 it('retains overnight coverage and incomplete date/hour evidence without calling it current',()=>{
  const rows=[shift('night','23:00','07:00',{date:'2026-11-09',endDate:date}),shift('unknown-date','08:00','16:00',{date:undefined}),shift('unknown-hours','','')];
  expect(compactCoverageShifts(rows,date,new Date('2026-11-10T12:00:00Z')).map(r=>r.id)).toEqual(['night','unknown-date','unknown-hours']);
  expect(coverageShiftStatus(rows[1],date,now)).toContain('date not established');expect(coverageShiftStatus(rows[2],date,now)).toBe('Hours not set');
 });
 it('does not filter historical or future dates using today’s clock',()=>{
  const rows=[shift('first','07:00','14:00'),shift('last','16:00','21:00')];
  expect(compactCoverageShifts(rows,date,new Date('2026-11-11T18:30:00Z'))).toEqual(rows);expect(coverageShiftStatus(rows[0],date,new Date('2026-11-11T18:30:00Z'))).toContain('current status unknown');
 });
});
