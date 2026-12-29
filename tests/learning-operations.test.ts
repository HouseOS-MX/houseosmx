import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {masterAccessProfile} from '@/config/access/permissions';
import {houseDayScore} from '@/domain/house-day-score';
import {learningRanges,type LearningContext} from '@/domain/learning-report';
import {readLearningOperations} from '@/server/learning-operations';
import {readInspectionDecisions} from '@/server/binding-store';

const {records,attendance}=vi.hoisted(()=>({records:vi.fn(),attendance:vi.fn()}));
vi.mock('@/server/house-store',()=>({readSharedDocumentFields:records}));
vi.mock('@/server/time-clock',()=>({report:attendance}));

const today='2026-12-29';
const ctx:LearningContext={
  ...learningRanges('week','2026-12-28',today),profile:masterAccessProfile,
  now:new Date('2026-12-29T18:00:00Z'),today,
  scores:vi.fn(async()=>[]),programme:vi.fn(async()=>({calendarEvents:[],eventPlans:[]})),
};
const base={guest:'PRIVATE',detail:'PRIVATE',category:'Complaint',time:'2026-12-24T05:30:00Z',status:'OPEN'};
const repair={problemClass:'Wi-Fi issue',assetId:'asset-wifi',title:'PRIVATE',area:'PRIVATE',reportedAt:'2026-12-27T14:00:00Z',status:'OPEN'};
const punched={day:'2026-12-24',start:'21:00',name:'PRIVATE',personId:'PRIVATE',status:'Late',late:10};
const failed={at:'2026-12-24T12:45:00Z',kind:'TURNOVER_VERIFICATION_REJECTED',workId:'PRIVATE',unitId:'PRIVATE'};
const passed={...failed,at:'2026-12-24T13:15:00Z',kind:'TURNOVER_VERIFIED_READY'};
const fetcher=vi.fn();

beforeEach(()=>{
  vi.clearAllMocks();
  vi.stubEnv('SUPABASE_URL','https://example.invalid');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','synthetic');
  vi.stubGlobal('fetch',fetcher);
  fetcher.mockImplementation(async()=>Response.json([]));
  records.mockImplementation(async(scope:string)=>({scope,state:{guestCases:[],maintenanceTickets:[]}}));
  attendance.mockResolvedValue({rows:[]});
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()});

it('counts complaints by opening date rather than turnover tasks, closures or another property, and original promises by deadline',async()=>{
  records.mockResolvedValueOnce({scope:'house',state:{guestCases:[
    {...base,id:'a',followUpDue:'2026-12-24T14:00:00Z',followUpStatus:'DUE'},
    {...base,id:'b',category:'No-show'},
    {...base,id:'c',category:'Room move turnover'},
    {...base,id:'d',propertyId:'OTHER'},
    {...base,id:'f',category:'Noise'},
    {...base,id:'g',category:'Noise',time:'2026-12-19'},
    {...base,id:'h',category:'PRIVATE'},
    {...base,id:'e',category:'Guest complaint',time:'2026-12-22T05:55:00Z',status:'RESOLVED',caseClosure:{at:'2026-12-22T12:00:00Z'}},
  ]}});
  const out=await readLearningOperations(ctx,'Owner');
  expect(out.recurring[0]).toMatchObject({value:'1 opened',prior:'1 opened'});
  expect(out.recurring[1]).toMatchObject({title:'Guest issues · Noise',value:'1 case',prior:'1 case'});
  expect(out.recurring[0].evidence).toContain('2026-12-23 · 1');
  expect(out.operational[0]).toMatchObject({value:'1 of 1 missed',prior:'None due'});
  expect(out.recurring[0].links?.[0].href).toContain('caseFrom=2026-12-22&caseTo=2026-12-28');
  expect(JSON.stringify(out)).not.toContain('PRIVATE');
});

it('keeps distinct ticket counts and only uses approved repeat labels and standard responses',async()=>{
  records.mockImplementation(async(scope:string)=>({scope,state:{guestCases:[],maintenanceTickets:[
    {...repair,id:'a'},{...repair,id:'b',status:'CLOSED'},{...repair,id:'c',problemClass:'PRIVATE'},
    {...repair,id:'d',reportedAt:'2026-12-22T05:00Z'},{...repair,id:'e',reportedAt:''},
  ]}}));
  const out=await readLearningOperations(ctx,'Owner');
  expect(out.recurring[1]).toMatchObject({value:'3 reported · partial',prior:'1 reported · partial'});
  expect(out.recurring[1].detail).toContain('House Wi-Fi × 3');
  expect(out.standards[0]).toMatchObject({title:'Wi-Fi issue',value:'2 tickets',prior:'1 ticket'});
  expect(out.standards[0].detail).toContain('Verify affected zone');
  expect(JSON.stringify(out)).not.toContain('PRIVATE');
});

