import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {operatingDateFor} from '@/domain/operating-day';
import {TodayContextPanel} from '@/components/HouseTodayPanels';
import {TomorrowLookAhead} from '@/components/TomorrowLookAheadBridge';

const props={operatingDate:'2026-10-27',pms:null,pmsFailed:true,weather:null,weatherFailed:true,guestIntel:null,guestIntelFailed:false,workQueue:null,workQueueAttempted:true,workState:{},blockedUnitIDs:new Set<string>()};
const coverage={expectedGuests:94,dobKnown:83,dobUnknown:11,dobCoverageStatus:'AVAILABLE',coveragePct:83/94*100,populationComplete:false,populationAsOf:'2026-10-28T06:01:00Z',dobEvidenceAsOf:'2026-10-28T06:01:00Z'};
const evidence={turnovers:14,awaitingVerification:0,birthdays:1,birthdaysTomorrow:2,birthdayActive:true,dobCoverage:coverage,birthdayEvidence:{state:'CURRENT',detail:'Confirmed birthdays; wider roster incomplete'},turnoverEvidence:{state:'CURRENT',detail:'14 canonical turnover units'},verificationEvidence:{state:'UNAVAILABLE',detail:'No saved Housekeeping work; verified readiness is not established.'}} as React.ComponentProps<typeof TodayContextPanel>['evidence'];
const next=(date:string)=>new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
const raw=(date:string)=>({ok:true as const,date,birthdays:[{guestName:'Synthetic Today'}],upcomingBirthdays:[{reservationID:'synthetic-stay',guestID:'synthetic-person',guestName:'Synthetic Tomorrow',birthdayDate:next(date),birthdayInDays:1,checkIn:'2026-10-25',checkOut:'2026-11-02'}],dobSync:{status:'PARTIAL',lastConfirmedAt:'2026-10-28T06:01:00Z'}});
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
  expect(front).toContain('Birthday calendar date · '+calendar);expect(front).toContain('Operating date · '+operating);expect(front).toContain('Synthetic Today');expect(front).toContain('additional birthdays may be unconfirmed');
  const shared=renderToStaticMarkup(<TodayContextPanel {...props} operatingDate={operating} evidence={evidence} canonicalEvidence/>);
  expect(shared).toContain('1 birthday today');expect(shared).toContain('83/94 DOBs');expect(shared).toContain('No saved Housekeeping work');expect(shared).not.toContain('Synthetic Today');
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
  expect(html).toContain('0 confirmed today');expect(html).toContain('incomplete wider DOB coverage');expect(html).toContain('83/94 DOBs');expect(html).not.toContain('button');
 });
});
