import React,{createElement} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {projectGuestSignals,projectOperationalGuestSignals} from '@/domain/guest-experience-pulse';
import type {HouseSignal,ThreeSOverview} from '@/server/three-s-read';
import {HouseGuestExperienceProvider,HouseGuestExperienceSnapshotProvider,HouseGuestExperiencePulse as Reputation,HouseGuestSignals} from "@/components/HouseGuestExperiencePulse";
import {FrontDeskGuestExperience} from '@/components/FrontDeskGuestExperience';
const HouseGuestExperiencePulse=()=>createElement(HouseGuestExperienceProvider,{children:createElement("div",null,createElement(Reputation),createElement(HouseGuestSignals))});

const session=vi.hoisted(()=>({user:{id:'synthetic-owner',role:'Owner'},profile:{permissions:'ALL',properties:'ALL'},verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>session}));
vi.mock('next/link',()=>({default:({children,...props}:React.ComponentProps<'a'>)=>createElement('a',props,children)}));
const row=(id:string,patch:Partial<HouseSignal>={}):HouseSignal=>({id,signal_key:'manual-review:'+id,detected_at:'2026-10-27T12:00:00Z',signal_type:'ANOMALY',polarity:'RISK',domain:'GUEST_EXPERIENCE',title:'Reported poor reception service',summary:'PRIVATE NEXT ACTION',severity:'ATTENTION',confidence:null,status:'WATCHING',standard_id:'welcome',subject_type:null,subject_id:null,occurrence_count:9,evidence_json:['PRIVATE EXCERPT'],source_json:['PRIVATE SOURCE'],metrics_json:{manual:{createdBy:'PRIVATE ACTOR'}},...patch});
const model=(signals:HouseSignal[]):ThreeSOverview=>({propertyId:'synthetic-property',signals,standards:[{id:'welcome',domain:'GUEST_EXPERIENCE',standard_key:'guest_human_welcome',title:'Human welcome'},{id:'value',domain:'GUEST_EXPERIENCE',standard_key:'guest_activity_value_pricing_transparency',title:'Activity Value & Pricing Transparency'}] as ThreeSOverview['standards'],signalRequirements:[],standardAudits:[],senses:{devices:[],recentMusic:[],recentObservations:[]}});
const pair=()=>model([row('reception'),row('activity',{title:'Reported poor value and inconsistent activity pricing',standard_id:'value',severity:'CRITICAL',status:'ACTIVE'})]);
let view:ReactTestRenderer|undefined;
const text=(v:any):string=>typeof v==='string'?v:(v?.children??[]).map(text).join('');
async function mount(m:ThreeSOverview,allowed=true){
 const projected=projectGuestSignals(m,allowed);
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(url==='/api/deeper-house?view=risk-count'?{atRisk:4}:url.endsWith('=signals')?{ok:true,signals:projected}:{ok:true,hostelworld:{rating:9.34,scale:10,reviewCount:1290,asOf:'2026-10-27',sourceStatus:'CURRENT'},hostelworldReadState:'AVAILABLE',reviewCountChange:{state:'AVAILABLE',net:24,fromDate:'2026-10-20',toDate:'2026-10-27'}})));
 await act(async()=>{view=create(createElement(HouseGuestExperiencePulse))});return projected;
}
beforeEach(()=>{vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval:vi.fn(()=>1),clearInterval:vi.fn()})});
afterEach(async()=>{if(view){await act(async()=>view!.unmount());view=undefined}vi.unstubAllGlobals()});

