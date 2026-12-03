import React from 'react';
import {arrivalView} from './helpers/returning-arrivals-fixture';
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-owner'},profile:{permissions:'ALL',properties:'ALL'},verification:'AUTHENTICATED'})}));
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import FrontDeskReturningGuests from '@/components/FrontDeskReturningGuests';
import {BirthdayCelebrationPlans} from '@/components/BirthdayCelebrationPlans';
import {guestPanelHeadline,guestPanelTime} from '@/components/guest-panel-presentation';
import type {GuestMomentState} from '@/domain/guest-moments';
import type {BirthdayCelebrationProjection} from '@/domain/birthday-celebration';

const at='2026-12-03T18:00:00Z',date='2026-12-03';
let tree:ReactTestRenderer|undefined;
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(at);vi.stubGlobal('window',globalThis);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);});
afterEach(async()=>{if(tree)await act(async()=>tree!.unmount());tree=undefined;vi.useRealTimers();vi.unstubAllGlobals();});
function visible(value:any):string{
 if(value==null)return '';if(typeof value==='string'||typeof value==='number')return String(value);if(Array.isArray(value))return value.map(visible).join(' ');
 if(value.props?.hidden||value.props?.['aria-hidden'])return '';
 const children=value.type==='details'&&!value.props.open?(value.children||[]).filter((child:any)=>child?.type==='summary'):value.children;
 return visible(children).replace(/\s+/g,' ');
}
const guest=(id:string,returning:boolean|null,extra={})=>({reservationID:'SYN-R-'+id,guestID:id,guestName:'Example '+id,returning,stayCount:returning?3:returning===false?1:null,lastStayDate:returning?'2026-10-10':null,checkIn:date,checkOut:'2026-12-06',...extra});
const source=(guests:unknown[],_status='PARTIAL')=>arrivalView(guests,date,at);
async function returning(body:unknown,status=200){const fetch=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>Response.json(body,{status}));vi.stubGlobal('fetch',fetch);await act(async()=>{tree=create(<FrontDeskReturningGuests embedded/>)});return fetch;}

describe('Front Desk returning-guest presentation',()=>{
 it('keeps 107 unknown histories distinct from a confirmed zero, without repeating the caveat',async()=>{
  await returning(source(Array.from({length:107},(_,i)=>guest(String(i),null))));const text=visible(tree!.toJSON());
  expect(text).toContain('History incomplete');expect(text).toContain('107 guests remain unknown.');expect(text.match(/unknown/gi)).toHaveLength(1);expect(tree!.root.findByProps({role:'status'}).children.join('')).not.toContain('0 confirmed');expect(text).toContain('Today · arriving guests');
  const details=tree!.root.findAllByType('details').find(d=>d.findByType('summary').children.join('')==='Source and definition')!;expect(details.props.open).not.toBe(true);expect(JSON.stringify(tree!.toJSON())).toContain('Repeat Guest Flag is not supplied');
 });
 it('keeps known people, prior stay counts and the lower-bound qualification visible',async()=>{
  await returning(source([guest('A',true),guest('B',true),guest('C',null)]));const text=visible(tree!.toJSON());
  expect(text).toContain('2+ CONFIRMED');expect(text).toContain('Welcome back · Example A');expect(text).toContain('Welcome back · Example B');expect(text).toContain('3 recorded stays');expect(text).toContain('1 guest remains unknown.');
 });
 it('shows zero only from complete matching prior-stay histories',async()=>{
  await returning(source([guest('A',false)],'LIVE'));expect(visible(tree!.toJSON())).toContain('0 confirmed returning guests still expected today.');expect(JSON.stringify(tree!.toJSON())).toContain('complete matching guest-ID histories');
 });
 it('shows unavailable without manufacturing an empty guest list or zero',async()=>{
  await returning({ok:false,error:'Synthetic unavailable history'},503);const text=visible(tree!.toJSON());expect(text).toContain('Unavailable');expect(text).toContain('Returning-guest status unknown.');expect(text).not.toContain('0 confirmed');expect(JSON.stringify(tree!.toJSON())).toContain('Synthetic unavailable history');
 });
 it('keeps last-confirmed positives qualified and retains their exact clock inside accessible details',async()=>{
  await returning(source([guest('A',true,{returningHistory:{retained:true,confirmedAt:at,checkedAt:at}}),guest('B',null)]));const text=visible(tree!.toJSON());
  expect(text).toContain('history not current');expect(text).not.toContain(at);const proof=tree!.root.findAllByType('time').find(t=>t.props.dateTime===at)!;expect(proof.props.dateTime).toBe(at);expect(proof.children.join('')).toContain('CDMX');expect(text).toContain('1 guest remains unknown.');
 });
 it('does not add a source read when the same card changes its surrounding embedding',async()=>{
  const fetch=await returning(source([guest('A',false)],'LIVE'));await act(async()=>tree!.update(<FrontDeskReturningGuests/>));expect(fetch).toHaveBeenCalledTimes(1);expect(fetch.mock.calls[0][0]).toBe('/api/integrations/cloudbeds/guest-intelligence?view=returning-arrivals&date='+date);
 });
});

