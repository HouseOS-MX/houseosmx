import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import type {CoverageShift,StaffCoverage} from '@/domain/staff-overview';
const access=vi.hoisted(()=>({profile:{permissions:'ALL',properties:['8335835769864192']} as any,verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({...access,user:{id:'fixture-user',role:'Owner'}})}));
vi.mock('@/components/StaffIdentity',()=>({StaffIdentity:({name,nameSuffix,context}:any)=><span data-fixture-identity={context?'published':'standing'}>{name}{nameSuffix}</span>}));
vi.mock('@/components/StandingResponsibilities',()=>({StandingResponsibilities:({render}:any)=>render({oversight:null,house:<span>Standing House</span>,night:<span>Standing Night</span>,feedback:null})}));
import {HouseCoverage} from '@/components/HouseCoverage';
import {HouseProgrammingPanel} from '@/components/HouseTodayPanels';
const date='2026-11-24';
const row=(id:string,patch:Partial<CoverageShift>={}):CoverageShift=>({id,personId:'person-a',person:'Fixture host',function:'Bar',position:'Bar support · Tuesday early',templateSlotId:'bar-support',date,start:'17:00',end:'18:00',active:false,...patch});
const split=()=>[row('early'),row('late',{position:'Bar volunteer coverage',templateSlotId:'bar-volunteer',start:'19:00',end:'00:00',endDate:'2026-11-25',support:true})];
function render(rows=split(),patch:Partial<StaffCoverage>={},props:Partial<React.ComponentProps<typeof HouseCoverage>>={}){return renderToStaticMarkup(<HouseCoverage operatingDate={date} assignments={[]} projection={{scope:'PROPERTY',shifts:rows,...patch}} scheduleStatus="PUBLISHED" currentSource {...props}/>);}
const identities=(html:string)=>html.match(/data-fixture-identity="published"/g)?.length??0;
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-25T00:30:00Z'));access.profile={permissions:'ALL',properties:['8335835769864192']};access.verification='AUTHENTICATED';});
afterEach(()=>vi.useRealTimers());
describe('split coverage presentation without assignment changes',()=>{
 it('counts only published-shift identities while retaining the separate regular Maintenance contact',()=>{const html=render();expect(identities(html)).toBe(1);expect(html.match(/data-fixture-identity="standing"/g)).toHaveLength(1);expect(html).toContain('Samuel');expect(html).toContain('Schedule not set');});
 it('shows one identity while preserving both source IDs, the gap, Apoyo and midnight end date',()=>{const rows=split(),before=structuredClone(rows),html=render(rows);expect(identities(html)).toBe(1);expect(html).toContain('data-coverage-shift="early"');expect(html).toContain('data-coverage-shift="late"');expect(html).toContain('17:00–18:00');expect(html).toContain('19:00–00:00');expect(html).not.toContain('17:00–00:00');expect(html).toContain('aria-label="Nov 24–25 · 19:00–00:00"');expect(html).not.toContain('(+1d)');expect(html).toContain('Apoyo');expect(html).toContain('Support · Tuesday early');expect(html).not.toContain('Volunteer');expect(html).toContain('Ended');expect(html).toContain('Next scheduled');expect(rows).toEqual(before);});
 it.each([['2026-11-24T23:30:00Z',1,'Next scheduled'],['2026-11-25T00:30:00Z',0,'Next scheduled'],['2026-11-25T01:30:00Z',1,'Ended']])('retains per-segment scheduling at %s rather than treating the gap as attendance',(at,active,other)=>{vi.setSystemTime(new Date(at));const html=render();expect(identities(html)).toBe(1);expect(html.match(/aria-label="Scheduled now"/g)?.length??0).toBe(active);expect(html).toContain(other);});
 it.each([{personId:'person-b'},{function:'Front Desk'},{position:''},{date:'2026-11-25'},{personId:null},{personId:'not a valid ID'},{date:undefined},{start:'',end:''}])('does not combine distinct or unestablished context %j',patch=>{const rows=split();rows[1]={...rows[1],...patch};expect(identities(render(rows))).toBe(2);});
 it('groups Cleaning segments only inside the same existing position and preserves empty positions',()=>{const rows=split().map(r=>({...r,function:'Cleaning',position:'Common areas',templateSlotId:'common'}));const html=render(rows,{cleaningPositions:[{id:'common',name:'Common areas'},{id:'rooms',name:'Rooms'}]});expect(identities(html)).toBe(1);expect(html).toContain('data-cleaning-position="rooms"');expect(html).toContain('No published shift for 2026-11-24');expect(html).toContain('data-coverage-shift="late"');});
 it('never moves the same cleaner between existing position cells or groups unbound additional work',()=>{const rows=split().map((r,i)=>({...r,function:'Cleaning',position:i?'Rooms':'Common areas',templateSlotId:i?'rooms':'common'}));expect(identities(render(rows,{cleaningPositions:[{id:'common',name:'Common areas'},{id:'rooms',name:'Rooms'}]}))).toBe(2);expect(identities(render(rows,{cleaningPositions:[]}))).toBe(2);});
 it('does not group Management or alter the standing/daily responsibility selection',()=>{const html=render(split().map(r=>({...r,function:'Management',position:'Duty manager'})));expect(identities(html)).toBe(2);expect(html).toContain('Standing House');expect(html).toContain('Published management coverage');});
 it('retains source/date uncertainty without a scheduled-now marker',()=>{const html=render(split(),{},{currentSource:false});expect(identities(html)).toBe(1);expect(html).toContain('Last confirmed roster');expect(html).not.toContain('aria-label="Scheduled now"');vi.setSystemTime(new Date('2026-11-25T18:00:00Z'));const dated=render();expect(dated).toContain('Current shift status is not established');expect(dated).not.toContain('aria-label="Scheduled now"');});
 it.each(['wrong-property','unverified'])('does not disclose grouped identities for %s',kind=>{if(kind==='wrong-property')access.profile.properties=['other'];else access.verification='VERIFICATION_UNAVAILABLE';expect(render()).toBe('');});
});
describe('Calendar meaning remains distinct from published staffing',()=>{
 it('keeps the generic recorded label and Calendar owner without inventing staffing or a venue-validation action',()=>{const rows=[{id:'activity',type:'ACTIVITY' as const,title:'Fixture activity',start:'19:00',end:'21:00',location:'Guest activity',owner:'Calendar owner',readiness:'UNKNOWN'}],before=structuredClone(rows);const programming=renderToStaticMarkup(<HouseProgrammingPanel rows={rows} operatingDate={date} eventPreflight={{}}/>),coverage=render([]);expect(programming).toContain('Calendar location · as recorded');expect(programming).toContain('Guest activity');expect(programming).toContain('Calendar owner');expect(programming).toContain('Activity owner · Calendar');expect(programming).not.toMatch(/Venue to confirm|Venue not specified/);expect(programming).toContain('href="/tools/calendar"');expect(coverage).toContain('Activities staffing');expect(coverage).toContain('No published Activities shift');expect(coverage).not.toContain('Calendar owner');expect(rows).toEqual(before);});
 it('keeps missing/unavailable and restricted navigation truthful',()=>{const html=renderToStaticMarkup(<HouseProgrammingPanel rows={null} operatingDate={date} eventPreflight={{}} calendarAccess={false}/>);expect(html).toContain('House programming unavailable');expect(html).not.toContain('Calendar activity owner');expect(html).not.toContain('/tools/calendar');});
});

it('matches readiness by occurrence when two dates use the same event title',()=>{
 const rows=[{id:'current',title:'Repeat',type:'EVENT' as const,start:'19:00',end:'21:00',location:'Bar',owner:'Lead',readiness:'UNKNOWN'}];
 const card=(eventId:string,ready:boolean)=>renderToStaticMarkup(<HouseProgrammingPanel rows={rows} operatingDate={date} eventPreflight={{}} preflights={[{kind:'EVENT',name:'Repeat',eventId,ready}]}/>);
 expect(card('earlier',true)).toContain('Lead · Unconfirmed');
 expect(card('current',true)).toContain('Lead · Ready');
 expect(card('current',false)).toContain('Lead · Incomplete');
 rows[0].readiness='BLOCKER';
 expect(card('current',true)).toContain('Lead · BLOCKER');
});
