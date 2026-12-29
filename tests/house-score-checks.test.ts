import {beforeEach,expect,it,vi} from 'vitest';
import {BAR_CHECKLIST_PROPERTY as propertyId,barChecklistItems} from '@/domain/bar-checklists';
import {isScoredRepair,repairDeadline} from '@/domain/maintenance-deadline';
import type {MaintenanceTicket} from '@/domain/tools';
import {checkIds} from '@/domain/house-manager-day';
import {TURNOVER_ACCEPTANCE_CRITERIA,TURNOVER_VERIFIED_READY_STANDARD} from '@/domain/turnover-acceptance';
import {houseDayScore,type HouseScoreInput} from '@/domain/house-day-score';
import {closedBarChecks,closedInspectionChecks,houseScoreChecks} from '@/server/house-score-checks';
import {readScoreRecord,storedScoreRecord,scoreScope,scoreWriter} from '@/server/house-score-record';
import {inspectionHistoryScope} from '@/server/turnover-inspection-history';

const f=vi.hoisted(()=>({docs:vi.fn(),fields:vi.fn(),events:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocumentsRaw:f.docs,readSharedDocumentFieldsMany:f.fields}));
vi.mock('@/server/binding-store',()=>({readBedInspectionEvents:f.events}));
const date='2026-12-28',bar='bar-checklists:'+propertyId+':'+date,manager='house-manager-day:'+propertyId+':'+date;
const instant=(time:string)=>new Date((time<='07:00:00'?'2026-12-29':date)+'T'+time+'-06:00');
const boundary=new Date('2026-12-29T07:00:00-06:00');
const docs=new Map<string,unknown>();
function save(scope:string,state:unknown,revision=1){
 docs.set(scope,{scope,state,revision,updatedAt:instant('18:20').toISOString(),updatedBy:'private'});
}
function controls(maintenanceTickets:unknown[]=[],exceptions:unknown[]=[],operatingDate=date){
 f.fields.mockResolvedValue(new Map([['tools',{state:{maintenanceTickets}}],['house',{state:{exceptions,operatingDate}}]]));
}
function receipts(at:string,closingAt='02:00:00'){
 const history=[...barChecklistItems.OPENING,...barChecklistItems.CLOSING].map(({id},index)=>{
  const opening=index<barChecklistItems.OPENING.length;
  return {phase:opening?'OPENING':'CLOSING',itemId:id,completedAt:instant(opening?at:closingAt).toISOString(),
   operationId:'op'+index,requestedRevision:index,actorUserId:'private',completedBy:'private',actorRole:'Bar'};
 });
 save(bar,{date,history,propertyId,version:1},history.length);
}
async function score(time:string,closing=false){
 const now=instant(time);
 const rows=await houseScoreChecks(date,now,closing);
 expect(new Set(rows.map(r=>r.key)).size).toBe(rows.length);
 expect(JSON.stringify(rows)).not.toContain('private');
 return Object.fromEntries(rows.map(r=>[r.key,r.credit]));
}

beforeEach(()=>{
 vi.resetAllMocks();docs.clear();f.docs.mockResolvedValue(docs);controls();f.events.mockResolvedValue([]);
 save(inspectionHistoryScope(date),{rows:[],releases:{asOf:instant('10:28').toISOString(),rows:[]}});
});

