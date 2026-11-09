import React,{createElement} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {projectGuestSignals} from '@/domain/guest-experience-pulse';
import type {HouseSignal,ThreeSOverview} from '@/server/three-s-read';
import {HouseGuestExperienceProvider,HouseGuestExperiencePulse as Reputation,HouseGuestSignals} from "@/components/HouseGuestExperiencePulse";
const HouseGuestExperiencePulse=()=>createElement(HouseGuestExperienceProvider,{children:createElement("div",null,createElement(Reputation),createElement(HouseGuestSignals))});

const session=vi.hoisted(()=>({user:{id:'synthetic-owner',role:'Owner'},profile:{permissions:'ALL',properties:'ALL'}}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>session}));
vi.mock('next/link',()=>({default:({children,...props}:React.ComponentProps<'a'>)=>createElement('a',props,children)}));
const row=(id:string,patch:Partial<HouseSignal>={}):HouseSignal=>({id,signal_key:'manual-review:'+id,detected_at:'2026-10-27T12:00:00Z',signal_type:'ANOMALY',polarity:'RISK',domain:'GUEST_EXPERIENCE',title:'Reported poor reception service',summary:'PRIVATE NEXT ACTION',severity:'ATTENTION',confidence:null,status:'WATCHING',standard_id:'welcome',subject_type:null,subject_id:null,occurrence_count:9,evidence_json:['PRIVATE EXCERPT'],source_json:['PRIVATE SOURCE'],metrics_json:{manual:{createdBy:'PRIVATE ACTOR'}},...patch});
const model=(signals:HouseSignal[]):ThreeSOverview=>({propertyId:'synthetic-property',signals,standards:[{id:'welcome',domain:'GUEST_EXPERIENCE',standard_key:'guest_human_welcome',title:'Human welcome'},{id:'value',domain:'GUEST_EXPERIENCE',standard_key:'guest_activity_value_pricing_transparency',title:'Activity Value & Pricing Transparency'}] as ThreeSOverview['standards'],signalRequirements:[],standardAudits:[],senses:{devices:[],recentMusic:[],recentObservations:[]}});
const pair=()=>model([row('reception'),row('activity',{title:'Reported poor value and inconsistent activity pricing',standard_id:'value',severity:'CRITICAL',status:'ACTIVE'})]);
let view:ReactTestRenderer|undefined;
const text=(v:any):string=>typeof v==='string'?v:(v?.children??[]).map(text).join('');
async function mount(m:ThreeSOverview,allowed=true){
 const projected=projectGuestSignals(m,allowed);
 vi.stubGlobal('fetch',vi.fn(async(url:string)=>Response.json(url.endsWith('=signals')?{ok:true,signals:projected}:{ok:true,hostelworld:{rating:9.34,scale:10,reviewCount:1290,asOf:'2026-10-27',sourceStatus:'CURRENT'},hostelworldReadState:'AVAILABLE',reviewCountChange:{state:'AVAILABLE',net:24,fromDate:'2026-10-20',toDate:'2026-10-27'}})));
 await act(async()=>{view=create(createElement(HouseGuestExperiencePulse))});return projected;
}
beforeEach(()=>{vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{setInterval:vi.fn(()=>1),clearInterval:vi.fn()})});
afterEach(async()=>{if(view){await act(async()=>view!.unmount());view=undefined}vi.unstubAllGlobals()});

describe('Overview independent reported-problem composition',()=>{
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
   expect(text(link)).toContain(expected.category);expect(text(link)).toContain(expected.description);expect(text(link)).toContain(`${expected.severity} · ${expected.status}`);
   expect(link.props.title).toBe(item.title);expect(link.findAllByProps({'aria-hidden':'true'})).toHaveLength(1);expect(link.findAllByType('a')).toHaveLength(1);
  }
  expect(m).toEqual(before);expect(fetch).toHaveBeenCalledTimes(2);expect(text(view!.toJSON())).not.toContain('PRIVATE');
 });
 it.each([0,1,2,7])('renders the canonical count and independent rows for %i active records',async count=>{
  await mount(model(Array.from({length:count},(_,i)=>row('fixture-'+i,{title:'Guest reported a separate concern '+i}))));
  const s=view!.root.findByProps({'data-guest-kpi':'signals'});expect(text(s.findByType('b'))).toBe(String(count));expect(s.findAllByType('li')).toHaveLength(count);expect(s.findAllByType('a')).toHaveLength(count+1);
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
