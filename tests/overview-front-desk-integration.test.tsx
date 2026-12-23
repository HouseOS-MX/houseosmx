import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {operatingDateFor} from '@/domain/operating-day';
import {TodayContextPanel} from '@/components/HouseTodayPanels';
import {TomorrowLookAhead} from '@/components/TomorrowLookAheadBridge';
import {FrontDeskDobCoverage} from '@/components/FrontDeskDobCoverage';
import {frontDeskDobCoverage} from '@/domain/front-desk-dob-coverage';
import {reconcileCurrentDobCoverage} from '@/server/cloudbeds-dob-population';

vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-owner',role:'Owner'},profile:{permissions:'ALL',properties:['8335835769864192']},verification:'AUTHENTICATED'})}));

const props={operatingDate:'2026-10-27',pms:null,pmsFailed:true,weather:null,weatherFailed:true,guestIntel:null,guestIntelFailed:false,workQueue:null,workQueueAttempted:true,workState:{},blockedUnitIDs:new Set<string>()};
const coverage={expectedGuests:94,dobKnown:83,dobUnknown:11,dobCoverageStatus:'AVAILABLE',coveragePct:83/94*100,populationComplete:false,populationAsOf:'2026-10-28T06:01:00Z',dobEvidenceAsOf:'2026-10-28T06:01:00Z'};
const evidence={turnovers:14,awaitingVerification:0,birthdays:1,birthdaysTomorrow:2,birthdayActive:true,dobCoverage:coverage,birthdayEvidence:{state:'CURRENT',detail:'Confirmed birthdays; wider roster incomplete'},turnoverEvidence:{state:'CURRENT',detail:'14 canonical turnover units'},verificationEvidence:{state:'UNAVAILABLE',detail:'No saved Housekeeping work; verified readiness is not established.'}} as React.ComponentProps<typeof TodayContextPanel>['evidence'];
const next=(date:string)=>new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
const raw=(date:string)=>({ok:true as const,date,birthdays:[{guestName:'Synthetic Today'}],upcomingBirthdays:[{reservationID:'synthetic-stay',guestID:'synthetic-person',guestName:'Synthetic Tomorrow',birthdayDate:next(date),birthdayInDays:1,checkIn:'2026-10-25',checkOut:'2026-11-02'}],dobSync:{status:'PARTIAL' as const,lastConfirmedAt:new Date().toISOString()}});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});

describe('combined shared Overview and released Front Desk presenters',()=>{
 it.each([
  ['2026-10-27T23:59:00-06:00','2026-10-27','2026-10-27'],
  ['2026-10-28T00:01:00-06:00','2026-10-27','2026-10-28'],
  ['2026-10-28T06:59:00-06:00','2026-10-27','2026-10-28'],
  ['2026-10-28T07:00:00-06:00','2026-10-28','2026-10-28']
 ])('preserves both birthday contracts at %s',(instant,operating,calendar)=>{
  vi.useFakeTimers();vi.setSystemTime(new Date(instant));vi.stubGlobal('fetch',vi.fn());
  expect(operatingDateFor()).toBe(operating);expect(birthdayCalendarDate(new Date().toISOString())).toBe(calendar);
  const front=renderToStaticMarkup(<TodayContextPanel {...props} operatingDate={operating} guestIntel={raw(calendar) as never} birthdayCalendarDate={calendar} birthdayEvidenceMessage="additional birthdays may be unconfirmed" dateLabelBasis="operating"/>);
  expect(front).toContain('Birthday calendar date · '+calendar);expect(front).not.toContain('Operating date ·');expect(front).toContain('Mexico City · '+instant.slice(11,16));expect(front).toContain('Synthetic Today');expect(front).toContain('additional birthdays may be unconfirmed');
  const shared=renderToStaticMarkup(<TodayContextPanel {...props} operatingDate={operating} evidence={evidence} canonicalEvidence/>);
  expect(shared).toContain('Mexico City · '+instant.slice(11,16));expect(shared).not.toContain('Operating date ·');
  expect(shared).toContain('1 birthday today');expect(shared).toContain('83/94 DOBs');expect(shared).toContain('Turnover units</span><b>14</b></div>');expect(shared).not.toContain('Synthetic Today');
  const projection={date:next(operating),birthdayDate:next(calendar),items:[],birthdays:2};
  const aggregate=renderToStaticMarkup(<TomorrowLookAhead baseDate={operating} projection={projection} guestIntel={null} guestFailed={false}/>);
  expect(aggregate).toContain('2 confirmed birthday stays');expect(aggregate).toContain(next(operating).slice(5));expect(aggregate).not.toMatch(/Synthetic Tomorrow|reservationID|guestName|birthDate/);
  const detail=renderToStaticMarkup(<TomorrowLookAhead tools={{calendarEvents:[]} as never} baseDate={operating} birthdayBaseDate={calendar} birthdayIncomplete guestIntel={raw(calendar)} guestFailed={false}/>);
  expect(detail).toContain('Synthetic Tomorrow');expect(detail).toContain('additional birthdays may be unconfirmed');
  if(operating!==calendar){expect(aggregate).toContain('birthdays '+next(calendar).slice(5));expect(detail).toContain('Programming · '+next(operating)+' / Birthdays · '+next(calendar))}
  expect(fetch).not.toHaveBeenCalled();
 });
 it('does not turn unavailable aggregate birthday evidence into a zero or expose raw guest fields',()=>{
  const html=renderToStaticMarkup(<TomorrowLookAhead baseDate="2026-10-27" projection={{date:'2026-10-28',birthdayDate:'2026-10-29',items:[],birthdays:null}} guestIntel={null} guestFailed/>);
  expect(html).toContain('birthday count unavailable');expect(html).not.toContain('or confirmed birthday stay');expect(html).not.toMatch(/guestName|birthDate|reservationID/);
 });
 it('retains released Front Desk wrong-date denial with the merged presenter',()=>{
  const html=renderToStaticMarkup(<TomorrowLookAhead tools={{calendarEvents:[]} as never} baseDate="2026-10-27" birthdayBaseDate="2026-10-28" birthdayIncomplete guestIntel={raw('2026-10-27')} guestFailed/>);
  expect(html).not.toContain('Synthetic Tomorrow');expect(html).toContain('birthday evidence incomplete');expect(html).not.toContain('or birthday stay tomorrow.');
 });
 it('shows authorized aggregate zero with coverage qualification and no detail action',()=>{
  const html=renderToStaticMarkup(<TodayContextPanel {...props} canonicalEvidence evidence={{...evidence,birthdays:0,birthdaysTomorrow:0,birthdayActive:false,birthdayEvidence:{state:'CURRENT',detail:'0 confirmed birthdays; incomplete wider DOB coverage'}} as never}/>);
  expect(html).toContain('No birthday alert');expect(html).toContain('incomplete wider DOB coverage');expect(html).toContain('83/94 DOBs');expect(html).not.toContain('button');
 });
});