it('counts recorded manager checklist items only after their due time and keeps them after midnight',async()=>{
 save(manager,{'morning-huddle-1':'yes','handover-2':'yes',closing:'private'});
 expect(await score('10:29')).toMatchObject({walkthrough:'PENDING',morningHuddle:'PENDING',inspections:'NA'});
 expect(await score('10:40')).toMatchObject({walkthrough:0,morningHuddle:1/7,afternoonHuddle:'PENDING'});
 expect(await score('16:10')).toMatchObject({afternoonHuddle:0,handover:'PENDING',housekeeping:'PENDING'});
 expect(await score('00:25')).toMatchObject({handover:1/8,housekeeping:0,closing:'PENDING'});
 expect(f.events).not.toHaveBeenCalled();
});
it('counts all dated work at close without reading notes or staff data into the breakdown',async()=>{
 save(manager,Object.fromEntries(checkIds.map(id=>[id,'yes'])));
 receipts('17:30:25');
 save(inspectionHistoryScope(date),{rows:[],releases:{asOf:instant('06:55').toISOString(),rows:[]}});
 const closed=await houseScoreChecks(date,instant('06:55'),true);
 expect(houseDayScore(date,instant('06:55').toISOString(),'CLOSED',closed)).toMatchObject({percent:100,partial:false});
 expect(closed.every(r=>r.credit===1||r.credit==='NA')).toBe(true);
 expect(JSON.stringify(closed)).not.toContain('private');
});
it('scores the timed reminder at 17:30, all unsigned work at close and only proven late work at half credit',async()=>{
 expect(await score('17:30')).toMatchObject({opening:'PENDING',closing:'PENDING'});
 expect(await score('17:31')).toMatchObject({opening:0,closing:'PENDING'});
 expect(await score('06:55',true)).toMatchObject({opening:0,closing:0});
 receipts('17:31:00');
 expect(await score('03:00')).toMatchObject({opening:0.5,closing:'PENDING'});
 expect(await score('06:55',true)).toMatchObject({opening:14.5/15,closing:1});
});
it('limits the live reminder to one point even without sales, then counts it once in the 15 opening checks',async()=>{
 const asOf=instant('03:00').toISOString();
 async function opening(closing=false){
  const rows=await houseScoreChecks(date,new Date(asOf),closing);
  const result=houseDayScore(date,asOf,closing?'CLOSED':'LIVE',rows);
  return result.items.filter(item=>item.key==='opening');
 }
 expect(await opening()).toEqual([expect.objectContaining({label:'17:30 group reminder',state:'MISSED',lost:1})]);
 receipts('17:31:00');
 expect(await opening()).toEqual([expect.objectContaining({state:'PARTIAL',lost:0.5})]);
 const closed=await opening(true);
 expect(closed).toMatchObject([{label:'Bar opening',credit:14.5/15}]);
 // Only Operations and Bar are measured here, with two equally weighted Bar lists.
 expect(closed[0].lost).toBeCloseTo(25*0.5/15);
 receipts('17:30:59');
 expect(await opening()).toEqual([expect.objectContaining({state:'MET',lost:0})]);
});
it('verifies both live scoring versions without shifting sales or other deductions',async()=>{
 const at=instant('18:30'),asOf=at.toISOString();
 const row=(area:HouseScoreInput['area'],key:string,credit:number):HouseScoreInput=>({area,key,credit,label:key,detail:key});
 const inputs=[...await houseScoreChecks(date,at,false),row('Rooms','occupancy',0.8),row('Bar','sales',0.6),
  row('Front Desk','dob',1),row('Front Desk','followUp',1),row('Front Desk','birthday',1),
  row('Activities','preflight',1),row('Activities','execution',1)];
 const prior=houseDayScore(date,asOf,'LIVE',inputs,1),current=houseDayScore(date,asOf,'LIVE',inputs);
 expect(prior.items.find(i=>i.key==='opening')?.lost).toBeCloseTo(100*20/(90*2));
 expect(current.items.find(i=>i.key==='opening')?.lost).toBe(1);
 expect(current.items.filter(i=>i.key!=='opening')).toEqual(prior.items.filter(i=>i.key!=='opening'));
 const read=(state:unknown)=>readScoreRecord({scope:scoreScope(date),revision:1,updatedAt:asOf,
  updatedBy:scoreWriter,state},date);
 const legacy={version:1,property:propertyId,score:prior};
 const saved=storedScoreRecord({version:2,property:propertyId,score:current});
 expect(read(legacy)).toMatchObject(legacy);
 expect(saved).toMatchObject({...legacy,livePercent:current.percent});
 expect(read(saved)).toMatchObject({version:2,score:current});
 expect(read({...saved,livePercent:100})).toBeNull();
 expect(read({...saved,score:current})).toBeNull();
 expect(read({...legacy,version:3})).toBeNull();
});
it('re-reads only the correct bar day for receipts up to the last second before rollover',async()=>{
 receipts('17:30:10','06:59:59');
 expect((await closedBarChecks(date,boundary)).map(r=>r.credit)).toEqual([1,1]);
 expect(f.docs).toHaveBeenCalledWith([bar]);
 expect(f.fields).not.toHaveBeenCalled();
 receipts('17:30:10','07:00:00');
 expect((await closedBarChecks(date,boundary)).map(r=>r.credit)).toEqual(['UNCONFIRMED','UNCONFIRMED']);
});
it('keeps lost or damaged evidence distinct from confirmed blank checklists',async()=>{
 f.docs.mockRejectedValueOnce(Error('read failed'));
 f.fields.mockRejectedValueOnce(Error('read failed'));
 expect(await score('06:55',true)).toMatchObject({closing:'UNCONFIRMED',handover:'UNCONFIRMED',
  inspections:'UNCONFIRMED',maintenance:'UNCONFIRMED',exceptions:'UNCONFIRMED'});
 save(manager,{'handover-2':'maybe'});save(bar,{date,propertyId,version:1,history:[]},2);
 expect(await score('06:55',true)).toMatchObject({opening:'UNCONFIRMED',handover:'UNCONFIRMED'});
});
it('uses the first occupancy of the specific turnover bed, including skipped and late inspections',async()=>{
 const occupiedAt=instant('16:00').toISOString();
 const row={workId:'turnover-'+date+'-bed',roomID:'bed',houseRoomId:'room-10',bedNumber:3,releasedAt:instant('14:20').toISOString(),occupiedAt};
 const proof={...row,verifiedAt:occupiedAt,verifier:'private',status:'VERIFIED',acceptanceStandard:TURNOVER_VERIFIED_READY_STANDARD,
  acceptanceCriteria:TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id)};
 save(inspectionHistoryScope(date),{rows:[row,row],releases:{asOf:instant('16:59').toISOString(),rows:[row]}});
 expect((await score('17:00')).inspections).toBe(0);
 f.events.mockResolvedValueOnce([proof]);
 expect((await score('17:00')).inspections).toBe(1);
 f.events.mockResolvedValueOnce([{...proof,verifiedAt:instant('16:01').toISOString()},{...proof,roomID:'other'}]);
 expect((await score('17:00')).inspections).toBe(0);
 f.events.mockRejectedValueOnce(Error('read failed'));
 expect((await score('17:00')).inspections).toBe('UNCONFIRMED');
});
it('respects original maintenance SLAs, ignores duplicate and past-day exceptions, and never assumes an unknown deadline',async()=>{
 const createdAt=instant('11:00').toISOString();
 const ticket={id:'ticket',severity:'URGENT',status:'OPEN',reportedAt:createdAt,due:'Same day'};
 const issue={id:'issue',status:'OPEN',kind:'ROOM',severity:'CRITICAL',deadline:'Immediate',createdAt,sourceRef:'other'};
 controls([ticket],[{...issue,sourceRef:'ticket'},{...issue,kind:'ROSTER_GAP',id:'roster',sourceRef:'2026-12-27'}]);
 expect(await score('11:30')).toMatchObject({maintenance:'PENDING',exceptions:1});
 expect(await score('00:30')).toMatchObject({maintenance:0,exceptions:1});
 controls([{...ticket,status:'CLOSED'}],[issue]);
 expect(await score('18:00')).toMatchObject({maintenance:1,exceptions:0});
 controls([{...ticket,due:'To be confirmed'}],[{...issue,deadline:'2026-12-29T10:00'}]);
 expect(await score('06:55',true)).toMatchObject({maintenance:'UNCONFIRMED',exceptions:'NA'});
 controls([],[],'2026-12-27');
 expect((await score('12:00')).exceptions).toBe('UNCONFIRMED');
});
it('does not turn a wrong-day inspection or an unrecognized control state into an all clear',async()=>{
 const row={workId:'turnover-'+date+'-bed',roomID:'bed',occupiedAt:'2026-12-27T17:00:00Z'};
 save(inspectionHistoryScope(date),{rows:[row]});
 controls([{id:'ticket',severity:'URGENT',status:'invalid'}],[{id:'issue',status:'OPEN',severity:'invalid'}]);
 expect(await score('18:00')).toMatchObject({inspections:'UNCONFIRMED',maintenance:'UNCONFIRMED',exceptions:'UNCONFIRMED'});
});
it('names the specific missing tasks using only checklist text and bounds long lists',async()=>{
 const completed=checkIds.filter(id=>!['readiness-1','handover-8','afternoon-huddle-8'].includes(id));
 save(manager,{...Object.fromEntries(completed.map(id=>[id,'yes'])),closing:'private guest name'});
 const rows=await houseScoreChecks(date,instant('06:55'),true);
 const detail=(key:string)=>rows.find(r=>r.key===key)?.detail;
 expect(detail('housekeeping')).toContain('Confirmed Housekeeping received accurate checkout information');
 expect(detail('handover')).toContain('Completed and submitted daily handover');
 expect(detail('afternoonHuddle')).toContain('Communicated Bar sales target');
 expect(detail('opening')).toContain('Attendance and cash · General area check · POS and equipment · +12 more');
 expect(detail('closing')).toContain('Bar breakdown · Bottle measurement · Storage · +8 more');
 expect(detail('morningHuddle')).not.toContain('Unchecked');
 expect(JSON.stringify(rows)).not.toMatch(/private|MX\$/);
});
it('shows only the overdue reminder before close and does not expose a premature loss list',async()=>{
 const rows=await houseScoreChecks(date,instant('17:31'),false);
 expect(rows.find(r=>r.key==='opening')?.detail).toContain('Group messages · 17:30 reminder missing');
 expect(rows.filter(r=>r.area==='Bar').every(r=>!r.detail.includes('Unchecked'))).toBe(true);
});
it('settles the reminder once, with the fourteen other opening boxes priced independently',async()=>{
 const cost=async()=>houseDayScore(date,instant('06:59').toISOString(),'CLOSED',await closedBarChecks(date,boundary),3).items;
 const blank=await cost();
 expect(blank[0].lost).toBeCloseTo(1+14/6);
 expect(blank[1].lost).toBeCloseTo(10/3);
 receipts('17:31:00');
 expect((await cost())[0].lost).toBe(.5);
 receipts('17:30:59');
 expect((await cost())[0].lost).toBe(0);
 const doc=docs.get(bar) as {state:{history:{itemId:string;requestedRevision:number}[]}};
 const history=doc.state.history.filter(r=>r.itemId!=='group-messages').map((r,i)=>({...r,requestedRevision:i}));
 save(bar,{...doc.state,history},history.length);
 expect((await cost())[0].lost).toBe(1);
});
it('charges severity once and ignores an exception linked to the same repair',async()=>{
 const createdAt=instant('11:00').toISOString();
 const repair={id:'a',severity:'URGENT',status:'OPEN',reportedAt:createdAt,due:'Immediate'};
 const issue={id:'b',status:'OPEN',kind:'ROOM',severity:'CRITICAL',deadline:'Immediate',createdAt,sourceRef:'a'};
 const amount=async()=>houseDayScore(date,createdAt,'LIVE',await houseScoreChecks(date,instant('12:00'),false),3).items
   .filter(i=>['maintenance','exceptions'].includes(i.key)).map(i=>i.lost);
 controls([repair],[issue]);
 expect(await amount()).toEqual([1.25,0]);
 controls([{...repair,severity:'CRITICAL'}],[{...issue,sourceRef:'other',severity:'HIGH'}]);
 expect(await amount()).toEqual([2.5,1.25]);
});

