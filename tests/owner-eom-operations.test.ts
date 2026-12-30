import {beforeEach,describe,expect,it,vi} from 'vitest';
import {masterAccessProfile} from '@/config/access/permissions';
import type {EomContext,EomSection} from '@/domain/owner-eom';
import {reportingDates} from '@/domain/reporting-period';

const saved=vi.hoisted(()=>({
  read:vi.fn(),fields:vi.fn(),scores:vi.fn(),reviews:vi.fn(),decisions:vi.fn(),attendance:vi.fn()
}));
vi.mock('@/server/house-store',()=>({getSharedDocumentRaw:saved.read,readSharedDocumentFields:saved.fields}));
vi.mock('@/server/house-score-record',()=>({closedScores:saved.scores}));
vi.mock('@/server/hostelworld-reputation',()=>({readHostelworldReputation:saved.reviews}));
vi.mock('@/server/binding-store',()=>({readInspectionDecisions:saved.decisions}));
vi.mock('@/server/time-clock',()=>({report:saved.attendance}));
import {ownerOperations} from '@/server/owner-eom-operations';

const property='8335835769864192',from='2026-12-01',to='2026-12-31';
const ctx:EomContext={period:'2026-12',from,to,dates:reportingDates(from,to),now:new Date('2027-01-08T17:00:00Z'),
  profile:masterAccessProfile,role:'Owner',userId:'own',nights:Promise.resolve(new Map())};
const metric=(s:EomSection,label:string)=>s.metrics.find(m=>m.label===label);
const caseRow={category:'Complaint',time:from,status:'OPEN',id:'case-secret',guest:'guest-secret',detail:'note-secret'};
const entry={id:'entry-secret',date:from,area:'area-secret',issue:'issue-secret',action:'action-secret',
  evidence:'evidence-secret',classification:'Pending review',source:'Deeper House',recordedAt:from};
const scope='owner-interventions-v1:'+property;

beforeEach(()=>{
  vi.resetAllMocks();
  saved.fields.mockImplementation(async (key:string)=>({scope:key,state:{guestCases:[],maintenanceTickets:[]}}));
  saved.read.mockResolvedValue(null);
  saved.scores.mockResolvedValue([]);
  saved.decisions.mockResolvedValue([]);
  saved.attendance.mockResolvedValue({enabled:false,rows:[]});
  saved.reviews.mockResolvedValue({state:{snapshots:[]}});
});