describe('released Front Desk cake and canonical Overview cake integration',()=>{
 const stamp='2026-10-28T16:00:00Z';
 const canonical=()=>reconcileCurrentDobCoverage({population:{date:'2026-10-28',asOf:stamp,authoritative:true,expectedGuests:10,stays:[{reservationID:'SYNTHETIC-STAY',guestCount:10}]},guests:Array.from({length:8},(_,i)=>({reservationID:'SYNTHETIC-STAY',guestID:'SYNTHETIC-'+i,guestName:'Synthetic private guest '+i,status:'checked_in',birthDate:i<6?'2000-01-01':null,checkIn:'2026-10-27',checkOut:'2026-10-30'})) as never,source:{status:'PARTIAL',populationComplete:false,observedPopulation:8,lastAttemptAt:stamp,evidenceAsOf:stamp}}).coverage;
 const source=(date='2026-10-28',now=Date.parse(stamp))=>({value:{date,birthdays:[],upcomingBirthdays:[]},coverage:frontDeskDobCoverage({date,guestDataCoverage:{dobCoverage:canonical()}} as never,'2026-10-28',now),refreshFailed:false}) as never;
 it('renders the same canonical population once on each intended surface without a second source read',()=>{
  vi.stubGlobal('fetch',vi.fn());const c=canonical(),shared=renderToStaticMarkup(<TodayContextPanel {...props} canonicalEvidence evidence={{...evidence,dobCoverage:c} as never}/>),front=renderToStaticMarkup(<TodayContextPanel {...props} birthdayCalendarDate="2026-10-28" frontDeskBirthdayCoverage={<FrontDeskDobCoverage source={source()} calendarDate="2026-10-28"/>}/>);
  for(const html of [shared,front]){expect(html).toContain('6/10 DOBs');expect(html).toContain('2 missing DOBs · 2 missing guest profiles');expect(html).not.toContain('Synthetic private guest')}
  expect(shared.match(/data-houseos-dob-cake=/g)).toHaveLength(1);expect(shared).not.toContain('data-frontdesk-dob-cake');expect(front.match(/data-frontdesk-dob-cake=/g)).toHaveLength(1);expect(front).not.toContain('data-houseos-dob-cake');expect(front).not.toContain('CANONICAL_SERVER');expect(front).toContain('2 missing DOBs');expect(front).toContain('2 missing guest profiles');expect(fetch).not.toHaveBeenCalled();
 });
 it('retains canonical authority and one cake when a caller accidentally supplies both interfaces',()=>{
  const html=renderToStaticMarkup(<TodayContextPanel {...props} canonicalEvidence evidence={evidence} frontDeskBirthdayCoverage={<div data-frontdesk-dob-cake="true">Unexpected Front Desk slot</div>}/>);
  expect(html.match(/data-houseos-dob-cake=/g)).toHaveLength(1);expect(html).toContain('CANONICAL_SERVER');expect(html).not.toContain('Unexpected Front Desk slot');expect(html).not.toContain('data-frontdesk-birthday-cell');
 });
 it('does not bypass the canonical birthday permission gate through the optional Front Desk slot',()=>{
  const html=renderToStaticMarkup(<TodayContextPanel {...props} canonicalEvidence birthdayAllowed={false} evidence={evidence} frontDeskBirthdayCoverage={<div>Unexpected Front Desk slot</div>}/>);
  expect(html).not.toContain('data-houseos-dob-cake');expect(html).not.toContain('Unexpected Front Desk slot');
 });
 it.each([['wrong-date','2026-10-27',Date.parse(stamp)],['expired','2026-10-28',Date.parse(stamp)+600001]])('does not present %s Front Desk coverage as current',(_kind,date,now)=>{
  const html=renderToStaticMarkup(<TodayContextPanel {...props} frontDeskBirthdayCoverage={<FrontDeskDobCoverage source={source(date as string,now as number)} calendarDate="2026-10-28"/>}/>);
  expect(html).toContain('DOB coverage unavailable');expect(html).not.toContain('6/10 DOBs');expect(html.match(/data-frontdesk-dob-cake=/g)).toHaveLength(1);
 });
});