const normalRepair:MaintenanceTicket={
 id:'private-ticket',severity:'NORMAL',status:'OPEN',reportedAt:'2026-12-25T12:00:00-06:00',
 due:'Immediate',assignmentDue:'2027-01-03T12:00:00Z',title:'private',area:'private',owner:'private',
 problemClass:'private',detail:'private',evidence:['private']
};
const repairInput=async(time:string,closing=false)=>
 (await houseScoreChecks(date,instant(time),closing)).find(row=>row.key==='maintenance')!;
it('uses exactly 72 elapsed hours from the report, regardless of assignment or edited due labels',async()=>{
 expect(repairDeadline(normalRepair)).toBe(+instant('12:00'));
 expect(repairDeadline({...normalRepair,reportedAt:'2026-12-25T18:00:00.000Z'})).toBe(+instant('12:00'));
 expect(repairDeadline({...normalRepair,reportedAt:'2026-12-25T12:00'})).toBe(+instant('12:00'));
 expect(repairDeadline({...normalRepair,severity:'URGENT',due:'Same day'})).toBe(Date.parse('2026-12-25T23:59:59-06:00'));
 const urgent={...normalRepair,severity:'URGENT' as const,due:'Same day'};
 expect(repairDeadline({...urgent,reportedAt:'2026-12-26T05:59:59Z'})).toBe(Date.parse('2026-12-25T23:59:59-06:00'));
 expect(repairDeadline({...urgent,reportedAt:'2026-12-26T06:00:00Z'})).toBe(Date.parse('2026-12-26T23:59:59-06:00'));
 expect(repairDeadline({...normalRepair,severity:'CRITICAL'})).toBe(Date.parse(normalRepair.reportedAt));
 expect(repairDeadline({...normalRepair,severity:'PREVENTIVE'})).toBeNull();
 controls([normalRepair]);
 expect((await repairInput('11:59:59.999')).credit).toBe('PENDING');
 expect((await repairInput('11:59:59.999',true)).credit).toBe('NA');
 const row=await repairInput('12:00');
 expect(row).toMatchObject({label:'Overdue repairs',credit:0,units:{missed:0,critical:0,normal:1},
  legacyMaintenance:{label:'Urgent and critical repairs',credit:1,detail:'None outstanding'}});
 expect(JSON.stringify(row)).not.toContain('private');
 expect(houseDayScore(date,instant('12:00').toISOString(),'LIVE',[row],4).items[0].lost).toBe(0.5);
});
it('keeps unsupported report times unconfirmed alongside known overdue repairs',async()=>{
 for(const reportedAt of ['','Now','Today 12:00','2026-12-24','2026-02-29T12:00:00Z','2026-12-24T25:00:00Z']){
  expect(repairDeadline({...normalRepair,reportedAt})).toBeNull();
 }
 const missing={...normalRepair,id:'unknown',reportedAt:'Today 12:00'};
 controls([missing]);
 expect((await repairInput('12:00',true)).credit).toBe('UNCONFIRMED');
 controls([normalRepair,missing]);
 const row=await repairInput('12:00');
 expect(row).toMatchObject({credit:0,units:{missed:0,critical:0,normal:1}});
 expect(row.detail).toContain('1 deadline unconfirmed');
});
it('requires active, unverified corrective work and excludes preventive and archived tickets',async()=>{
 for(const status of ['OPEN','DIAGNOSING','ASSIGNED','SUBMITTED'] as const)expect(isScoredRepair({...normalRepair,status})).toBe(true);
 const ignored:MaintenanceTicket[]=[
  {...normalRepair,status:'VERIFIED'}, {...normalRepair,status:'CLOSED'}, {...normalRepair,severity:'PREVENTIVE'},
  {...normalRepair,ownerClosure:{at:normalRepair.reportedAt,userId:'private',name:'private'}}
 ];
 expect(ignored.some(isScoredRepair)).toBe(false);
 controls(ignored);
 const row=await repairInput('18:00');
 expect(row.credit).toBe(1);
 expect(row.legacyMaintenance).toBeUndefined();
});
it('deducts once per repair, preserves independent exceptions and caps combined maintenance losses',async()=>{
 const urgent={...normalRepair,id:'urgent',severity:'URGENT'};
 const critical={...normalRepair,id:'critical',severity:'CRITICAL'};
 const issue={id:'issue',status:'OPEN',kind:'ROOM',severity:'HIGH',deadline:'Immediate',createdAt:normalRepair.reportedAt,sourceRef:normalRepair.id};
 controls([normalRepair,normalRepair,urgent],[issue,{...issue,id:'second'},{...issue,id:'other',sourceRef:'other'}]);
 const inputs=await houseScoreChecks(date,instant('12:01'),false);
 const row=inputs.find(r=>r.key==='maintenance')!;
 expect(row).toMatchObject({credit:0,detail:'1 normal · 1 urgent · 0 critical',units:{missed:1,normal:1,critical:0},
  legacyMaintenance:{credit:0,units:{missed:1,critical:0},detail:'1 still open past deadline'}});
 expect(inputs.find(r=>r.key==='exceptions')?.units).toEqual({missed:1,critical:0});
 expect(houseDayScore(date,instant('12:01').toISOString(),'LIVE',[row],4).items[0].lost).toBe(1.75);
 controls([normalRepair,urgent,critical]);
 const closed=await repairInput('06:59',true);
 expect(closed.units).toEqual({missed:1,normal:1,critical:1});
 expect(houseDayScore(date,instant('06:59').toISOString(),'CLOSED',[closed],4).items[0].lost).toBe(2.5);
});

