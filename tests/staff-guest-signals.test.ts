import {afterEach,describe,expect,it,vi} from 'vitest';
import {projectStaffGuestSignals,type StaffSignalRow,type StaffSignalStandard} from '@/domain/staff-guest-signals';
import {projectGuestSignals} from '@/domain/guest-experience-pulse';
import {readStaffGuestSignals} from '@/server/three-s-read';
import {approvedSignalFixture,SIGNAL_PRIVATE} from './helpers/staff-guest-signals-fixture';
const rows=()=>approvedSignalFixture().signals.map(s=>({...s,responsibleFunction:(s.metrics_json.manual as {responsibleFunction:string}).responsibleFunction}));
const standards=()=>approvedSignalFixture().standards;
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()});

describe('approved anonymous Staff concerns',()=>{
 it('reproduces baseline restricted placeholders, then matches approved House/Front Desk anonymous copy',()=>{
  const m=approvedSignalFixture(),before=structuredClone(m),old=projectGuestSignals(m,false),approved=projectGuestSignals(m,true),staff=projectStaffGuestSignals(rows(),standards());
  expect(old.items?.map(s=>s.title)).toEqual(['Management review required','Management review required']);
  expect(staff.active).toBe(2);expect(staff.attention).toBe(2);
  expect(staff.items?.map(s=>({category:s.category,description:s.description,severity:s.severity,status:s.status,responsibleFunction:s.responsibleFunction}))).toEqual(approved.items?.map(s=>({category:s.category,description:s.description,severity:s.severity,status:s.status,responsibleFunction:s.responsibleFunction})));
  expect(staff.items?.every(s=>!s.href)).toBe(true);expect(JSON.stringify(staff)).not.toMatch(/PRIVATE_|evidence_json|source_json|metrics_json|subject_id|createdBy|note|signal_key|detected_at/);expect(m).toEqual(before);
 });
 it.each(['unknown-title','unknown-standard','inactive-standard','wrong-domain','unlinked'])('%s stays restricted without copying private text or links',kind=>{
  const s=rows()[0],st=standards();if(kind==='unknown-title')s.title=SIGNAL_PRIVATE;if(kind==='unknown-standard')st[0].standard_key='unreviewed';if(kind==='inactive-standard')st[0].status='DRAFT';if(kind==='wrong-domain')st[0].domain='OTHER';if(kind==='unlinked')s.standard_id=null;
  expect(projectStaffGuestSignals([s],st,true).items).toEqual([{title:'Management review required',severity:'ATTENTION',status:'ACTIVE'}]);
 });
 it('keeps counts/order/severity/status dynamic through lifecycle changes and does not mutate history',()=>{
  const s=rows(),original=structuredClone(s);s.push({...s[0],id:'unreviewed',title:SIGNAL_PRIVATE,severity:'CRITICAL',status:'WATCHING'});s.push({...s[1],id:'resolved',status:'RESOLVED'});s.push({...s[1],id:'dismissed',status:'DISMISSED'});s.push({...s[1],id:'other-domain',domain:'FINANCE'});
  const r=projectStaffGuestSignals(s,standards());expect(r.active).toBe(3);expect(r.attention).toBe(3);expect(r.items?.map(x=>x.title)).toEqual(['Management review required',original[0].title,original[1].title]);
  s[0].status='RESOLVED';expect(projectStaffGuestSignals(s,standards()).active).toBe(2);
 });
 it('preserves deterministic priority order and counts relative to canonical projection',()=>{
  const m=approvedSignalFixture();m.signals.reverse();m.signals[0].status='ACTIVE';m.signals[0].detected_at=m.signals[1].detected_at;
  const staff=projectStaffGuestSignals(m.signals,standards()),house=projectGuestSignals(m,true);expect(staff.items?.map(x=>x.title)).toEqual(house.items?.map(x=>x.title));expect(staff.active).toBe(house.active);expect(staff.attention).toBe(house.attention);
 });
 it('never emits person names or private notes in a free-text team field',()=>{
  const s=rows();s[0].responsibleFunction=SIGNAL_PRIVATE;const st=standards();st[0].owner_function=SIGNAL_PRIVATE;
  expect(projectStaffGuestSignals(s,st).items?.[0].responsibleFunction).toBeNull();expect(JSON.stringify(projectStaffGuestSignals(s,st))).not.toContain(SIGNAL_PRIVATE);
 });
 it('reflects legitimate operational team changes without exposing arbitrary attribution',()=>{const s=rows();s[0].responsibleFunction='Management / Front Desk';expect(projectStaffGuestSignals(s,standards()).items?.[0].responsibleFunction).toBe('Management / Front Desk')});
 it('gates canonical detail links separately and never links restricted concerns',()=>{const s=rows();s.push({...s[0],title:SIGNAL_PRIVATE});expect(projectStaffGuestSignals(s,standards(),true).items?.map(x=>x.href)).toEqual(['/operations/signals?signal=reception',undefined,'/operations/signals?signal=value'])});
 it('keeps automatic Signals anonymous as before',()=>{expect(projectStaffGuestSignals([{...rows()[0],signal_key:'automatic'}],standards()).items).toEqual([{title:'Guest experience signal',severity:'ATTENTION',status:'ACTIVE'}])});
});

describe('minimal canonical Staff reader',()=>{
 function setup(){vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','synthetic-test-key');vi.stubEnv('HOUSEOS_PROPERTY_ID','8335835769864192');return vi.stubGlobal('fetch',vi.fn(async(input:string)=>new Response(JSON.stringify(input.includes('houseos_signals?')?rows():standards()))))}
 it('reads only the two property-bound canonical allowlists, never management evidence or full metadata',async()=>{
  setup();const result=await readStaffGuestSignals();expect(result.active).toBe(2);expect(JSON.stringify(result)).not.toContain(SIGNAL_PRIVATE);
  const calls=vi.mocked(fetch).mock.calls;expect(calls).toHaveLength(2);
  const signalUrl=new URL(String(calls[0][0])),standardUrl=new URL(String(calls[1][0]));
  expect(signalUrl.searchParams.get('select')).toBe('id,signal_key,detected_at,domain,title,severity,status,standard_id,responsibleFunction:metrics_json->manual->>responsibleFunction');
  expect(standardUrl.searchParams.get('select')).toBe('id,standard_key,domain,status,owner_function');
  for(const [input,init]of calls){const url=new URL(String(input));expect(url.searchParams.get('property_id')).toBe('eq.8335835769864192');expect(url.searchParams.get('domain')).toBe('eq.GUEST_EXPERIENCE');expect(init?.cache).toBe('no-store');expect(init?.method).toBeUndefined();expect(init?.signal).toBeInstanceOf(AbortSignal)}
 });
 it('fails closed on another configured property before any read',async()=>{setup();vi.stubEnv('HOUSEOS_PROPERTY_ID','another-property');await expect(readStaffGuestSignals()).rejects.toThrow('property');expect(fetch).not.toHaveBeenCalled()});
 it('does not turn a source failure into a current zero',async()=>{setup();vi.mocked(fetch).mockResolvedValue(new Response('{}',{status:503}));await expect(readStaffGuestSignals()).rejects.toThrow()});
 it('confirmed empty canonical data remains a truthful zero',async()=>{setup();vi.mocked(fetch).mockImplementation(async()=>new Response('[]'));expect(await readStaffGuestSignals()).toMatchObject({active:0,attention:0,items:[],strongest:null})});
});
