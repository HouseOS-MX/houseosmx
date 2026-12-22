import {describe,it,expect,vi,afterEach} from 'vitest';
import {guestCards,signalAge} from '@/domain/guest-signal-memory';
import {projectGuestSignals} from '@/domain/guest-experience-pulse';
import {guestHistory} from '@/app/operations/signals/review';
import {allFourSignalFixture} from './helpers/staff-guest-signals-fixture';
import type {SignalWorkspace} from '@/server/manual-signals';

afterEach(()=>vi.useRealTimers());
function model(){
 const m=allFourSignalFixture();
 const specimen=m.signals[0];
 for(const row of m.signals)row.updated_at=row.detected_at;
 function add(id:string,title:string,standard_id:string,updated_at:string,severity:'WATCH'|'ATTENTION'='WATCH'){
  m.signals.push({...specimen,id,signal_key:'manual-review:'+id,title,standard_id,updated_at,detected_at:updated_at,severity});
 }
 const nov='2026-11-17T15:00:00Z',dec='2026-12-21T15:00:00Z';
 m.signals[1].updated_at='2026-11-30T15:00:00Z';
 add('wait','Reported slow check-in','welcome',nov,'ATTENTION');
 add('noise','Listing-summary watch: rooftop noise','sleep',nov);
 add('heater','Listing-summary watch: shower hot water','water','2026-11-30T15:00:00Z');
 add('cold','Guest reported cold showers','water',dec,'ATTENTION');
 add('tour','Guest questioned the value of the Frida Kahlo tour','value',dec);
 return m;
}
describe('Guest issue memory',()=>{
 it('starts review on day 30 in Mexico City and does not invent an age',()=>{
  expect(signalAge('2026-11-22T05:59:59Z','2026-12-21')).toBe(30);
  expect(signalAge('2026-11-22T06:00:00Z','2026-12-21')).toBe(29);
  expect(signalAge('unknown')).toBeNull();
 });
 it('groups nine reports as six topics, retaining every link, highest severity and four reviews',()=>{
  vi.useFakeTimers().setSystemTime(new Date('2026-12-22T15:32:00Z'));
  const m=model(),before=structuredClone(m),pulse=projectGuestSignals(m,true),cards=guestCards(pulse.items!);
  expect(cards).toHaveLength(6);
  expect(cards.filter(c=>c.due)).toHaveLength(4);
  expect(cards.filter(c=>c.strongest.severity==='ATTENTION')).toHaveLength(5);
  expect(cards.find(c=>c.latest.id==='tour')?.strongest.id).toBe('value');
  expect(new Set(cards.flatMap(c=>c.rows.map(r=>r.href))).size).toBe(9);
  expect(m).toEqual(before);
  expect(JSON.stringify(projectGuestSignals(m,false))).not.toMatch(/group|reviewDue|reception|sourceId/);
 });
 it('keeps earlier work visible and reviewable across pages without counting closed reports as active',()=>{
  const index=model().signals.map(r=>({...r,sourceId:r.id,followUpDate:null}));
  const workspace:SignalWorkspace={signals:[],sources:[],standards:[],page:1,hasMore:false,index};
  const topic=()=>guestHistory(workspace,'2026-12-22').find(g=>g.title==='Reception service')!;
  index[0].updated_at='2026-12-21T13:00:00Z';
  expect(topic().due).toHaveLength(1);
  index[2].status='RESOLVED';
  expect(topic().open).toHaveLength(1);
  expect(topic().due).toHaveLength(0);
  expect(topic().rows).toHaveLength(2);
  expect(topic().sources).toBe(2);
  index[2].sourceId=index[0].sourceId;
  expect(topic().sources).toBe(1);
  index[0].status='DISMISSED';
  expect(topic().open).toHaveLength(0);
  expect(topic().rows).toHaveLength(2);
 });
 it('keeps different standards and automated signals separate',()=>{
  const m=model();
  m.signals[0].standard_id='other';
  m.signals.find(r=>r.id==='cold')!.signal_key='automatic';
  expect(guestCards(projectGuestSignals(m,true).items!)).toHaveLength(8);
 });
});