const parent='SYN-P',child=parent+':celebration';
const record={key:parent,kind:'BIRTHDAY' as const,reservationID:'SYN-R',guestID:'SYN-G',guestName:'Example Celebration',birthdayDate:'2026-12-02',operatingDate:date,createdAt:at,status:'MISSED' as const,observations:[],personalizationRetention:'ALLOWED' as const};
const candidate={parentKey:parent,guestName:record.guestName,guestID:'SYN-G',reservationID:'SYN-R',birthdayDate:record.birthdayDate,checkIn:'2026-12-01',checkOut:'2026-12-06',confirmedAt:at};
const projection:BirthdayCelebrationProjection={date,phase:'CURRENT',confirmedAt:at,candidates:[],detail:'Synthetic saved eligibility'};
const childState=(status:GuestMomentState[string]['status']):GuestMomentState=>({[parent]:record,[child]:{...record,key:child,celebrationForKey:parent,celebrationDate:date,status}});
async function celebrations(state:GuestMomentState={},p:BirthdayCelebrationProjection|null=projection,compact=true){await act(async()=>{tree=create(<BirthdayCelebrationPlans compact={compact} projection={p} state={state} enabled refresh={async()=>state}/>)});return tree!.root.findByProps({'data-birthday-celebrations':true});}

describe('quiet empty celebrations without hiding active work',()=>{
 it('collapses the inactive section while keeping its eligibility qualification accessible',async()=>{
  const section=await celebrations();expect((section.children[0] as {type:unknown}).type).toBe('details');expect((section.children[0] as any).props.open).not.toBe(true);expect(visible(tree!.toJSON())).toBe('Later birthday celebrations');expect(JSON.stringify(tree!.toJSON())).toContain('Missing evidence is not a negative finding.');
 });
 it('keeps unknown eligibility distinct from a confirmed negative',async()=>{
  await celebrations({},null);expect(JSON.stringify(tree!.toJSON())).toContain('eligibility unavailable');expect(JSON.stringify(tree!.toJSON())).not.toContain('No confirmed past birthday');
 });
 it('keeps an eligible named candidate and its existing action prominent',async()=>{
  const section=await celebrations({[parent]:record},{...projection,candidates:[candidate]});expect((section.children[0] as {type:unknown}).type).toBe('h3');expect(visible(tree!.toJSON())).toContain(record.guestName);expect(visible(tree!.toJSON())).toContain('Prepare linked celebration');expect(tree!.root.findByType('button').props.disabled).toBe(false);
 });
 it('does not collapse a pending approval or its separate original outcome',async()=>{
  const section=await celebrations(childState('AWAITING_APPROVAL'));expect((section.children[0] as {type:unknown}).type).toBe('h3');expect(visible(tree!.toJSON())).toContain('AWAITING APPROVAL');expect(visible(tree!.toJSON())).toContain('Original birthday outcome preserved');expect(tree!.root.findAllByType('option').find(o=>o.props.value==='COMPLETE')?.props.disabled).toBe(true);
 });
 it('keeps incomplete privacy cleanup actionable even after personalization withdrawal',async()=>{
  const state=childState('PREFERS_NO_ATTENTION');state[child]={...state[child],personalizationRetention:'DO_NOT_RETAIN',retentionCleanupPending:true};const section=await celebrations(state);expect((section.children[0] as {type:unknown}).type).toBe('h3');expect(visible(tree!.toJSON())).toContain('Retry personalization removal');
 });
 it('retains terminal celebration history without presenting it as new work',async()=>{
  const section=await celebrations(childState('COMPLETED'));expect((section.children[0] as {type:unknown}).type).toBe('details');expect(visible(tree!.toJSON())).toContain('1 saved');expect(JSON.stringify(tree!.toJSON())).toContain('COMPLETED');expect(JSON.stringify(tree!.toJSON())).toContain(record.birthdayDate);
 });
 it('keeps the existing non-Front-Desk presentation available to other callers',()=>{
  const html=renderToStaticMarkup(<BirthdayCelebrationPlans projection={projection} state={{}} enabled refresh={async()=>({})}/>);expect(html).toContain('<h3>Celebrate after the birthday</h3>');expect(html).toContain('existing spend authority applies');
 });
});

it('formats the original technical clock in Mexico City time without changing its value',()=>{expect(guestPanelTime(at)).toBe('Dec 3, 12:00 PM CDMX');expect(guestPanelTime('not-a-clock')).toBe('Confirmation time unavailable');expect(guestPanelHeadline('No confirmed birthdays today. Partial DOB coverage.')).toBe('No confirmed birthdays today.');});
