// Producer regression: scheduled refresh capability; saved-only reads are covered separately.
vi.mock('@/server/live-source-policy',async original=>({...await original<typeof import('@/server/live-source-policy')>(),liveSourceRefreshAllowed:()=>true}));
import {beforeEach,describe,expect,it,vi} from 'vitest';
import {dobGuest,dobSnapshot,dobToday,date,at} from './fixtures/dob-population';
import {projectCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';
import {calculateGuestDataCoverage} from '@/server/guest-data-completeness-control';
import {evaluateDobThreeS} from '@/server/dob-three-s';
import {reservationGuestSignals} from '@/server/cloudbeds-inhouse-guest-roster';

const state=vi.hoisted(()=>({documents:new Map<string,any>(),roster:vi.fn(),birthdays:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:async(scope:string)=>state.documents.get(scope)??null,saveSharedDocument:async(scope:string,value:unknown,revision:number)=>{const prior=state.documents.get(scope);if((prior?.revision??0)!==revision)return{ok:false,current:prior};const document={state:value,revision:revision+1};state.documents.set(scope,document);return{ok:true,document};}}));
vi.mock('@/server/cloudbeds-inhouse-guest-roster',async original=>({...await original<any>(),getCloudbedsInHouseGuestRoster:state.roster}));
vi.mock('@/server/cloudbeds-birthday-horizon',()=>({getCloudbedsBirthdayHorizon:state.birthdays}));
const rows=()=>Array.from({length:100},(_,i)=>dobGuest(String(i),i<95?'1990-01-01':null,{checkIn:'2026-10-02'}));
beforeEach(()=>{state.documents.clear();state.roster.mockReset();state.birthdays.mockReset();vi.useRealTimers();});

describe('Simple DOB operator model over one current roster',()=>{
 it('100 current guests / 95 DOBs yields 95%, five named rows, and matching GDC/Three-S despite a partial profile attempt',()=>{
  const guests=rows(),snapshot=dobSnapshot(guests,{complete:false}),projection=projectCurrentDobCoverage(dobToday(guests),snapshot);
  expect(projection.coverage).toMatchObject({expectedGuests:100,dobKnown:95,dobUnknown:5,coveragePct:95,dobCoverageStatus:'AVAILABLE'});
  expect(projection.missingGuests).toHaveLength(5);expect(projection.missingGuests.every(g=>!g.birthDate&&g.status==='checked_in')).toBe(true);
  const coverage=calculateGuestDataCoverage({guests:projection.guests,expectedGuests:100,nationalities:{countries:[],totalGuests:100,representedGuests:100,unknownGuests:0},dobCoverage:projection.coverage});
  expect(coverage.dobUnknown).toBe(projection.missingGuests.length);
  expect(evaluateDobThreeS(snapshot,at,projection)).toMatchObject({eligibleGuests:100,present:95,missing:5,unknown:0,coverage:.95});
 });
 it('checkout removes the exact missing guest, then check-ins with and without DOB change the correct values',()=>{
  const guests=rows(),snapshot=dobSnapshot(guests,{complete:false});
  const afterCheckout=guests.slice(0,99),p=projectCurrentDobCoverage(dobToday(afterCheckout),snapshot);
  expect(p.coverage).toMatchObject({expectedGuests:99,dobKnown:95,dobUnknown:4});expect(p.missingGuests.some(g=>g.guestID==='99')).toBe(false);
  const withDob=[...afterCheckout,dobGuest('arrival-with')],yes=projectCurrentDobCoverage(dobToday(withDob),snapshot,[dobGuest('arrival-with')]);
  expect(yes.coverage).toMatchObject({expectedGuests:100,dobKnown:96,dobUnknown:4});
  const withoutDob=[...afterCheckout,dobGuest('arrival-without',null)],no=projectCurrentDobCoverage(dobToday(withoutDob),snapshot,[dobGuest('arrival-without',null)]);
  expect(no.coverage).toMatchObject({expectedGuests:100,dobKnown:95,dobUnknown:5});expect(no.missingGuests.some(g=>g.guestID==='arrival-without')).toBe(true);
 });
 it('excludes checked-out and future arrivals while retained departed DOB cannot inflate the numerator',()=>{
  const guests=rows(),extra=[dobGuest('departed',undefined,{status:'checked_out'}),dobGuest('future',null,{status:'confirmed',checkIn:'2026-10-04'})];
  const projection=projectCurrentDobCoverage(dobToday(guests),dobSnapshot([...guests,...extra],{complete:false}),extra);
  expect(projection.coverage).toMatchObject({expectedGuests:100,dobKnown:95,dobUnknown:5});expect(projection.guests).toHaveLength(100);
 });
 it('includes unresolved headcount as not captured without inventing guest names',()=>{
  const guests=rows().slice(0,99),projection=projectCurrentDobCoverage(dobToday(guests,1),dobSnapshot(guests,{complete:false}));
  expect(projection.coverage).toMatchObject({expectedGuests:100,populationComplete:false,dobKnown:95,dobUnknown:5,coveragePct:95});expect(projection.guests).toHaveLength(99);expect(projection.missingGuests).toHaveLength(4);
 });
 it.each([0,9])('keeps capture coverage across actual Mexico City midnight and process reload with %i unresolved positions',async extra=>{
  const guests=rows(),prior=dobSnapshot(guests,{serviceDate:'2026-10-02',stamp:'2026-10-03T05:55:00Z',complete:false,expected:100+extra});
  state.documents.set('canonical:8335835769864192:guest-dob-birthdays-2026-10-02-v1',{state:prior,revision:7});
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-03T05:59:59Z'));
  const module=await import('@/server/cloudbeds-dob-snapshot');
  const before=await module.readCloudbedsDobSnapshot('2026-10-02');
  vi.setSystemTime(new Date('2026-10-03T06:00:01Z'));
  expect(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City'}).format(new Date())).toBe('2026-10-03');
  const after=await module.readCloudbedsDobSnapshot(date);
  const beforeCoverage=projectCurrentDobCoverage(dobToday(guests,extra,at,'2026-10-02'),before).coverage,afterCoverage=projectCurrentDobCoverage(dobToday(guests,extra),after).coverage;
  expect(afterCoverage).toMatchObject({expectedGuests:100+extra,dobKnown:95,dobUnknown:5+extra,dobCoverageStatus:'AVAILABLE'});expect(afterCoverage.coveragePct).toBe(beforeCoverage.coveragePct);
  const diagnostics=prior.roster.diagnostics;
  state.roster.mockResolvedValue({guests:guests.slice(0,33).map(g=>({...g,birthDate:null})),evidence:{},populationComplete:false,diagnostics:{dob:diagnostics}});
  state.birthdays.mockResolvedValue({guests:[],diagnostics,populationComplete:false});
  const saved=await module.getCloudbedsDobSnapshot({date,horizonEnd:'2026-10-09',fallbackGuests:guests,expectedGuests:100+extra});
  expect(saved.roster.guests.filter(g=>g.birthDate)).toHaveLength(95);
  expect(state.documents.has('canonical:8335835769864192:guest-dob-current-v1')).toBe(true);
  vi.resetModules();const reloaded=await import('@/server/cloudbeds-dob-snapshot');
  const next=await reloaded.readCloudbedsDobSnapshot('2026-10-04');
  expect(projectCurrentDobCoverage(dobToday(guests,extra,at,'2026-10-04'),next).coverage).toMatchObject({expectedGuests:100+extra,dobKnown:95,dobUnknown:5+extra,coveragePct:95/(100+extra)*100});
 });
 it('parses named object-shaped reservation guestList and excludes explicit future/check-out guest states',()=>{
  const result=reservationGuestSignals({reservationID:'r',status:'checked_in',startDate:'2026-10-02',endDate:'2026-10-06',guestList:{one:{guestID:'one',guestFirstName:'Synthetic',guestLastName:'One'},two:{guestID:'two',guestFirstName:'Synthetic',guestLastName:'Two'},out:{guestID:'out',guestFirstName:'Synthetic',status:'checked_out'},future:{guestID:'future',guestFirstName:'Synthetic',status:'not_checked_in'},anonymous:{guestID:'no-name'}}});
  expect(result.map(g=>g.guestID)).toEqual(['one','two']);expect(result.every(g=>g.reservationID==='r')).toBe(true);
 });
 it('migrates a legacy midnight drop without resurrecting an authoritative removal',async()=>{
  const guests=rows(),previous=dobSnapshot(guests,{serviceDate:'2026-10-02',stamp:'2026-10-03T05:55:00Z'}),current=dobSnapshot(guests.map((g,i)=>i>=82?{...g,birthDate:null}:g),{complete:false,evidence:{'g:84':'DOB_ABSENT_CONFIRMED'}});
  state.documents.set('canonical:8335835769864192:guest-dob-birthdays-2026-10-02-v1',{state:previous,revision:1});state.documents.set('canonical:8335835769864192:guest-dob-birthdays-2026-10-03-v1',{state:current,revision:1});
  const {readCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot'),snapshot=await readCloudbedsDobSnapshot(date);
  expect(projectCurrentDobCoverage(dobToday(guests),snapshot).coverage).toMatchObject({dobKnown:94,dobUnknown:6});expect(snapshot?.roster.guests.find(g=>g.guestID==='84')?.birthDate).toBeNull();
 });
 it('keeps the date-independent current roster when both provider calls fail on the first new-date refresh',async()=>{
  const guests=rows(),previous=dobSnapshot(guests,{serviceDate:'2026-10-02',stamp:'2026-10-03T05:55:00Z'});
  state.documents.set('canonical:8335835769864192:guest-dob-current-v1',{state:previous,revision:2});state.roster.mockRejectedValue(new Error('Synthetic timeout'));state.birthdays.mockRejectedValue(new Error('Synthetic timeout'));
  const {getCloudbedsDobSnapshot}=await import('@/server/cloudbeds-dob-snapshot'),snapshot=await getCloudbedsDobSnapshot({date,horizonEnd:'2026-10-09',fallbackGuests:[],expectedGuests:100});
  expect(snapshot.date).toBe(date);expect(snapshot.status).toBe('FAILED');expect(projectCurrentDobCoverage(dobToday(guests),snapshot).coverage).toMatchObject({expectedGuests:100,dobKnown:95,dobUnknown:5});expect(state.documents.has('canonical:8335835769864192:guest-dob-birthdays-2026-10-02-v1')).toBe(true);
 });
});
