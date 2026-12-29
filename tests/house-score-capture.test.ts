import {beforeEach,describe,expect,it,vi} from 'vitest';
import type {SharedDocument} from '@/server/house-store';
import {captureHouseScore} from '@/server/house-score-capture';
import {scoreScope,closedScores,readScoreRecord,storedScoreRecord,scoreWriter} from '@/server/house-score-record';
import {houseDayScore} from '@/domain/house-day-score';
import {deriveBarPaceModel} from '@/domain/bar-live-pace';

const db=vi.hoisted(()=>({docs:new Map<string,SharedDocument>(),net:30000 as number|null,conflict:false,occupancy:90,parrot:vi.fn()}));
vi.mock('@/server/house-store',()=>{
 const one=async(s:string)=>db.docs.get(s)??null;
 const many=async(scopes:string[])=>new Map([...db.docs].filter(([s])=>scopes.includes(s)));
 return {getSharedDocument:one,getSharedDocumentRaw:one,getSharedDocumentsRaw:many,readSharedDocumentFieldsMany:many,readSharedDocumentFields:one,
  saveSharedDocument:async(scope:string,state:unknown,revision:number,updatedBy:string)=>{
    if(db.conflict||(db.docs.get(scope)?.revision??0)!==revision)return {ok:false};
    const document={scope,state,revision:revision+1,updatedBy,updatedAt:new Date().toISOString()};
    db.docs.set(scope,document);
    return {ok:true,document};
  }};
});
vi.mock('@/server/house-scorecard',()=>({sales:async(dates:string[])=>dates.map(date=>({date,net:db.net}))}));
vi.mock('@/server/daily-dob',()=>({readDailyDob:async()=>[]}));
vi.mock('@/server/overview-occupancy',()=>({readOverviewOccupancy:async(now:Date)=>({days:[{date:'2026-12-28',percent:db.occupancy}],asOf:now.toISOString()})}));
vi.mock('@/server/parrot-live-population',()=>({readParrotLivePopulation:db.parrot}));
vi.mock('@/server/binding-store',()=>({readBedInspectionEvents:async()=>[]}));
const date='2026-12-28',scope=scoreScope(date);
const before=new Date('2026-12-29T12:56:00Z'),after=new Date('2026-12-29T13:01:00Z');
const rights={manager:true,inspections:true,moments:true};
const read=()=>readScoreRecord(db.docs.get(scope),date)?.score;
function seed(scope:string,state:unknown){
 db.docs.set(scope,{scope,state,updatedAt:before.toISOString(),revision:1,updatedBy:'test'});
}
function original(id:string){
 const at=date+'T09:00:00-06:00';
 return {kind:'BIRTHDAY',reservationID:'r-'+id,guestID:id,birthdayDate:date,createdAt:at,status:'OBSERVING',
  sourceFacts:{source:'CLOUDBEDS',reservationID:'r-'+id,guestID:id,birthdayDate:date,
   status:'checked_in',checkIn:date,checkOut:'2026-12-30',capturedAt:at}};
}
const completed={status:'COMPLETED',completion:{disposition:'COMPLETED',completedAt:date+'T12:00:00-06:00',
 completedBy:'Fixture',recognitionRecorded:true,preference:'WANTS_ATTENTION',mandatoryPlanActionsComplete:true}};
