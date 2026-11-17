import {describe,expect,it} from 'vitest';
import {projectGuestSignals} from '@/domain/guest-experience-pulse';
import type {HouseSignal,ThreeSOverview} from '@/server/three-s-read';
const row=(id:string,patch:Partial<HouseSignal>={}):HouseSignal=>({id,signal_key:'manual-review:'+id,detected_at:'2026-10-26T12:00:00Z',signal_type:'ANOMALY',polarity:'RISK',domain:'GUEST_EXPERIENCE',title:'Reception service',summary:'PRIVATE SUMMARY',severity:'ATTENTION',confidence:null,status:'WATCHING',standard_id:'welcome',subject_type:null,subject_id:null,occurrence_count:100,evidence_json:['PRIVATE EVIDENCE'],source_json:['PRIVATE SOURCE'],metrics_json:{manual:{responsibleFunction:'Front Desk / Operations',createdBy:'PRIVATE ACTOR'}},...patch});
const model=(signals:HouseSignal[]):ThreeSOverview=>({propertyId:'8335835769864192',signals,standards:[{id:'welcome',domain:'GUEST_EXPERIENCE',standard_key:'guest_human_welcome',title:'Human welcome'} as ThreeSOverview['standards'][number],{id:'activity-value-standard',domain:'GUEST_EXPERIENCE',standard_key:'guest_activity_value_pricing_transparency',title:'Activity Value & Pricing Transparency'} as ThreeSOverview['standards'][number]],signalRequirements:[],standardAudits:[],senses:{devices:[],recentMusic:[],recentObservations:[]}});
const reception=row('reception'),value=row('value',{title:'Activity value',standard_id:'activity-value-standard',metrics_json:{manual:{responsibleFunction:'Operations / Activities'}}});
describe('independent Guest Experience Signals',()=>{
 it('includes every active record with its own canonical link and responsible function',()=>{
  const m=model([reception,value,row('third?&',{title:'Third independent report',severity:'WATCH'})]),before=structuredClone(m),r=projectGuestSignals(m,true);
  expect(r.active).toBe(3);expect(r.attention).toBe(2);
  expect(r.items).toEqual([
   {id:'reception',title:'Reception service',severity:'ATTENTION',status:'WATCHING',standardLabel:'Human Welcome',responsibleFunction:'Front Desk / Operations',href:'/operations/signals?signal=reception'},
   {id:'third?&',title:'Third independent report',severity:'WATCH',status:'WATCHING',standardLabel:'Human Welcome',responsibleFunction:'Front Desk / Operations',href:'/operations/signals?signal=third%3F%26'},
   {id:'value',title:'Activity value',severity:'ATTENTION',status:'WATCHING',standardLabel:'Activity Value & Pricing Transparency',responsibleFunction:'Operations / Activities',href:'/operations/signals?signal=value'},
  ]);
  expect(m).toEqual(before);expect(JSON.stringify(r)).not.toMatch(/PRIVATE|evidence_json|source_json|metrics_json|createdBy/);
 });
 it.each(['RESOLVED','DISMISSED'] as const)('withdraws either %s Signal and preserves the other',status=>{
  for(const rows of [[{...reception,status},value],[reception,{...value,status}]]){
   const before=structuredClone(rows),r=projectGuestSignals(model(rows),true);
   expect(r.active).toBe(1);expect(r.items).toHaveLength(1);expect(r.items![0].title).toBe(rows.find(s=>s.status==='WATCHING')!.title);expect(rows).toEqual(before);
  }
 });
 it('keeps each restricted record generic without exposing IDs, links or responsible functions',()=>{
  const r=projectGuestSignals(model([reception,value]),false),safe={title:'Management review required',severity:'ATTENTION',status:'WATCHING'};
  expect(r).toEqual({sourceStatus:'CURRENT',active:2,attention:2,strongest:safe,items:[safe,safe]});
  expect(JSON.stringify(r)).not.toMatch(/reception|value|PRIVATE|href|responsibleFunction|standardLabel/);
 });
 it('links an automatic Signal to its own rendered section while omitting manual-only fields',()=>{
  const r=projectGuestSignals(model([row('auto',{signal_key:'automatic',metrics_json:{}})]),true);
  expect(r.items).toEqual([{id:'auto',title:'Reception service',severity:'ATTENTION',status:'WATCHING',responsibleFunction:null,href:'/operations/signals#signal-auto'}]);
 });
 it('keeps status and severity, uses stable ID order for equal dates, and preserves the strongest summary',()=>{
  const rows=[value,{...reception,status:'ACTIVE' as const}],r=projectGuestSignals(model(rows),true);
  expect(r.items?.map(s=>s.title)).toEqual(['Reception service','Activity value']);expect(r.items![0].status).toBe('ACTIVE');
  expect(r.strongest).toMatchObject({title:'Reception service',status:'ACTIVE',severity:'ATTENTION'});
 });
});
