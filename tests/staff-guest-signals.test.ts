import {afterEach,describe,expect,it,vi} from 'vitest';
import {projectStaffGuestSignals} from '@/domain/staff-guest-signals';
import {projectGuestSignals} from '@/domain/guest-experience-pulse';
import {readStaffGuestSignals} from '@/server/three-s-read';
import {allFourSignalFixture,SIGNAL_PRIVATE} from './helpers/staff-guest-signals-fixture';
const rows=(m=allFourSignalFixture())=>m.signals.map(s=>({...s,responsibleFunction:(s.metrics_json.manual as {responsibleFunction?:string}).responsibleFunction}));
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()});
const withoutLinks=(items:ReturnType<typeof projectGuestSignals>['items'])=>items?.map(({href,...item})=>item);

describe('House / Staff operational Signal parity',()=>{
 it('shows all four concerns with the exact House information, count and priority order',()=>{
  const m=allFourSignalFixture(),before=structuredClone(m),staff=projectStaffGuestSignals(rows(m),m.standards),house=projectGuestSignals(m,true);
  expect(staff.active).toBe(4);expect(staff.attention).toBe(4);expect(staff.strongest).toEqual(house.strongest);
  expect(staff.items).toEqual(withoutLinks(house.items));
  expect(staff.items?.map(s=>s.description??s.title)).toEqual(['Reported unrealistic hostel photographs','Guest reported poor reception service.','Guest reports overpriced activities and tours, and inconsistent pricing for club outings.','Guest reported poor reception service.']);
  expect(staff.items?.map(s=>s.responsibleFunction)).toEqual(['Marketing / Operations','Front Desk / Operations','Operations / Activities','Front Desk / Operations']);
  expect(staff.items?.every(s=>s.severity==='ATTENTION'&&s.status==='WATCHING')).toBe(true);
  expect(JSON.stringify(staff)).not.toMatch(/PRIVATE_|evidence_json|source_json|metrics_json|subject_id|createdBy|investigation|signal_key|detected_at/);expect(m).toEqual(before);
 });
 it('has no separate Staff category or team whitelist, including newly recorded operational concerns',()=>{
  const m=allFourSignalFixture();m.signals[0].title='Another operational concern';m.signals[0].standard_id='new-standard';m.standards.push({...m.standards[0],id:'new-standard',standard_key:'another-operational-standard',title:'Another category',owner_function:'Guest Care'});(m.signals[0].metrics_json.manual as {responsibleFunction:string}).responsibleFunction='Guest Care';
  expect(projectStaffGuestSignals(rows(m),m.standards).items).toEqual(withoutLinks(projectGuestSignals(m,true).items));
  expect(JSON.stringify(projectStaffGuestSignals(rows(m),m.standards))).toContain('Another operational concern');expect(JSON.stringify(projectStaffGuestSignals(rows(m),m.standards))).not.toContain('Management review required');
 });
 it('unlinked operational titles follow House fallback without inventing a category or hiding the concern',()=>{const m=allFourSignalFixture();m.signals[0].standard_id=null;expect(projectStaffGuestSignals(rows(m),m.standards).items).toEqual(withoutLinks(projectGuestSignals(m,true).items))});
 it('lifecycle changes preserve independent reception records and dynamic counts',()=>{const m=allFourSignalFixture();m.signals.find(s=>s.id==='second-reception')!.status='RESOLVED';const value=projectStaffGuestSignals(rows(m),m.standards);expect(value.active).toBe(3);expect(value.items?.filter(s=>s.category==='Reception service')).toHaveLength(1);expect(value.items).toEqual(withoutLinks(projectGuestSignals(m,true).items))});
 it('does not change House/Front Desk restricted-detail behavior',()=>{const m=allFourSignalFixture();expect(projectGuestSignals(m,false).items).toEqual(m.signals.map(()=>({title:'Management review required',severity:'ATTENTION',status:'WATCHING'})));expect(projectGuestSignals(m,true).items?.every(s=>s.href)).toBe(true)});
 it('uses existing management authority for links independently of operational content',()=>{const m=allFourSignalFixture();expect(projectStaffGuestSignals(rows(m),m.standards,true)).toEqual(projectGuestSignals(m,true));expect(projectStaffGuestSignals(rows(m),m.standards).items?.every(s=>!s.href)).toBe(true)});
 it('excludes other domains and terminal Signals before count and projection',()=>{const m=allFourSignalFixture();m.signals.push({...m.signals[0],domain:'FINANCE',title:SIGNAL_PRIVATE});m.signals.push({...m.signals[0],status:'DISMISSED',title:SIGNAL_PRIVATE});expect(projectStaffGuestSignals(rows(m),m.standards).active).toBe(4);expect(JSON.stringify(projectStaffGuestSignals(rows(m),m.standards))).not.toContain(SIGNAL_PRIVATE)});
});

describe('minimal canonical Staff reader',()=>{
 function setup(){const m=allFourSignalFixture();vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','synthetic-test-key');vi.stubEnv('HOUSEOS_PROPERTY_ID','8335835769864192');vi.stubGlobal('fetch',vi.fn(async(input:string)=>new Response(JSON.stringify(input.includes('houseos_signals?')?rows(m):m.standards))))}
 it('reads only property-bound Guest Experience fields, not private evidence or financial domains',async()=>{
  setup();const result=await readStaffGuestSignals();expect(result.active).toBe(4);expect(JSON.stringify(result)).not.toContain(SIGNAL_PRIVATE);
  const calls=vi.mocked(fetch).mock.calls;expect(calls).toHaveLength(2);
  expect(new URL(String(calls[0][0])).searchParams.get('select')).toBe('id,signal_key,detected_at,updated_at,domain,title,severity,status,standard_id,responsibleFunction:metrics_json->manual->>responsibleFunction');
  expect(new URL(String(calls[1][0])).searchParams.get('select')).toBe('id,standard_key,domain,title,status,owner_function');
  for(const [input,init]of calls){const url=new URL(String(input));expect(url.searchParams.get('property_id')).toBe('eq.8335835769864192');expect(url.searchParams.get('domain')).toBe('eq.GUEST_EXPERIENCE');expect(init?.cache).toBe('no-store');expect(init?.method).toBeUndefined();expect(init?.signal).toBeInstanceOf(AbortSignal)}
 });
 it('fails closed on another property before reading',async()=>{setup();vi.stubEnv('HOUSEOS_PROPERTY_ID','another-property');await expect(readStaffGuestSignals()).rejects.toThrow('property');expect(fetch).not.toHaveBeenCalled()});
 it('source failure is unavailable, never current zero',async()=>{setup();vi.mocked(fetch).mockResolvedValue(new Response('{}',{status:503}));await expect(readStaffGuestSignals()).rejects.toThrow()});
 it('confirmed empty canonical data is a truthful zero',async()=>{setup();vi.mocked(fetch).mockImplementation(async()=>new Response('[]'));expect(await readStaffGuestSignals()).toMatchObject({active:0,attention:0,items:[],strongest:null})});
});
