import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {BirthdayCoverageBridge} from '@/components/BirthdayCoverageBridge';
import {projectCurrentDobCoverage} from '@/server/cloudbeds-dob-coverage';
import {dobGuest,dobSnapshot,dobToday} from './fixtures/dob-population';
import {readFileSync} from 'node:fs';
import styles from '@/components/BirthdayCoverageBridge.module.css';
const state=vi.hoisted(()=>({coverage:null as any,detail:null as any,date:'2026-10-23',birthdays:[] as any[],failed:false,allowed:true,reads:0}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-owner',role:'Owner'},profile:{permissions:state.allowed?'ALL':[],properties:['8335835769864192']},verification:'AUTHENTICATED'})}));
vi.mock('next/navigation',()=>({usePathname:()=>'/operations/overview'}));
vi.mock('react-dom',()=>({createPortal:(node:unknown)=>node}));
vi.mock('@/lib/overview-guest-intelligence-client',async original=>({...await original<any>(),loadRetainedOverviewGuests:async()=>{state.reads++;return({ok:true,date:state.date,birthdays:state.birthdays,upcomingBirthdays:state.birthdays,dobSync:{status:"COMPLETE",lastConfirmedAt:new Date().toISOString(),quality:{birthdays:{status:"COMPLETE",populationComplete:true,unresolved:0}}},guestDataCoverage:state.coverage})},loadOverviewGuestIntelligence:async()=>{state.reads++;if(state.failed)throw Error('Synthetic unavailable');return{ok:true,date:state.date,birthdays:state.birthdays,upcomingBirthdays:state.birthdays,dobSync:{status:"COMPLETE",lastConfirmedAt:new Date().toISOString(),quality:{birthdays:{status:"COMPLETE",populationComplete:true,unresolved:0}}},guestDataCoverage:state.coverage}}}));
const listReads=()=>vi.mocked(fetch).mock.calls.filter(([url])=>!String(url).includes('view=attribution'));
const text=(node:any):string=>Array.isArray(node)?node.map(text).join(''):typeof node==='string'?node:(node?.children??[]).map(text).join('');
let view:ReactTestRenderer|undefined;
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-23T18:00:00Z'));
 state.date='2026-10-23';state.birthdays=[];state.failed=false;state.allowed=true;state.reads=0;
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 class Cell{style:any={};querySelector(){return{style:{},textContent:'No birthday'}}}
 const cell=new Cell();vi.stubGlobal('HTMLElement',Cell);vi.stubGlobal('document',{body:{},querySelectorAll:()=>[{textContent:'Birthday alert',parentElement:cell}]});
 const events=new EventTarget();Object.assign(events,{setInterval:vi.fn(()=>1),clearInterval:vi.fn()});vi.stubGlobal('window',events);
 vi.stubGlobal('requestAnimationFrame',(callback:()=>void)=>{callback();return 1});vi.stubGlobal('cancelAnimationFrame',vi.fn());vi.stubGlobal('MutationObserver',class{observe(){}disconnect(){}});
 const guests=Array.from({length:85},(_,i)=>dobGuest(String(i),i<83?'1990-01-01':null)),projection=projectCurrentDobCoverage(dobToday(guests,9,new Date().toISOString(),state.date),dobSnapshot(guests,{complete:false,stamp:new Date().toISOString(),serviceDate:state.date}));
 state.coverage={...projection.coverage,dobCoverage:projection.coverage};
 state.detail={ok:true,propertyId:'8335835769864192',date:state.date,asOf:new Date().toISOString(),coverage:state.coverage,missingGuests:projection.missingGuests.map(g=>({...g,dobStatus:'MISSING',checkInAudit:{attribution:'HISTORY_NOT_CAPTURED'}})),identifiedMissingCount:2,unattributedMissingCount:9,tracking:{status:'UNAVAILABLE'},governedRequirement:null};
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json(state.detail)));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals();vi.useRealTimers()});
const mount=async()=>{await act(async()=>{view=create(<BirthdayCoverageBridge/>)});};
const open=async()=>{await act(async()=>view!.root.findByProps({'data-houseos-dob-cake':'true'}).props.onClick());};
describe('DOB cake with unresolved current positions',()=>{
 it('does not request protected guest data without permission and clears its presentation when permission is withdrawn',async()=>{
  state.allowed=false;await mount();expect(state.reads).toBe(0);expect(view!.toJSON()).toBeNull();
  state.allowed=true;await act(async()=>view!.update(<BirthdayCoverageBridge/>));expect(state.reads).toBe(2);expect(text(view!.toJSON())).toContain('83/94 DOBs');
  state.allowed=false;await act(async()=>view!.update(<BirthdayCoverageBridge/>));expect(state.reads).toBe(2);expect(view!.toJSON()).toBeNull();
 });
 it('shows numerator/denominator and capture percentage despite incomplete identities',async()=>{
  await mount();const cake=view!.root.findByProps({'data-houseos-dob-cake':'true'});
  expect(cake.props.title).toContain('83 of 94');expect(text(view!.toJSON())).toContain('83/94 DOBs');expect(text(view!.toJSON())).toContain('88% of in-house guests · 2 missing DOBs · 9 missing guest profiles');expect(text(view!.toJSON())).not.toContain('DOB UNAVAILABLE');
 });
 it('opens named missing rows and explains why not-captured positions exceed row count',async()=>{
  await mount();await open();expect(view!.root.findAllByProps({role:'dialog'})).toHaveLength(1);
  const rendered=text(view!.toJSON());expect(rendered).toContain('Missing DOBs');expect(rendered).toContain('Named guests without a DOB available in House OS');expect(rendered).toContain('Missing guest profiles');expect(rendered).toContain('Synthetic 83');expect(rendered).toContain('Synthetic 84');expect(rendered).not.toContain('Every current in-house guest has a DOB.');
 });
 it('does not claim all guests captured when all uncaptured positions lack identities',async()=>{
  state.detail.missingGuests=[];state.detail.identifiedMissingCount=0;state.detail.unattributedMissingCount=11;state.detail.coverage={...state.detail.coverage,dobIdentifiedMissing:0,dobUnresolved:11,dobCoverage:{...state.detail.coverage.dobCoverage,dobIdentifiedMissing:0,dobUnresolved:11}};
  await mount();await open();const rendered=text(view!.toJSON());expect(rendered).toContain('unresolved positions remain not captured');expect(rendered).not.toContain('Every current in-house guest has a DOB.');
 });
 it('keeps the same coverage and named list on detail refresh and full remount',async()=>{
  await mount();await open();await act(async()=>view!.root.findAllByType('button').find(b=>b.children.includes('Refresh DOB details'))!.props.onClick());
  expect(listReads()).toHaveLength(2);expect(text(view!.toJSON())).toContain('83/94 DOBs');expect(text(view!.toJSON())).toContain('Synthetic 84');
  await act(async()=>view!.unmount());view=undefined;await mount();expect(text(view!.toJSON())).toContain('83/94 DOBs');
 });
});