function checkedIn(){
 const stamp=date+'T19:00:00-06:00';
 const guest={reservationID:'r-test',guestID:'g-test',guestName:'Private name',checkIn:date,
  checkOut:'2026-12-30',status:'checked_in',birthDate:'1999-12-28'};
 const slice={membershipObservedAt:stamp,guests:[guest],evidence:{'g:g-test':'DOB_PRESENT'},
  observedAtByGuest:{'g:g-test':stamp},upcomingBirthdays:[],verifiedMembershipGuestKeys:[JSON.stringify(['r-test','g:g-test'])]};
 return {schemaVersion:1,date,horizonEnd:'2027-01-03',lastAttemptAt:date+'T18:59:58-06:00',roster:slice,birthdays:slice,status:'COMPLETE'};
}
beforeEach(()=>{
 db.docs.clear();db.net=30000;db.conflict=false;db.occupancy=90;db.parrot.mockReset();
 seed('tools',{calendarEvents:[{id:'one',date,start:'19:00',end:'21:00',title:'Karaoke',type:'EVENT',status:'PUBLISHED'}],
  eventPlans:[{eventId:'one',departmentWork:[]}],maintenanceTickets:[]});
 seed('house',{guestCases:[],operatingDate:date,eventPreflight:{},exceptions:[]});
 seed('guest-moments',{one:{...original('one'),...completed},two:original('two')});
});
describe('Apapacho House score at the Bar checkpoint',()=>{
 const at=(time:string)=>new Date(date+'T'+time+':00-06:00');
 const bar=()=>read()!.items.find(row=>row.key==='sales')!;
 function snapshot(time:string,revenue:number){
  // The median at 20:00 includes 10% from the previous night and 40%
  // from today's service. Only the latter is due on Monday's MX$15,000.
  const paceModel=deriveBarPaceModel(Array.from({length:7},(_,i)=>({
   date:'2026-12-'+(21+i),revenue:100,hourlyRevenue:[{hour:0,revenue:10},{hour:19,revenue:40},{hour:21,revenue:50}]
  })));
  seed('parrot-week-'+date,{week:{monday:date},source:'parrot',paceModel});
  const sales={freshness:'LIVE',asOf:at(time).toISOString(),coverage:{truncated:false},summary:{finishedOrders:2},
   hourly:[{hour:'00:00',orders:1,revenue:20000},{hour:'19:00',orders:1,revenue}]};
  db.parrot.mockResolvedValue({sales});
  return sales;
 }
 it.each([[0,90],[75,15],[79.99,10.01],[80,10],[82.76,7.24],[83.62,6.38],[89.99,0.01],[90,0],[97,0]])('charges only the shortfall from 90 at %s%%',async(pct,loss)=>{
  db.occupancy=pct;
  await captureHouseScore(at('07:20'));
  const occupancy=read()!.items.find(row=>row.key==='occupancy')!;
  expect(occupancy.credit).toBe(Math.min(1,pct/90));
  expect(occupancy.lost).toBeCloseTo(loss,2);
  expect(bar()).toMatchObject({state:'PENDING',lost:0,detail:expect.stringContaining('20:00')});
  expect(db.parrot).not.toHaveBeenCalled();
 });
 it('replaces the old 07:20 receipt on the next tick without carrying either inflated loss forward',async()=>{
  db.occupancy=82.76;
  await captureHouseScore(at('07:20'));
  const inputs=read()!.items.map(i=>({...i,credit:i.key==='sales'?0:i.key==='occupancy'?0.5:
   i.key==='maintenance'||i.key==='exceptions'?1:'PENDING' as const}));
  const legacy=houseDayScore(date,at('07:20').toISOString(),'LIVE',inputs,2);
  expect(legacy.percent).toBe(50);
  const state=storedScoreRecord({version:2,property:'8335835769864192',score:legacy});
  db.docs.set(scope,{...db.docs.get(scope)!,state,updatedBy:scoreWriter});
  expect(bar().lost).toBeCloseTo(30.77,2);
  expect(read()!.items.find(i=>i.key==='occupancy')!.lost).toBeCloseTo(19.23,2);
  await captureHouseScore(at('07:25'));
  expect(bar()).toMatchObject({state:'PENDING',lost:0});
  expect(read()!.items.find(i=>i.key==='occupancy')!.lost).toBeCloseTo(7.24,2);
  expect(read()!.formula).toBe(4);
 });
 it('waits for the first post-checkpoint reading and excludes midnight from both sides',async()=>{
  snapshot('19:59',0);
  await captureHouseScore(at('19:59'));
  expect(db.parrot).not.toHaveBeenCalled();
  await captureHouseScore(at('20:00'));
  expect(bar()).toMatchObject({state:'PENDING',lost:0});
  snapshot('20:00',3000);
  await captureHouseScore(at('20:01'));
  expect(bar()).toMatchObject({state:'PARTIAL',credit:0.5});
  expect(bar().lost).toBeCloseTo(3.33,2);
  snapshot('20:02',6000);
  await captureHouseScore(at('20:02'));
  expect(bar()).toMatchObject({state:'MET',lost:0});
 });
 it('keeps stale and incomplete sales unconfirmed and charges only the settled result',async()=>{
  const sales=snapshot('20:00',0);
  sales.coverage.truncated=true;
  await captureHouseScore(at('20:00'));
  expect(bar()).toMatchObject({state:'UNCONFIRMED',lost:0});
  sales.coverage.truncated=false;
  await captureHouseScore(at('20:11'));
  expect(bar()).toMatchObject({state:'UNCONFIRMED',lost:0});
  snapshot('23:59',0);
  await captureHouseScore(at('23:59'));
  expect(bar().lost).toBeCloseTo(6.67,2);
  await captureHouseScore(new Date('2026-12-29T00:00:00-06:00'));
  expect(bar()).toMatchObject({state:'PENDING',lost:0});
  await captureHouseScore(before);
  db.net=14999;
  await captureHouseScore(after);
  const report=await closedScores([date],after,rights);
  expect(report[0].items.filter(i=>i.key==='sales')).toEqual([bar()]);
  expect(bar().lost).toBeCloseTo(6.67,2);
 });
});
describe('scheduled House score',()=>{
 it('freezes only the operating day that ended at 07:00, retaining its losses and no guest data',async()=>{
  await captureHouseScore(before);
  expect(read()?.status).toBe('LIVE');
  expect(read()?.items.find(i=>i.key==='occupancy')?.credit).toBe(1);
  expect(read()?.items.find(i=>i.key==='preflight')?.credit).toBe(0);
  expect(await closedScores([date],before,rights)).toEqual([]);
  expect((await captureHouseScore(after)).previous).toBe('CLOSED');
  const saved=read()!;
  expect(saved.items.find(i=>i.key==='birthday')?.credit).toBe(.5);
  expect(saved.items.find(i=>i.key==='sales')?.credit).toBe(1);
  expect(saved.status).toBe('CLOSED');
  expect(await closedScores([date],after,rights)).toEqual([saved]);
  const limited=await closedScores([date],after,{manager:false,inspections:false,moments:false});
  expect(limited[0].items.some(i=>i.key==='birthday'||i.area==='Operations')).toBe(false);
  db.net=0;
  await captureHouseScore(new Date('2026-12-29T13:06:00Z'));
  expect(read()).toEqual(saved);
  expect(db.docs.get(scope)?.revision).toBe(2);
 });
 it('counts the event and a booked birthday without a plan separately and never charges an unconfirmed arrival',async()=>{
  const now=new Date(date+'T20:00:00-06:00');
  const stamp=now.toISOString(),guest={reservationID:'r-test',guestID:'g-test',guestName:'Private name',
    checkIn:date,checkOut:'2026-12-30',status:'confirmed',birthDate:'1999-12-28'};
  const slice={membershipObservedAt:stamp,guests:[guest],evidence:{'g:g-test':'DOB_PRESENT'},
    observedAtByGuest:{'g:g-test':stamp},upcomingBirthdays:[]};
  seed('canonical:8335835769864192:guest-dob-current-v1',{schemaVersion:1,date,horizonEnd:'2027-01-03',
    lastAttemptAt:stamp,roster:slice,birthdays:slice,status:'PARTIAL'});
  seed('guest-moments',{});
  await captureHouseScore(now);
  expect(read()?.items.find(i=>i.key==='opening')).toMatchObject({lost:1});
  expect(read()?.items.find(i=>i.key==='preflight')).toMatchObject({preflightCount:1,label:'Event preflight',credit:0});
  expect(read()?.items.find(i=>i.key==='birthday')).toMatchObject({preflightCount:1,label:'Birthday preflight',
    credit:'NA',lost:0,detail:expect.stringContaining('presence unconfirmed')});
  expect(JSON.stringify(db.docs.get(scope))).not.toMatch(/r-test|g-test|Private name|1999/);
  await captureHouseScore(before);
  await captureHouseScore(after);
  expect(read()?.status).toBe('CLOSED');
  expect(read()?.items.find(i=>i.key==='birthday')).toMatchObject({preflightCount:1,credit:'NA',lost:0});
  expect(read()?.items.find(i=>i.key==='preflight')).toMatchObject({preflightCount:1,credit:0});
 });
 it('counts a plan once when the same booking is also visible and excludes future birthdays',async()=>{
  const stamp=date+'T20:00:00-06:00';
  const guest={reservationID:'r',guestID:'g',guestName:'Test Name',checkIn:date,checkOut:'2026-12-31',status:'confirmed',birthDate:'1999-12-28'};
  const slice={membershipObservedAt:stamp,guests:[guest,{...guest,guestID:'tomorrow',birthDate:'1999-12-29'}],
    evidence:{'g:g':'DOB_PRESENT','g:tomorrow':'DOB_PRESENT'},observedAtByGuest:{'g:g':stamp,'g:tomorrow':stamp},upcomingBirthdays:[]};
  seed('canonical:8335835769864192:guest-dob-current-v1',{schemaVersion:1,date,horizonEnd:'2027-01-03',
    lastAttemptAt:stamp,roster:slice,birthdays:slice});
  seed('guest-moments',{'r:g':{kind:'BIRTHDAY',reservationID:'r',guestID:'g',birthdayDate:date,createdAt:date+'T08:00:00-06:00',...completed}});
  await captureHouseScore(new Date(stamp));
  expect(read()?.items.find(i=>i.key==='birthday')).toMatchObject({preflightCount:1,credit:1,lost:0});
 });
 it('closes a confirmed no-plan birthday once using the dated archive, even after PMS rolls over',async()=>{
  const snap=checkedIn();
  seed('guest-moments',{});
  seed('canonical:8335835769864192:guest-dob-current-v1',snap);
  await captureHouseScore(new Date(snap.roster.membershipObservedAt));
  expect(read()?.items.find(i=>i.key==='birthday')).toMatchObject({preflightCount:1,credit:'PENDING',lost:0});
  seed('canonical:8335835769864192:guest-dob-birthdays-'+date+'-v1',snap);
  seed('canonical:8335835769864192:guest-dob-current-v1',{...snap,date:'2026-12-29'});
  await captureHouseScore(before);
  const miss={credit:0,preflightCount:1,units:{missed:1},lost:2.5};
  expect(read()?.items.find(i=>i.key==='birthday')).toMatchObject(miss);
  await captureHouseScore(after);
  expect(read()?.status).toBe('CLOSED');
  expect(read()?.items.find(i=>i.key==='birthday')).toMatchObject(miss);
  expect(JSON.stringify(db.docs.get(scope))).not.toMatch(/r-test|g-test|Private name|1999/);
 });
 it('uses exact archived DOB and in-house observations for the previous 18:00 cutoff, never just a booking',async()=>{
  const snap=checkedIn(),previous='2026-12-27',early=previous+'T17:59:59-06:00';
  const guest={...snap.roster.guests[0],checkIn:previous};
  const slice={...snap.roster,guests:[guest],membershipObservedAt:early,observedAtByGuest:{'g:g-test':early}};
  const prior={...snap,date:previous,lastAttemptAt:early,roster:slice,birthdays:slice};
  const archive='canonical:8335835769864192:guest-dob-birthdays-'+previous+'-v1';
  seed('guest-moments',{});
  const current={...snap.roster,guests:[guest]};
  seed('canonical:8335835769864192:guest-dob-current-v1',{...snap,roster:current,birthdays:current});
  seed(archive,{...prior,roster:{...slice,membershipObservedAt:previous+'T18:00:00-06:00'}});
  await captureHouseScore(new Date(date+'T19:00:00-06:00'));
  expect(read()?.items.find(i=>i.key==='birthday')?.credit).toBe('PENDING');
  seed(archive,prior);
  await captureHouseScore(new Date(date+'T19:01:00-06:00'));
  expect(read()?.items.find(i=>i.key==='birthday')).toMatchObject({credit:0,lost:2.5,detail:expect.stringContaining('18:00')});
  await captureHouseScore(before);
  await captureHouseScore(after);
  expect(read()?.items.find(i=>i.key==='birthday')).toMatchObject({credit:0,lost:2.5,units:{missed:1}});
 });
 it('a late recorded no-attention preference supersedes the missed preflight and care even at close',async()=>{
  const early='2026-12-27T09:00:00-06:00',record=original('one');
  const prior={...record,createdAt:early,sourceFacts:{...record.sourceFacts,checkIn:early,capturedAt:early}};
  seed('guest-moments',{one:prior,linked:{...prior,celebrationForKey:'one'}});
  await captureHouseScore(new Date(date+'T20:00:00-06:00'));
  expect(read()?.items.find(i=>i.key==='birthday')).toMatchObject({preflightCount:1,units:{missed:1},lost:2.5});
  seed('guest-moments',{one:{...prior,status:'PREFERS_NO_ATTENTION',completion:{disposition:'PREFERS_NO_ATTENTION',
   completedAt:date+'T22:00:00-06:00',completedBy:'Fixture',preference:'NO_ATTENTION',recognitionRecorded:true}}});
  await captureHouseScore(before);
  await captureHouseScore(after);
  expect(read()?.status).toBe('CLOSED');
  expect(read()?.items.find(i=>i.key==='birthday')).toMatchObject({credit:1,preflightCount:1,units:{missed:0},lost:0});
 });
 it('cannot overwrite a newer observation or a different producer',async()=>{
  await captureHouseScore(before);
  expect((await captureHouseScore(before)).current).toBe('UNCHANGED');
  db.conflict=true;
  await expect(captureHouseScore(new Date(+before+1000))).rejects.toThrow('revision changed');
  const row=db.docs.get(scope)!;
  db.docs.set(scope,{...row,updatedBy:'other'});
  await expect(captureHouseScore(new Date(+before+2000))).rejects.toThrow('Invalid score receipt');
 });
 it('waits for settlement and never treats absent sales as zero',async()=>{
  db.net=null;
  await captureHouseScore(before);
  expect((await captureHouseScore(after)).previous).toBe('AWAITING_SALES');
  expect((await captureHouseScore(new Date(+after+30*60_000))).previous).toBe('CLOSED');
  expect(read()?.items.find(i=>i.key==='sales')?.credit).toBe('UNCONFIRMED');
 });
 it('does not backfill a missing day or finalize a stale snapshot',async()=>{
  await captureHouseScore(new Date(+before-15*60_000));
  expect((await captureHouseScore(after)).previous).toBe('UNAVAILABLE');
  expect(await closedScores(['2026-12-27',date],after,rights)).toEqual([]);
 });
});