describe('Owner EOM operating evidence',()=>{
  it('uses the complaint activity at close and excludes unrelated cases and out-of-month outcomes',async()=>{
    saved.fields.mockResolvedValueOnce({scope:'house',state:{guestCases:[
      {...caseRow,id:'in',time:'2027-01-01T04:30:00Z',status:'RESOLVED',
        caseClosure:{at:'2027-01-01T07:00:00Z',outcome:'GUEST_CONFIRMED_RECOVERY'},guestOutcome:'RECOVERED'},
      {...caseRow,id:'prior',time:'2026-12-01T05:30:00Z'},
      {...caseRow,id:'outside',time:'2027-01-01T06:00:00Z'},
      {...caseRow,id:'conduct',conduct:{}},
      {...caseRow,id:'other',propertyId:'other'},
      {...caseRow,id:'desk',status:'RESOLVED',caseClosure:{at:to,outcome:'HANDLED_AT_DESK',actorId:'staff-secret'}},
      {...caseRow,id:'recovered',status:'RESOLVED',guestOutcome:'RECOVERED',followUpStatus:'COMPLETED',guestOutcomeAt:to}
    ]}});
    const [guest]=await ownerOperations(ctx);
    expect(guest.headline).toMatchObject({value:'3',note:expect.stringContaining('1 still open at close')});
    expect(metric(guest,'Guest-confirmed recovery')?.value).toBe('1 / 2');
    expect(guest.recommendations?.[0]).toMatchObject({evidence:expect.stringContaining('1 of 3'),impact:expect.any(String),action:expect.any(String)});
    expect(JSON.stringify(guest)).not.toContain('secret');
  });

  it('restores a December closure erased by a January reopening, withholding unknown outcomes',async()=>{
    const closed={from:{status:'OPEN'},to:{status:'RESOLVED'},action:'CLOSE_GUEST_CASE',at:'2027-01-01T04:30:00Z',
      request:JSON.stringify({type:'CLOSE_GUEST_CASE',outcome:'GUEST_CONFIRMED_RECOVERY',note:'secret'})};
    const reopened={from:closed.to,to:closed.from,action:'REOPEN_CASE',at:'2027-01-01T06:00:00Z'};
    const row={...caseRow,guestOutcome:'UNKNOWN',lifecycleHistory:[closed,reopened]};
    saved.fields.mockResolvedValueOnce({scope:'house',state:{guestCases:[row]}});
    const [guest]=await ownerOperations(ctx);
    expect(guest.headline.note).toBe('0 still open at close · 0 reopened');
    expect(metric(guest,'Guest-confirmed recovery')?.value).toBe('1 / 1');
    expect(JSON.stringify(guest)).not.toContain('secret');
    saved.fields.mockResolvedValueOnce({scope:'house',state:{guestCases:[
      {...row,lifecycleHistory:[{...closed,request:'unknown'},reopened]}
    ]}});
    const [unknown]=await ownerOperations(ctx);
    expect(metric(unknown,'Guest-confirmed recovery')).toMatchObject({value:'Unavailable',partial:true});
    saved.fields.mockResolvedValueOnce({scope:'house',state:{guestCases:[
      {...row,lifecycleHistory:[reopened],caseClosure:{at:to,outcome:'HANDLED_AT_DESK',actorId:'staff-secret'}}
    ]}});
    const [legacy]=await ownerOperations(ctx);
    expect(metric(legacy,'Guest-confirmed recovery')?.value).toBe('0 / 1');
  });

  it('shows only repeated non-sensitive guest categories with dated in-month openings',async()=>{
    const noise={...caseRow,category:'Noise'};
    const rows=[noise,{...noise,id:'2',time:'2027-01-01T05:30:00Z'},{...noise,id:'3',time:to},
      {...noise,id:'4',time:'2027-01-01T06:01:00Z'},{...noise,id:'5',propertyId:'elsewhere'},
      {...noise,id:'6',conduct:{}},{...noise,id:'7',intake:{risk:'yes'}},{...noise,id:'8',time:'2026-11-30'},
      {...noise,id:'9',category:'Safety'},{...noise,id:'10',category:'secret'},{...noise,id:'11',category:'secret'}];
    saved.fields.mockResolvedValueOnce({scope:'house',state:{guestCases:rows}});
    const [guest]=await ownerOperations(ctx);
    expect(metric(guest,'Recurring guest issue')).toMatchObject({value:'Noise',note:'3 dated cases opened this month'});
    expect(guest.recommendations?.[0]).toMatchObject({evidence:expect.stringContaining('3 dated cases'),action:expect.stringContaining('shift and location')});
    expect(JSON.stringify(guest)).not.toContain('secret');
    saved.fields.mockResolvedValueOnce({scope:'house',state:{guestCases:rows.slice(2)}});
    const [one]=await ownerOperations(ctx);
    expect(metric(one,'Recurring guest issue')).toBeUndefined();
    expect(one.recommendations).toEqual([]);
  });

  it('does not present undated historical complaints as settled or count them as this month',async()=>{
    saved.fields.mockResolvedValueOnce({scope:'house',state:{guestCases:[{...caseRow,time:'unknown'}]}});
    const [guest]=await ownerOperations(ctx);
    expect(guest.headline).toMatchObject({partial:true,value:'Unavailable'});
    expect(metric(guest,'Guest-confirmed recovery')?.partial).toBe(true);
    expect(guest.recommendations).toEqual([]);
  });

  it('ties a missed follow-up recommendation to the original due date',async()=>{
    saved.fields.mockResolvedValueOnce({scope:'house',state:{guestCases:[
      {...caseRow,followUpDue:'2026-12-31T20:00:00Z',followUpStatus:'COMPLETED',guestOutcomeAt:'2027-01-02T00:00:00Z'},
      {...caseRow,id:'later',followUpDue:'2027-01-01T12:00:00Z',followUpStatus:'DUE'}
    ]}});
    const [guest]=await ownerOperations(ctx);
    expect(metric(guest,'On-time follow-ups')?.value).toBe('0 / 1');
    expect(guest.recommendations?.[0].evidence).toContain('1 of 1');
  });

  it('separates the observed listing rating from new review scores, preserving partial coverage',async()=>{
    saved.read.mockImplementation(async(key:string)=>({scope:key,state:{version:1,propertyId:property,through:'2027-01-01',days:[
      {date:'2026-12-30',count:1,totalTenths:90},{date:to,count:2,totalTenths:150},
      {date:'2027-01-01',count:4,totalTenths:400}
    ]}}));
    saved.reviews.mockResolvedValue({state:{snapshots:[{propertyId:property,scale:10,observedDate:to,rating:9.1},
      {propertyId:property,scale:10,observedDate:'2027-01-03',rating:6.2}]}});
    const [guest]=await ownerOperations(ctx);
    expect(metric(guest,'Hostelworld listing')).toMatchObject({value:'9.10 / 10',note:expect.stringContaining(to)});
    expect(metric(guest,'New reviews')).toMatchObject({value:'3',partial:true,note:'8.00 / 10 average · 2/31 days covered'});
  });

  it('uses closed scores only, with the correct inspection formula and handover sample',async()=>{
    const items=[{key:'inspections',area:'Operations',state:'MISSED',units:{missed:2}},
      {key:'handover',area:'Operations',state:'MET',credit:1}];
    saved.scores.mockResolvedValue([
      {date:'2026-12-27',status:'CLOSED',formula:4,percent:100,items},
      {date:'2026-12-28',status:'CLOSED',formula:3,percent:75,items},
      {date:'2026-12-29',status:'CLOSED',formula:4,percent:80,items},
      {date:'2026-12-30',status:'LIVE',formula:4,percent:100,items},
      {date:to,status:'CLOSED',formula:4,percent:null,items:[]},
    ]);
    const [,ops]=await ownerOperations(ctx);
    expect(ops.headline).toMatchObject({value:'77.5%',partial:true,note:expect.stringContaining('2/31')});
    expect(metric(ops,'Manager handover')?.value).toBe('2 / 2');
    expect(metric(ops,'Missed inspection deadlines')).toMatchObject({value:'2',partial:true,note:expect.stringContaining('1/31')});
    expect(ops.recommendations?.[0].evidence).toContain('2 missed');
  });

  it('counts unique turnovers by operating date, and repairs open at month-end despite later closure',async()=>{
    const rejected={kind:'TURNOVER_VERIFICATION_REJECTED',workId:'work-secret',unitId:'unit-secret',at:'2027-01-01T10:00:00Z'};
    saved.decisions.mockResolvedValue([rejected,rejected,{...rejected,kind:'TURNOVER_VERIFIED_READY'},
      {...rejected,kind:'TURNOVER_VERIFIED_READY',unitId:'other'}]);
    const ticket={reportedAt:from,severity:'URGENT',status:'CLOSED'};
    saved.fields.mockImplementation(async(key:string)=>({scope:key,state:{guestCases:[],maintenanceTickets:[
      {...ticket,id:'ticket-secret',closedAt:'2027-01-01T17:00:00Z'},
      {...ticket,id:'old-open',reportedAt:'2026-11-06',closedAt:'2027-01-02'},
      {...ticket,id:'old-closed',reportedAt:'2026-08-01',closedAt:'2026-12-01'},
      {...ticket,id:'done',closedAt:to},{...ticket,id:'future',reportedAt:'2027-01-01'}
    ]}}));
    const [,ops]=await ownerOperations(ctx);
    expect(saved.decisions).toHaveBeenCalledWith('2026-12-01T13:00:00.000Z','2027-01-01T13:00:00.000Z');
    expect(metric(ops,'Inspection rework')).toMatchObject({value:'1 / 2',partial:true});
    expect(metric(ops,'Repairs reported')).toMatchObject({value:'2',note:expect.stringContaining('1 still open at close')});
    expect(metric(ops,'All repairs open at close')).toMatchObject({value:'2',note:'1 carried in · 2 urgent or critical'});
    expect(ops.recommendations?.[0].finding).toContain('Priority');
    expect(JSON.stringify(ops)).not.toContain('secret');
  });

  it('distinguishes a single open priority ticket from a larger queue',async()=>{
    saved.fields.mockImplementation(async(key:string)=>({scope:key,state:{guestCases:[],maintenanceTickets:[
      {reportedAt:from,severity:'URGENT',status:'OPEN',id:'repair'}
    ]}}));
    const [,ops]=await ownerOperations(ctx);
    expect(ops.recommendations?.[0].evidence).toContain('only open ticket');
  });

  it('keeps missing shifts out of the lateness denominator and avoids exposing personal data',async()=>{
    saved.attendance.mockResolvedValue({enabled:true,rows:[
      {name:'staff-secret',day:to,status:'Missing'},{day:from,status:'Not tracked'},
      {day:from,arrivalDay:from,status:'Late',late:3},{day:from,arrivalDay:from,status:'On time',late:0},
      {day:to,arrivalDay:'2027-01-01',status:'Late',late:12}
    ]});
    const [,ops]=await ownerOperations(ctx);
    expect(saved.attendance).toHaveBeenCalledWith({from,to});
    expect(metric(ops,'Late arrivals')).toMatchObject({value:'1 / 2',partial:true,note:'3 min late · 2 missing clock-ins · 1 untracked shift'});
    expect(JSON.stringify(ops)).not.toContain('secret');
  });

  it('uses only private interventions and classifications recorded by close for the bound owner',async()=>{
    saved.read.mockResolvedValue({scope,state:{version:1,ownerUserId:'own',propertyId:property,
      entries:[entry,{...entry,id:'b',recordedAt:'2027-01-05'}],
      decisions:[{entryId:entry.id,at:to,classification:'Avoidable',note:'review-secret'},
        {entryId:entry.id,at:'2027-01-02',classification:'Owner required',note:'later-secret'}]}});
    const [,ops]=await ownerOperations(ctx);
    expect(metric(ops,'Owner interventions')).toMatchObject({value:'1',note:expect.stringContaining('1 avoidable')});
    expect(ops.recommendations?.[0].evidence).toContain('1 of 1');
    expect(JSON.stringify(ops)).not.toContain('secret');
    const [,other]=await ownerOperations({...ctx,userId:'other'});
    expect(metric(other,'Owner interventions')?.value).toBe('Unavailable');
    expect(other.recommendations).toEqual([]);
  });

  it('isolates failed source reads and enforces property, role and source permissions',async()=>{
    await expect(ownerOperations({...ctx,role:'Reception'})).rejects.toThrow();
    await expect(ownerOperations({...ctx,profile:{...ctx.profile,properties:[]}})).rejects.toThrow();
    expect(saved.read).not.toHaveBeenCalled();
    saved.fields.mockRejectedValue(Error('secret'));
    saved.scores.mockRejectedValue(Error('secret'));
    const [guest,ops]=await ownerOperations(ctx);
    expect(guest.headline.partial).toBe(true);
    expect(ops.headline.partial).toBe(true);
    expect(metric(ops,'Inspection rework')?.value).toBe('Unavailable');
    expect(metric(ops,'Late arrivals')?.value).toBe('Unavailable');
    expect(JSON.stringify([guest,ops])).not.toContain('secret');
  });
});
