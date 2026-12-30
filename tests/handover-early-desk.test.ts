import {afterEach,describe,expect,it,vi} from 'vitest';
import {frontDeskEventHref,nextMorningCheck} from '@/domain/handover-event-link';
import {programmingScope,programmingWriteError} from '@/domain/frontdesk-programming';
import {operatingDateFor} from '@/domain/operating-day';
import {readHandoverEvents} from '@/server/handover-events';

const storage=vi.hoisted(()=>({getSharedDocumentsRaw:vi.fn(),readSharedDocumentFields:vi.fn()}));
vi.mock('@/server/house-store',()=>storage);
const prior='2026-12-31',date='2027-01-01';
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.clearAllMocks();});

describe('Handover opens the correct Front Desk checks before 07:00 CDMX',()=>{
 it.each(['00:00','04:37','06:59'])('recognizes next calendar date at %s across the year boundary',start=>{
  expect(nextMorningCheck(prior,date,start)).toBe(true);
  expect(nextMorningCheck(date,date,start)).toBe(false);
  expect(nextMorningCheck('2026-12-30',date,start)).toBe(false);
 });
 it.each(['07:00','18:00','24:01','06:60','',undefined])('does not pull in a later or invalid check at %s',start=>{
  expect(nextMorningCheck(prior,date,start)).toBe(false);
 });
 it('keeps the original calendar date across shared reads, changed deadlines and writes',async()=>{
  vi.stubEnv('CLOUDBEDS_PROPERTY_ID','8335835769864192');
  vi.useFakeTimers().setSystemTime(new Date('2027-01-01T10:00:00Z'));
  expect(operatingDateFor()).toBe(prior);
  const event={id:'tour:1',date,start:'04:37',end:'08:00',title:'Kitchen tour',status:'PUBLISHED',type:'EVENT'};
  const later={...event,id:'later',start:'07:00'};
  const events=[event,later];
  storage.readSharedDocumentFields.mockResolvedValue({scope:'tools',revision:4,state:{
   calendarEvents:events,eventPlans:[],scheduleAssignments:[],
  }});
  storage.getSharedDocumentsRaw.mockResolvedValue(new Map());
  const {items,issues}=await readHandoverEvents(new Set());
  expect(issues).toEqual([]);
  const brief=items.find(r=>r.id==='event:tour%3A1:check:brief')!;
  expect(brief).toMatchObject({deskStart:event.start,occurrenceDate:date,href:null});
  const link='/app#desk-programme-tour%3A1-brief';
  expect(frontDeskEventHref(brief,prior)).toBe(link);
  expect(frontDeskEventHref({...brief,due:prior+'T20:00'},prior)).toBe(link);
  expect(frontDeskEventHref({...brief,id:'event:tour%3A1:action:brief'},prior)).toBeNull();
  const next=items.find(r=>r.id==='event:later:check:brief')!;
  expect(frontDeskEventHref({...next,due:date+'T04:37'},prior)).toBeNull();
  expect(frontDeskEventHref(next,date)).toBe('/app#desk-programme-later-brief');
  const flag={'tour:1:brief':true};
  expect(programmingWriteError(programmingScope(prior),{},flag,events)).toBeTruthy();
  expect(programmingWriteError(programmingScope(date),{},flag,events)).toBeNull();
  const scope=programmingScope(date);
  storage.getSharedDocumentsRaw.mockResolvedValue(new Map([[scope,{scope,revision:1,state:flag}]]));
  const saved=await readHandoverEvents(new Set());
  expect(saved.issues).toEqual([]);
  expect(saved.items.some(r=>r.id===brief.id)).toBe(false);
  expect(saved.items.some(r=>r.id===next.id)).toBe(true);
 });
});