it('carries each shortfall and a vacant missed turnover from its 14:00 deadline into that day’s scorecard only',async()=>{
 db.occupancy=80;
 const work={workId:'turnover-'+date+'-bed',roomID:'bed',houseRoomId:'room-10',bedNumber:3,releasedAt:date+'T11:04:00-06:00'};
 async function observe(time:Date){
  seed('inspection-occupancy-8335835769864192-'+date,{rows:[],releases:{asOf:time.toISOString(),rows:[work]}});
  await captureHouseScore(time);
  return read()!;
 }
 const pending=await observe(new Date(date+'T13:59:59-06:00'));
 expect(pending.items.find(i=>i.key==='inspections')).toMatchObject({credit:'PENDING',lost:0});
 const due=await observe(new Date(date+'T14:00:00-06:00'));
 expect(due.items.find(i=>i.key==='occupancy')).toMatchObject({lost:10});
 expect(due.items.find(i=>i.key==='inspections')).toMatchObject({units:{missed:1},lost:.5});
 await observe(before);
 expect((await captureHouseScore(after)).previous).toBe('CLOSED');
 const [closed]=await closedScores([date],after,rights);
 expect(closed.formula).toBe(4);
 for(const key of ['occupancy','inspections']){
  expect(closed.items.find(i=>i.key===key)?.lost).toEqual(due.items.find(i=>i.key===key)?.lost);
 }
 const tomorrow='2026-12-29';
 const current=readScoreRecord(db.docs.get(scoreScope(tomorrow)),tomorrow)!.score;
 expect(current.items.find(i=>i.key==='inspections')).toMatchObject({lost:0});
});