it('measures lateness from actual shift punches, keeping missing and untracked shifts separate',async()=>{
  attendance.mockResolvedValue({rows:[punched,{...punched,late:1},{...punched,late:0,status:'On time'},
    {...punched,day:'2026-12-20',status:'Not tracked'},{...punched,status:'Missing'}]});
  const out=await readLearningOperations(ctx,'Operations Manager');
  expect(attendance).toHaveBeenCalledWith({from:'2026-12-15',to:'2026-12-28'});
  const arrivals=out.operational.find(i=>i.title==='Staff arrivals');
  expect(arrivals).toMatchObject({value:'2 of 3 late · 11 min',prior:'Not tracked'});
  expect(arrivals?.detail).toContain('1 missing');
  expect(JSON.stringify(out)).not.toContain('PRIVATE');
});

it('bounds the two inspection decisions by property, time and minimal columns, paging deterministically',async()=>{
  fetcher.mockResolvedValueOnce(Response.json(Array(500).fill(failed))).mockResolvedValueOnce(Response.json([passed]));
  expect(await readInspectionDecisions('2026-12-20','2026-12-27')).toHaveLength(501);
  const query=new URL(fetcher.mock.calls[1][0]).searchParams;
  expect(query.get('offset')).toBe('500');
  expect(query.get('property_id')).toBe('eq.8335835769864192');
  expect(query.get('event_type')).toBe('in.(TURNOVER_VERIFICATION_REJECTED,TURNOVER_VERIFIED_READY)');
  expect(query.getAll('occurred_at')).toEqual(['gte.2026-12-20','lt.2026-12-27']);
  expect(query.get('select')).not.toMatch(/guest|reservation|actor|reason|\*/i);
});

it('counts one rejection per turnover and shows later passes separately from inspection deadline misses',async()=>{
  fetcher.mockResolvedValueOnce(Response.json([failed,failed,passed,{...failed,workId:'next',at:'2026-12-24T17:10:00Z'}]));
  const out=await readLearningOperations(ctx,'Owner');
  const item=out.recurring.find(i=>i.title==='Inspection rework');
  expect(item).toMatchObject({value:'2 rejected · partial',prior:'No records'});
  expect(item?.detail).toContain('1 later passed');
  expect(item?.evidence).toContain('2026-12-23 · 1');
  expect(item?.evidence).toContain('2026-12-24 · 1');
  expect(out.standards.some(i=>i.title==='Turnover checklist')).toBe(true);
  expect(JSON.stringify(out)).not.toContain('PRIVATE');
});

it('uses only closed, current-rule scores for the inspection deadline and counts overdue days once',async()=>{
  const score=(date:string,version:3|4)=>houseDayScore(date,date+'T16:00:00Z','CLOSED',[
    {area:'Operations',key:'inspections',credit:.8,units:{missed:4},label:'PRIVATE',detail:'PRIVATE'},
    {area:'Operations',key:'exceptions',credit:0,units:{missed:3},label:'PRIVATE',detail:'PRIVATE'},
    {area:'Operations',key:'maintenance',credit:0,units:{missed:1},label:'PRIVATE',detail:'PRIVATE'},
    {area:'Operations',key:'morningHuddle',credit:.5,label:'PRIVATE',detail:'PRIVATE'},
  ],version);
  const out=await readLearningOperations({...ctx,scores:async()=>[
    score('2026-12-27',3),score('2026-12-28',4),{...score('2026-12-26',4),status:'LIVE'},
  ]},'Owner');
  expect(out.operational.find(i=>i.title==='Inspection deadlines')).toMatchObject({value:'4 missed · 1/7 days',prior:'Unconfirmed'});
  expect(out.operational.find(i=>i.title==='Overdue at day close')?.value).toBe('2 of 2 confirmed · partial');
  expect(out.standards[0].value).toContain('Morning huddle');
  expect(JSON.stringify(out)).not.toContain('PRIVATE');
});

it('does not request unapproved sources and isolates failed reads from available ones',async()=>{
  const restricted={...masterAccessProfile,permissions:['TOOLS_REPORTS'] as ['TOOLS_REPORTS']};
  const empty={recurring:[],operational:[],standards:[]};
  expect(await readLearningOperations({...ctx,profile:restricted},'Staff')).toEqual(empty);
  expect(await readLearningOperations({...ctx,profile:{...masterAccessProfile,properties:['OTHER']}},'Owner')).toEqual(empty);
  for(const fn of [records,attendance,ctx.scores,fetcher])expect(fn).not.toHaveBeenCalled();
  records.mockRejectedValueOnce(Error('PRIVATE'));
  fetcher.mockResolvedValueOnce(Response.json([{...failed,workId:null}]));
  const out=await readLearningOperations(ctx,'Owner');
  expect(out.recurring.map(i=>i.value)).toEqual(['Unavailable','0 reported','Unavailable']);
  expect(JSON.stringify(out)).not.toContain('PRIVATE');
});