const confirmedBirthday=()=>({reservationID:'synthetic-stay',guestID:'synthetic-guest',guestName:'Synthetic birthday',birthDate:'1990-10-23',checkIn:'2026-10-22',checkOut:'2026-10-25',birthdayDate:'2026-10-23',birthdayToday:true,birthdayInDays:0});
const flames=()=>view!.root.findAllByProps({className:styles.flame});
describe('Confirmed birthday candle signal',()=>{
 it('keeps the original two black/static coverage layers when no birthday is confirmed',async()=>{
  await mount();expect(flames()).toHaveLength(0);expect(view!.root.findAllByType('svg')).toHaveLength(2);
 });
 it('colors only the flame while the candle body and outline retain their black inherited color',async()=>{
  state.birthdays=[confirmedBirthday()];state.coverage.dobKnown=0;
  await mount();expect(flames()).toHaveLength(1);
  const flame=flames()[0],candle=flame.parent!;
  expect(flame.type).toBe('path');expect(candle.props.className).toBeUndefined();
  expect(candle.findAllByType('path').filter(path=>path!==flame).every(path=>!path.props.className)).toBe(true);
  expect(candle.findByProps({d:'M37 22.5h10v10H37z'}).props.fillOpacity).toBe('.08');
  await open();expect(view!.root.findAllByProps({role:'dialog'})).toHaveLength(1);expect(listReads()).toHaveLength(1);
 });
 it.each([
  {birthdayToday:false},{birthdayInDays:1},{birthdayDate:'2026-10-24'},
  {birthDate:null},{birthDate:'1990-10'},
 ])('does not light for incomplete or non-today evidence %j',async patch=>{
  state.birthdays=[{...confirmedBirthday(),...patch}];await mount();expect(flames()).toHaveLength(0);
 });
 it('does not light a stale date or an unavailable refresh without a confirmed birthday',async()=>{
  state.birthdays=[confirmedBirthday()];state.date='2026-10-22';await mount();expect(flames()).toHaveLength(0);
  await act(async()=>view!.unmount());view=undefined;state.date='2026-10-23';state.birthdays=[];state.failed=true;await mount();expect(flames()).toHaveLength(0);
 });
 it('keeps a valid confirmed birthday lit when only the latest refresh is temporarily unavailable',async()=>{state.birthdays=[confirmedBirthday()];state.failed=true;await mount();expect(flames()).toHaveLength(1)});
 it('expires valid retained birthday evidence after ten minutes even when the latest refresh failed',async()=>{state.birthdays=[confirmedBirthday()];state.failed=true;await mount();expect(flames()).toHaveLength(1);await act(async()=>{await vi.advanceTimersByTimeAsync(600001)});expect(flames()).toHaveLength(0)});
 it('uses CDMX midnight, extinguishes the prior date locally, and performs no provider request',async()=>{
  vi.setSystemTime(new Date('2026-10-24T05:59:59Z'));state.birthdays=[confirmedBirthday()];await mount();expect(flames()).toHaveLength(1);
  await act(async()=>{await vi.advanceTimersByTimeAsync(1000)});expect(flames()).toHaveLength(0);expect(fetch).not.toHaveBeenCalled();
 });
 it('restores the same confirmed signal on refresh/remount without changing the click destination',async()=>{
  state.birthdays=[confirmedBirthday()];await mount();await act(async()=>view!.unmount());view=undefined;await mount();expect(flames()).toHaveLength(1);
  expect(view!.root.findByProps({'data-houseos-dob-cake':'true'}).props['aria-label']).toBe('Open in-house guests missing date of birth');
 });
 it('disables flame movement for reduced motion while retaining the orange style',()=>{
  const css=readFileSync('src/components/BirthdayCoverageBridge.module.css','utf8');
  expect(css).toContain('.flame{color:var(--orange,#f15d36)');expect(css).not.toContain('.litCandle');expect(css).toContain('@media(prefers-reduced-motion:reduce){.flame{animation:none}}');
 });
});