describe('Normal repairs in the live ring and saved scorecard',()=>{
 const ticket={id:'synthetic-normal',reportedAt:new Date(+before-72*3_600_000).toISOString(),
   status:'SUBMITTED',severity:'NORMAL',title:'Private details',assignedPersonName:'Private name'};
 const check=()=>read()?.items.find(i=>i.key==='maintenance');
 function repairs(...maintenanceTickets:unknown[]){
   seed('tools',{...(db.docs.get('tools')!.state as object),maintenanceTickets});
 }
 it('stores the same loss at close, including when a ticket is fixed the next morning',async()=>{
   repairs(ticket);
   await captureHouseScore(new Date(+before-1));
   expect(check()).toMatchObject({lost:0,credit:'PENDING'});
   await captureHouseScore(before);
   expect(check()).toMatchObject({lost:.5,units:{normal:1,missed:0,critical:0}});
   expect(JSON.stringify(read())).not.toMatch(/Private details|Private name|legacyMaintenance/);
   const original=db.docs.get(scope)!;
   const {repairRule,...legacy}=original.state as Record<string,any>;
   expect(repairRule.normal).toBe(1);
   expect(readScoreRecord({...original,state:legacy},date)?.score.items.find(row=>row.key==='maintenance')).toMatchObject({lost:0,credit:1});
   for(const edits of [{normal:-1},{normal:1.5},{normal:2},{lost:.51},{credit:1},{percent:-1}]){
     expect(readScoreRecord({...original,state:{...legacy,repairRule:{...repairRule,...edits}}},date)).toBeNull();
   }
   repairs({...ticket,status:'CLOSED'});
   expect((await captureHouseScore(after)).previous).toBe('CLOSED');
   const [closed]=await closedScores([date],after,rights);
   expect(closed.items.find(i=>i.key==='maintenance')).toMatchObject({lost:.5,units:{normal:1}});
   expect((await closedScores([date],after,{...rights,manager:false}))[0].items.find(i=>i.key==='maintenance')).toBeUndefined();
   expect(readScoreRecord(db.docs.get(scoreScope('2026-12-29')),'2026-12-29')?.score.items.find(i=>i.key==='maintenance')?.lost).toBe(0);
 });
 it('keeps the first 72 hours free and preserves pending at the daily boundary',async()=>{
   repairs({...ticket,reportedAt:new Date(+before-10000).toISOString()});
   await captureHouseScore(before);
   expect(check()).toMatchObject({credit:'PENDING',lost:0});
   expect((await captureHouseScore(after)).previous).toBe('CLOSED');
   expect(check()).toMatchObject({credit:'NA',lost:0});
 });
 it('keeps mixed severity shares under the same cap, then clears on verified work',async()=>{
   const normal={...ticket,reportedAt:new Date(+before-90*3_600_000).toISOString()};
   const urgent={...normal,id:'urgent',severity:'URGENT',due:'Same day'};
   repairs(normal,urgent);
   await captureHouseScore(new Date(+before-2000));
   expect(check()).toMatchObject({lost:1.75,units:{normal:1,missed:1}});
   repairs(normal,urgent,{...normal,id:'other'},{...normal,id:'third'});
   await captureHouseScore(new Date(+before-1000));
   expect(check()).toMatchObject({lost:2.5,units:{normal:3,missed:1}});
   repairs({...normal,status:'VERIFIED'},{...urgent,status:'CLOSED'});
   await captureHouseScore(before);
   expect(check()).toMatchObject({credit:1,lost:0});
 });
});
