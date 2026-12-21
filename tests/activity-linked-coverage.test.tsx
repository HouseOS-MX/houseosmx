import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import type {ScheduleAssignment} from '@/domain/tools';
import {coverageSchedule} from '@/domain/house-coverage';
import type {CoverageActivityOwnerSource} from '@/domain/coverage-activity-owner';
const auth=vi.hoisted(()=>({user:{id:'synthetic-reader',role:'Owner'},profile:{permissions:'ALL',properties:['8335835769864192']} as any,verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>auth}));
vi.mock('@/components/StandingResponsibilities',()=>({StandingResponsibilities:({render}:any)=>render({oversight:null,house:null,night:null,feedback:null})}));
import {HouseCoverage} from '@/components/HouseCoverage';
const date='2026-12-02',property='8335835769864192',id='synthetic-karaoke',at=date+'T16:00:00Z';
const assignment=(patch:Partial<ScheduleAssignment>={}):ScheduleAssignment=>({id:'synthetic-shift',personId:'synthetic-person',person:'Thieyacine',date,function:'Activities',position:'Activity host',start:'19:45',end:'23:00',location:'Rooftop',status:'PUBLISHED',activityId:id,...patch});
function source(owner='Event Lead'):CoverageActivityOwnerSource{return{propertyId:property,date,section:{state:'CURRENT',asOf:at,source:'Synthetic published source',data:[{id,type:'ACTIVITY',title:'Karaoke',start:'18:00',end:'23:00',location:'Rooftop',owner,readiness:'UNKNOWN',activityBrief:{source:'PUBLISHED_DATED_BRIEF',propertyId:property,date,eventId:id,status:'PUBLISHED',owner}}]}}}
function coverage(rows=[assignment()],s=source(),currentSource=true){return renderToStaticMarkup(<HouseCoverage operatingDate={date} currentSource={currentSource} assignments={[]} projection={{scope:'PROPERTY',scheduleStatus:'PUBLISHED',...coverageSchedule({scheduleAssignments:rows},date)}} scheduleStatus="PUBLISHED" activitySource={s}/>);}
function view(rows=[assignment()],s=source(),currentSource=true){return coverage(rows,s,currentSource).split('data-coverage-department="Activities"')[1]?.split('data-coverage-department=')[0]||'';}
const barback=assignment({id:'support',personId:'bar-person',person:'Uriel J',function:'Bar',position:'Barback',start:'21:00',end:'05:00',endDate:'2026-12-03',activityId:undefined});
it.each(['Barback','Barback · Dec 2'])('uses the generic lead space for %s while retaining the activity host and other Bar staff',position=>{
 const rows=[assignment({person:'Hope Y'}),{...barback,position},assignment({...barback,id:'bar',personId:'second-person',person:'Bartender',position:'Bar closing'})];
 const html=coverage(rows,source('Event Leads')),activity=view(rows,source('Event Leads'));
 expect(html.match(/data-coverage-shift="support"/g)).toHaveLength(1);
 expect(html.split('data-coverage-department="Activities"')[0]).toContain('Bartender');
 expect(activity).not.toContain('Event Leads');
 expect(activity).toContain('Barback');expect(activity).toContain('Uriel J');expect(activity).toContain('21:00–05:00');
 expect(activity.indexOf('Hope Y')).toBeGreaterThan(activity.indexOf('Uriel J'));
 expect(activity).toContain('Karaoke · 19:45–23:00');
});
it('groups consecutive overnight shifts without losing either date or duplicating the person',()=>{
 const prior={...barback,id:'previous',date:'2026-12-01',endDate:date};
 const html=view([assignment(),prior,barback],source('Event Leads'));
 expect(html.match(/>Uriel J</g)).toHaveLength(1);
 expect(html).toContain('data-coverage-shift="previous"');
 expect(html).toContain('data-coverage-shift="support"');
 expect(html).toContain('Ended');expect(html).toContain('Next scheduled');
});
it('shows an overnight barback once in Bar with both dated shifts when the activity has a named lead',()=>{
 const prior={...barback,id:'previous',date:'2026-12-01',endDate:date,position:'Barback · Dec 1'};
 const rows=[assignment(),barback,prior,{...barback,id:'another',personId:'another-person',person:'Other bartender',position:'Bar closing'}];
 const html=coverage(rows,source('Jorge'));
 const bar=html.split('data-coverage-department="Bar"')[1].split('data-coverage-department=')[0];
 expect(bar.match(/>Uriel J</g)).toHaveLength(1);
 expect(bar).toContain('data-coverage-shift="previous"');
 expect(bar).toContain('data-coverage-shift="support"');
 expect(bar.indexOf('data-coverage-shift="previous"')).toBeLessThan(bar.indexOf('data-coverage-shift="support"'));
 expect(bar).toContain('Ended');expect(bar).toContain('Next scheduled');
 expect(bar).toContain('Other bartender');expect(view(rows,source('Jorge'))).toContain('Jorge');
});
it('keeps named leads, unmatched assignments and stale coverage separate from Bar',()=>{
 for(const [rows,s,current] of [
  [[assignment(),barback],source('Ellie'),true],
  [[assignment({activityId:'other'}),barback],source('Event Leads'),true],
  [[assignment(),barback],source('Event Leads'),false],
 ] as const){
  expect(view([...rows],s,current)).not.toContain('Uriel J');
  expect(coverage([...rows],s,current)).toContain('Uriel J');
  if(s.section!.data![0].owner==='Ellie')expect(view([...rows],s,current)).toContain('Ellie');
  else expect(view([...rows],s,current)).not.toContain('Event Leads');
 }
 expect(coverage([assignment(),{...barback,status:'DRAFT'}],source('Event Leads'))).not.toContain('Uriel J');
});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date(at));auth.profile={permissions:'ALL',properties:[property]};auth.verification='AUTHENTICATED';vi.stubGlobal('fetch',vi.fn(()=>{throw Error('No new source read or write')}))});afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});
it('shows the same explicitly linked Karaoke shift once, retaining exact hours/status and not expanding to event start',()=>{const rows=[assignment()],s=source(),before=JSON.stringify({rows,s}),html=view(rows,s);expect(html).not.toContain('Event Lead');expect(html).not.toContain('data-coverage-activity-owner');expect(html.match(/data-coverage-shift=/g)).toHaveLength(1);expect(html).toContain('Thieyacine');expect(html).toContain('Karaoke · 19:45–23:00');expect(html).toContain('Next scheduled');expect(html).not.toContain('18:00');expect(JSON.stringify({rows,s})).toBe(before);expect(fetch).not.toHaveBeenCalled()});
it.each(['missing-link','other-event','other-day','draft','other-function','missing-person','invalid-hours'])('hides the generic role without inventing a linked shift for %s',kind=>{const row=assignment();if(kind==='missing-link')delete row.activityId;if(kind==='other-event')row.activityId='different';if(kind==='other-day')row.date='2026-12-03';if(kind==='draft')row.status='DRAFT';if(kind==='other-function')row.function='Bar';if(kind==='missing-person')row.person=' ';if(kind==='invalid-hours')row.start='TBD';expect(view([row])).not.toContain('Event Lead');expect(view([row])).not.toContain('Karaoke · ')});
it.each(['Event Lead','Event Leads','  EVENT   lead  '])('omits the %s placeholder for Trivia with no scheduled host',owner=>{
 const s=source(owner),event=s.section!.data![0];event.title='Trivia';
 for(const brief of [true,false]){
  if(!brief)delete event.activityBrief;
  const before=structuredClone(s),html=view([],s);
  expect(html).not.toContain('data-coverage-activity-owner');
  expect(html).not.toContain('Trivia');
  expect(html).toContain('No published Activities shift');
  expect(s).toEqual(before);
 }
});
it('keeps an unlinked, named Activities shift without the generic lead tile',()=>{
 const html=view([assignment({activityId:undefined})]);
 expect(html).not.toContain('data-coverage-activity-owner');
 expect(html).toContain('Thieyacine');expect(html).toContain('19:45–23:00');
});
it('preserves a named official lead alongside separately scheduled coverage and named brief-only coverage',()=>{const html=view([assignment()],source('Ellie'));expect(html).toContain('Ellie');expect(html).toContain('Thieyacine');expect(html).toContain('Activity lead · Karaoke');expect(view([],source('Ellie'))).toContain('Ellie')});
it('does not suppress an explicitly Person-bound lead even when its display text resembles a role',()=>{const s=source();s.section!.data![0].activityBrief!.personId='synthetic-named-role';expect(view([assignment()],s)).toContain('Event Lead')});
it.each(['LAST_CONFIRMED','INCOMPLETE','wrong-date','wrong-property','unconfirmed-roster'])('retains existing source/fallback handling for %s',kind=>{const s=source();if(kind==='LAST_CONFIRMED'||kind==='INCOMPLETE')s.section!.state=kind;if(kind==='wrong-date')s.date='2026-12-01';if(kind==='wrong-property')s.propertyId='other';const html=view([assignment()],s,kind!=='unconfirmed-roster');if(kind==='wrong-date'||kind==='wrong-property')expect(html).toContain('unavailable');else expect(html).not.toContain('Event Lead');expect(html).toContain('19:45–23:00')});
it('preserves other events and unmatched staffing without borrowing the selected activity title',()=>{const html=view([assignment(),assignment({id:'other-shift',personId:'other-person',person:'Sophie',activityId:'other-event',start:'17:00',end:'18:00'})]);expect(html).toContain('Sophie');expect(html).toContain('17:00–18:00');expect(html.match(/Karaoke · /g)).toHaveLength(1);expect(html.match(/data-coverage-shift=/g)).toHaveLength(2)});
it('retains the activity link on both authorized day and week projections without changing assignment values',()=>{const rows=[assignment()],before=JSON.stringify(rows),c=coverageSchedule({scheduleAssignments:rows},date);expect(c.shifts[0].activityId).toBe(id);expect(c.weekShifts[0].activityId).toBe(id);expect(c.shifts[0]).toMatchObject({start:'19:45',end:'23:00',personId:'synthetic-person'});expect(JSON.stringify(rows)).toBe(before)});
it('does not expose coverage to a different property or unverified account',()=>{auth.profile.properties=['other'];expect(view()).toBe('');auth.profile.properties=[property];auth.verification='VERIFICATION_UNAVAILABLE';expect(view()).toBe('')});