it('only scores proven releases and never imports a prior-day pass or an occupied-only row',async()=>{
 const row={workId:'turnover-'+date+'-bed',roomID:'bed',label:'10 · Bed 3',occupiedAt:instant('07:05').toISOString()};
 const scope=inspectionHistoryScope(date);
 save(scope,{rows:[row]});
 expect((await score('07:10')).inspections).toBe('UNCONFIRMED');
 save(scope,{rows:[row],releases:{asOf:instant('07:08').toISOString(),rows:[]}});
 expect((await score('07:10')).inspections).toBe('NA');
 expect(f.events).not.toHaveBeenCalled();
 expect((await score('07:20')).inspections).toBe('UNCONFIRMED');
 const valid={workId:row.workId,roomID:'bed',houseRoomId:'room-10',bedNumber:3,releasedAt:instant('11:04').toISOString()};
 for(const rows of [[valid,valid],[{...valid,workId:'turnover-2026-12-27-bed'}],[{...valid,occupiedAt:row.occupiedAt}]]){
  save(scope,{rows:[],releases:{asOf:instant('14:00').toISOString(),rows}});
  expect((await score('14:00')).inspections).toBe('UNCONFIRMED');
 }
});
it('settles a delayed unsold release only at rollover, including inspections in the last five minutes',async()=>{
 const row={workId:'turnover-'+date+'-late',roomID:'late',houseRoomId:'room-10',bedNumber:3,releasedAt:instant('14:10').toISOString()};
 save(inspectionHistoryScope(date),{rows:[],releases:{asOf:instant('06:55').toISOString(),rows:[row]}});
 expect((await score('06:55')).inspections).toBe('PENDING');
 expect(await closedInspectionChecks(date,boundary)).toMatchObject({credit:0,units:{missed:1}});
 expect(f.events).toHaveBeenLastCalledWith(date+'T13:00:00.000Z',boundary.toISOString());
 const proof={...row,verifiedAt:instant('06:59:59').toISOString(),verifier:'private',status:'VERIFIED',
   acceptanceStandard:TURNOVER_VERIFIED_READY_STANDARD,acceptanceCriteria:TURNOVER_ACCEPTANCE_CRITERIA.map(c=>c.id)};
 f.events.mockResolvedValueOnce([proof]);
 expect(await closedInspectionChecks(date,boundary)).toMatchObject({credit:1,units:{missed:0}});
 f.events.mockResolvedValueOnce([{...proof,verifiedAt:boundary.toISOString()}]);
 expect(await closedInspectionChecks(date,boundary)).toMatchObject({credit:0,units:{missed:1}});
});