describe('Overview independent reported-problem composition',()=>{
 it('never labels a retained empty snapshot CURRENT after the latest read fails',async()=>{
  await mount(model([]));const refresh=vi.mocked(window.setInterval).mock.calls[1][0] as ()=>void;
  vi.mocked(fetch).mockImplementation(async()=>{throw Error('Synthetic empty read failure')});await act(async()=>refresh());
  const card=view!.root.findByProps({'data-guest-kpi':'signals'});expect(card.props['data-signals-state']).toBe('unknown');expect(text(card)).toContain('LAST_CONFIRMED');expect(text(card)).not.toMatch(/\bCURRENT\b/);expect(text(card)).not.toContain('No open guest signals');expect(text(view!.toJSON())).not.toContain('ACTION REQUIRED');
 });
 it('shows one issue for seven matching reports and preserves attention and all seven evidence links',async()=>{
  const projected=await mount(model(Array.from({length:7},(_,i)=>row('repeat-'+i,{severity:i<5?'ATTENTION':'WATCH',status:'WATCHING',updated_at:'2020-01-01T12:00:00Z'}))));
  const card=view!.root.findByProps({'data-guest-kpi':'signals'});
  expect(projected.active).toBe(7);expect(projected.attention).toBe(5);
  expect(text(card)).toContain('1open issue · 7 records');
  expect(text(card)).toContain('1 due for review');
  expect(text(view!.toJSON())).toContain('1 guest signal needs attention');
  expect(card.findAllByType('li')).toHaveLength(1);
  const issue=card.findByType('li'),history=issue.findByType('details');
  expect(history.props.open).toBeUndefined();
  expect(text(history.findByType('summary'))).toBe('7 records');
  expect(history.findAllByType('a').map(a=>a.props.href)).toEqual(projected.items!.slice(1).map(r=>r.href));
  expect(text(issue.findAllByType('a')[0])).toContain('Review due');
  expect(card.findAllByType('a').map(a=>a.props.href)).toEqual(['/operations/signals',...projected.items!.map(r=>r.href)]);
 });
 it('preserves attention on WATCHING lifecycle records and agrees with the observed seven-record severity split',async()=>{
  await mount(model(Array.from({length:7},(_,i)=>row('aggregate-'+i,{title:'Distinct concern '+i,severity:i<5?'ATTENTION':'WATCH',status:'WATCHING'}))));
  const card=view!.root.findByProps({'data-guest-kpi':'signals'});expect(text(card)).toContain('7active signals5 need attention');expect(text(card.findAllByType('details').find(d=>text(d).startsWith('Signal scope & source')))).toContain('5 ATTENTION / CRITICAL · 2 WATCH / INFO');expect(text(view!.toJSON())).toContain('5 guest signals need attention');expect(card.findAllByType('li')).toHaveLength(4);
 });
 it.each(['House','Staff','Front Desk'])('distinguishes WATCH/INFO monitoring from ATTENTION/CRITICAL in the shared %s view',async surface=>{
  const records=model([row('watch',{severity:'WATCH'}),row('info',{title:'Other concern',severity:'INFO'})]),projected=projectGuestSignals(records,true);
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({ok:true,signals:projected,hostelworld:null,hostelworldReadState:'NO_SNAPSHOT'})));
  const section={state:'CURRENT',asOf:'2026-11-23T18:00:00Z',source:'Synthetic saved source',data:{reputation:null,signals:projected}} as Parameters<typeof HouseGuestExperienceSnapshotProvider>[0]['section'];
  await act(async()=>{view=create(surface==='Front Desk'?createElement(FrontDeskGuestExperience):surface==='Staff'?createElement(HouseGuestExperienceSnapshotProvider,{section,children:createElement(HouseGuestSignals)}):createElement(HouseGuestExperienceProvider,{children:createElement(HouseGuestSignals)}))});
  const card=view!.root.findByProps({'data-guest-kpi':'signals'});expect(card.props['data-signals-state']).toBe('watch');expect(text(card)).toContain('Monitoring');expect(text(card)).toContain('0 ATTENTION / CRITICAL · 2 WATCH / INFO');expect(text(view!.toJSON())).not.toContain('ACTION REQUIRED');
  expect(card.findAllByType('li')).toHaveLength(2);expect(text(card)).not.toContain('PRIVATE');
 });
 it('does not call a qualified, confirmed empty Guest Experience read an all-clear for the house',async()=>{
  await mount(model([]));const card=view!.root.findByProps({'data-guest-kpi':'signals'});expect(card.props['data-signals-state']).toBe('empty');expect(text(card)).toContain('No open guest signals');expect(text(card)).toContain('not an all-clear for the house');expect(text(view!.toJSON())).not.toContain('ACTION REQUIRED');
 });
 it('keeps unavailable attention unknown while retaining the original read confirmation after failure',async()=>{
  await mount(pair());const card=()=>view!.root.findByProps({'data-guest-kpi':'signals'}),stamp=card().findByType('time').props.dateTime;
  const refresh=vi.mocked(window.setInterval).mock.calls[1][0] as ()=>void;
  vi.mocked(fetch).mockImplementation(async()=>{throw Error('Synthetic read failure')});await act(async()=>refresh());
  expect(card().props['data-signals-state']).toBe('unknown');expect(text(card())).toContain('LAST CONFIRMED');expect(text(card())).toContain('Current attention is not established');expect(card().findAllByType('time').map(t=>t.props.dateTime)).toContain(stamp);expect(text(card())).toContain('Activity value');expect(text(view!.toJSON())).not.toContain('ACTION REQUIRED');
 });
 it('keeps the last authorized Signal summaries visible with their original read time when ordinary refresh fails',async()=>{
  await mount(pair());const intervals=vi.mocked(window.setInterval).mock.calls;const original=view!.root.findByProps({'data-guest-kpi':'signals'});expect(text(original)).toContain('Activity value');
  vi.mocked(fetch).mockResolvedValue(Response.json({error:'Synthetic connection unavailable'},{status:503}));
  await act(async()=>{for(const [callback]of intervals)(callback as ()=>void)()});
  const retained=view!.root.findByProps({'data-guest-kpi':'signals'});expect(text(retained)).toContain('Activity value');expect(text(retained)).toContain('Reception service');
  expect(view!.root.findAllByType('time').length).toBeGreaterThan(0);expect(JSON.stringify(view!.toJSON())).toContain('refresh unavailable');
  expect(view!.root.findAllByProps({'data-guest-signals-urgency':'true'})).toHaveLength(0);
 });
 it('shows both approved problem descriptions, their categories and their own current state/link',async()=>{
  const m=pair(),before=structuredClone(m),projected=await mount(m),signals=view!.root.findByProps({'data-guest-kpi':'signals'});
  expect(text(signals)).toContain('Guest signals2active signals');
  for(const [index,expected]of [
   {category:'Activity value',description:'Guest reports overpriced activities and tours, and inconsistent pricing for club outings.',severity:'CRITICAL',status:'ACTIVE'},
   {category:'Reception service',description:'Guest reported poor reception service.',severity:'ATTENTION',status:'WATCHING'},
  ].entries()){
   const item=projected.items![index],link=signals.findAllByType('a').find(a=>a.props.href===item.href)!;
   const details=signals.findAllByType('li')[index].findByType('details');
   expect(text(details)).toContain(expected.category);expect(details.props.open).toBeUndefined();
   expect(text(link)).not.toContain(expected.category);expect(text(link)).toContain(expected.description);expect(text(link)).toContain(`${expected.severity} · ${expected.status}`);
   expect(link.props.title).toBe(item.title);expect(link.findAllByProps({'aria-hidden':'true'})).toHaveLength(1);expect(link.findAllByType('a')).toHaveLength(1);
  }
  expect(m).toEqual(before);expect(fetch).toHaveBeenCalledTimes(2);expect(text(view!.toJSON())).not.toContain('PRIVATE');
 });
 it.each([0,1,2,4,7])('retains the full canonical count while initially showing at most four of %i active records',async count=>{
  await mount(model(Array.from({length:count},(_,i)=>row('fixture-'+i,{title:'Guest reported a separate concern '+i}))));
  const s=view!.root.findByProps({'data-guest-kpi':'signals'});expect(text(s.findByType('b'))).toBe(String(count));expect(s.findAllByType('li')).toHaveLength(Math.min(count,4));expect(s.findAllByType('a')).toHaveLength(Math.min(count,4)+1);
  const toggle=s.findAllByType('button').find(b=>b.props['aria-controls']);expect(Boolean(toggle)).toBe(count>4);
  if(toggle){const before=vi.mocked(fetch).mock.calls.length;expect(toggle.props['aria-expanded']).toBe(false);expect(text(toggle)).toBe(`View all (${count})`);expect(s.findByType('ul').props.id).toBe(toggle.props['aria-controls']);await act(async()=>toggle.props.onClick());expect(s.findAllByType('li')).toHaveLength(count);expect(text(toggle)).toBe('Show fewer');expect(toggle.props['aria-expanded']).toBe(true);await act(async()=>toggle.props.onClick());expect(s.findAllByType('li')).toHaveLength(4);expect(text(s.findByType('b'))).toBe(String(count));expect(fetch).toHaveBeenCalledTimes(before);}
 });
 it('shows the newest four rather than the most severe four and keeps every older concern available',async()=>{
  const records=Array.from({length:6},(_,i)=>row(`chronology-${i}`,{title:`Synthetic concern ${i}`,detected_at:`2026-11-${String(10+i).padStart(2,'0')}T12:00:00Z`,severity:i===0?'CRITICAL':'WATCH'}));
  const projected=await mount(model(records));const s=view!.root.findByProps({'data-guest-kpi':'signals'}),titles=()=>s.findAllByType('li').map(li=>li.findByType('a').props.title);
  expect(titles()).toEqual([5,4,3,2].map(i=>`Synthetic concern ${i}`));expect(projected.items).toHaveLength(6);expect(projected.strongest!.title).toBe('Synthetic concern 0');expect(projected.attention).toBe(1);
  const toggle=s.findAllByType('button').find(b=>b.props['aria-controls'])!;await act(async()=>toggle.props.onClick());expect(titles()).toEqual([5,4,3,2,1,0].map(i=>`Synthetic concern ${i}`));expect(JSON.stringify(projected)).not.toContain('PRIVATE');
 });
 it('orders equal or unknown detected dates deterministically without inventing timestamps or changing the strongest summary',()=>{
  const records=[row('z-unknown',{detected_at:'not-a-date',title:'Unknown Z'}),row('b-equal',{detected_at:'2026-11-16T14:00:00Z',severity:'CRITICAL',title:'Strongest older'}),row('a-equal',{detected_at:'2026-11-16T14:00:00Z'}),row('a-unknown',{detected_at:''}),row('newest',{detected_at:'2026-11-17T12:00:00Z',severity:'INFO'}),row('resolved',{status:'RESOLVED' as HouseSignal['status']})],input=model(records),before=structuredClone(input);
  for(const sequence of [records,[...records].reverse()]){
   const projected=projectGuestSignals(model(sequence),true);expect(projected.items!.map(i=>i.id)).toEqual(['newest','a-equal','b-equal','a-unknown','z-unknown']);expect(projected.active).toBe(5);expect(projected.strongest!.title).toBe('Strongest older');expect(projectOperationalGuestSignals(model(sequence),true)).toEqual(projected);
   const restricted=projectGuestSignals(model(sequence),false);expect(restricted.items).toHaveLength(5);expect(restricted.items!.every(i=>Object.keys(i).sort().join(',')==='severity,status,title')).toBe(true);
  }
  expect(input).toEqual(before);
 });
 it.each(['House','Staff','Front Desk'])('supports the same four/all/collapse behavior through the %s shared consumer',async surface=>{
  const records=model(Array.from({length:7},(_,i)=>row(`shared-${i}`,{title:`Synthetic shared concern ${i}`,detected_at:`2026-11-${String(10+i).padStart(2,'0')}T12:00:00Z`}))),projected=projectGuestSignals(records,true);
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(url==='/api/deeper-house?view=risk-count'?{atRisk:4}:url.endsWith('=signals')?{ok:true,signals:projected}:{ok:true,hostelworld:null,hostelworldReadState:'NO_SNAPSHOT',reviewCountChange:{state:'NO_BASELINE',net:null,fromDate:null,toDate:null}})));
  const child=createElement(HouseGuestSignals),section={state:'CURRENT',asOf:'2026-11-17T12:00:00Z',source:'Synthetic saved operational source',data:{reputation:null,signals:projectOperationalGuestSignals(records,false)}} as Parameters<typeof HouseGuestExperienceSnapshotProvider>[0]['section'];
  await act(async()=>{view=create(surface==='Front Desk'?createElement(FrontDeskGuestExperience):surface==='Staff'?createElement(HouseGuestExperienceSnapshotProvider,{section,children:child}):createElement(HouseGuestExperienceProvider,{children:child}))});
  const card=view!.root.findByProps({'data-guest-kpi':'signals'}),titles=()=>card.findAllByType('li').map(li=>text(li));expect(card.findAllByType('li')).toHaveLength(4);expect(titles()[0]).toContain('Synthetic shared concern 6');expect(text(card.findByType('b'))).toBe('7');
  const calls=vi.mocked(fetch).mock.calls.length,toggle=card.findAllByType('button').find(b=>b.props['aria-controls'])!;await act(async()=>toggle.props.onClick());expect(card.findAllByType('li')).toHaveLength(7);await act(async()=>toggle.props.onClick());expect(card.findAllByType('li')).toHaveLength(4);expect(fetch).toHaveBeenCalledTimes(calls);expect(calls).toBe(surface==='Staff'?0:surface==='Front Desk'?3:2);
  const riskReads=vi.mocked(fetch).mock.calls.filter(([url])=>String(url)==='/api/deeper-house?view=risk-count');
  expect(riskReads).toHaveLength(surface==='Front Desk'?1:0);
  if(surface==='Staff')expect(card.findAllByType('a')).toHaveLength(1);expect(text(card)).not.toContain('PRIVATE');
 });
 it('keeps restricted rows redacted without complaint copy, Standard, record links or private material',async()=>{
  const projected=await mount(pair(),false),s=view!.root.findByProps({'data-guest-kpi':'signals'});
  expect(projected.items).toEqual([{title:'Management review required',severity:'CRITICAL',status:'ACTIVE'},{title:'Management review required',severity:'ATTENTION',status:'WATCHING'}]);
  expect(text(s)).toContain('2active signals');expect(s.findAllByType('a')).toHaveLength(1);
  expect(JSON.stringify(projected)).not.toMatch(/overpriced|club outings|Reception service|Human Welcome|PRIVATE|reception|activity/);
 });
 it('never substitutes approved copy for a changed complaint, different Standard or an automatic record',()=>{
  for(const record of [row('changed',{title:'Guest reports a different reception concern'}),row('other',{standard_id:'value'}),row('auto',{signal_key:'automatic',metrics_json:{}})]){
   const result=projectGuestSignals(model([record]),true);expect(result.items![0]).not.toHaveProperty('category');expect(result.items![0]).not.toHaveProperty('description');expect(result.items![0].title).toBe(record.title);
  }
 });
 it('shows complete unfamiliar/long descriptions and preserves each exact encoded destination',async()=>{
  const title='Guest reports '+('a complete independent concern '.repeat(30));
  const projected=await mount(model([row('long synthetic/id',{title})]));
  const s=view!.root.findByProps({'data-guest-kpi':'signals'});expect(text(s)).toContain(title);expect(s.findAllByType('a').at(-1)!.props.href).toBe(projected.items![0].href);expect(projected.items![0].href).toContain('long%20synthetic%2Fid');
 });
});
