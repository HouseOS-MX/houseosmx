import {expect,it,vi} from 'vitest';
import {buildCloudbedsOperationsQueue} from '@/server/cloudbeds-operations';
import type {CloudbedsTodaySnapshot} from '@/server/cloudbeds';
import type {CloudbedsWorkQueue} from '@/domain/cloudbeds-work';
import {observeInspectionReleases,captureInspectionHistory,inspectionHistoryScope} from '@/server/turnover-inspection-history';
import {inspectionScore,type InspectionReleases} from '@/domain/turnover-inspection-deadline';
import {houseDayScore} from '@/domain/house-day-score';
import {dormBedIds,DORM_STANDARD,PRIVATE_ROOM_STANDARD,missingTurnoverAcceptanceCriteria} from '@/domain/turnover-acceptance';

const store=vi.hoisted(()=>({get:vi.fn(),save:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocumentRaw:store.get,saveSharedDocument:store.save}));
const date='2026-12-28',property={id:'8335835769864192'};
const stamp=(time:string)=>new Date((time<'07:00'?'2026-12-29':date)+'T'+time+'-06:00').toISOString();
const bed={roomID:'A',workId:'turnover-'+date+'-A',houseRoomId:'room-10',bedNumber:3};
const room={roomID:'B',workId:'turnover-'+date+'-B',houseRoomId:'room-3',bedNumber:null};
const proof=(time:string,privateRoom=false)=>({
 ...(privateRoom?room:bed),verifiedAt:stamp(time),status:'VERIFIED',verifier:'confidential',
 acceptanceStandard:privateRoom?PRIVATE_ROOM_STANDARD:DORM_STANDARD,
 acceptanceCriteria:privateRoom?missingTurnoverAcceptanceCriteria([],PRIVATE_ROOM_STANDARD):dormBedIds
});
function source(time:string,occupied=false){
 const asOf=stamp(time),day=time<'07:00'?'2026-12-29':date;
 const pms={date:day,asOf,property,counts:{housekeepingAvailable:true},
  activity:{inHouseUnits:occupied?1:0,inHouseUnitIds:occupied?['A']:[],checkoutUnitIds:['A','B']},
  housekeeping:[{roomID:'A',roomName:'10 - bed 3',roomOccupied:occupied,occupancyState:occupied?'OCCUPIED':'VACANT',roomBlocked:false},
   {roomID:'B',roomName:'03 - Private',roomOccupied:false,occupancyState:'VACANT',roomBlocked:false}],
  completedMapUses:{A:{date,stay:'confidential',segment:'confidential'}}} as unknown as CloudbedsTodaySnapshot;
 const queue={date:day,asOf,property,physicalBlocks:{status:'CURRENT',unitIds:[]},sourceFreshness:'LIVE',
   turnover:[bed,room].map(r=>({...r,id:r.workId,kind:'TURNOVER',ownerFunction:'Cleaning',readinessReason:'DEPARTURE',
   mappingConfidence:'EXACT_LABEL',roomOccupied:false,roomBlocked:false,guestName:'confidential',workReleased:true,releaseState:'RELEASED'}))} as unknown as CloudbedsWorkQueue;
 return {pms,queue};
}
const observe=({pms,queue}:ReturnType<typeof source>,prior?:InspectionReleases)=>observeInspectionReleases(prior,pms,queue)!;
const score=(t:string,state:InspectionReleases,events:ReturnType<typeof proof>[]=[])=>inspectionScore(date,Date.parse(stamp(t)),state,events);

it('warns at 13:50, counts an unsold bed and a private unit once at 14:00 and preserves the loss after a late pass',()=>{
 const rows=observe(source('11:03'));
 expect(rows.rows).toHaveLength(2);
 expect(JSON.stringify(rows)).not.toContain('confidential');
 expect(score('13:49',rows).detail).not.toContain('Warning');
 expect(score('13:50',rows,[proof('13:40',true)])).toMatchObject({credit:'PENDING',detail:expect.stringContaining('Warning · 1 due by 14:00')});
 const receipts=[proof('14:00',true),proof('14:00',true),proof('14:00:01')];
 const loss=score('14:01',rows,receipts);
 expect(loss).toMatchObject({credit:.5,units:{missed:1},detail:expect.stringContaining('Room 10 Bed 3')});
 expect(houseDayScore(date,stamp('14:01'),'LIVE',[loss],4).items[0].lost).toBe(.5);
 expect(score('14:00',rows,[proof('14:00'),proof('14:00',true)]).credit).toBe(1);
 expect(score('15:00',observe(source('15:00',true),rows),receipts)).toEqual(loss);
 expect(score('14:01',rows,[{...proof('13:40'),workId:'turnover-2026-12-27-A'}]).credit).toBe(0);
});
it('settles only certified early uses and keeps the first observed use after the queue changes',()=>{
 const rows=observe(source('11:00')),early=source('12:40',true);
 early.queue.turnover.shift();
 const first=observe(early,rows),later=observe(source('13:35',true),first);
 expect(later.rows[0].occupiedAt).toBe(stamp('12:40'));
 expect(score('13:35',later,[proof('12:41')])).toMatchObject({credit:0,units:{missed:1}});
 expect(score('13:35',later,[proof('12:40')]).credit).toBe(1);
 expect(score('14:00',later,[proof('12:41')]).units).toEqual({missed:2});
});
it('never creates an obligation from an occupied checkout segment, prior release, daily vacancy or same-bed extension',()=>{
 const first=source('09:20',true);
 Object.assign(first.queue.turnover[1],{readinessReason:'PRIOR_RELEASE',conditionCheck:'DAILY_VACANCY'});
 expect(observe(first).rows).toEqual([]);
 const extension=source('11:00');
 extension.queue.turnover=[];
 expect(observe(extension).rows).toEqual([]);
 const prior=source('12:00');
 prior.pms.activity!.checkoutUnitIds=[];
 prior.pms.completedMapUses={};
 expect(observe(prior).rows).toEqual([]);
});
it('respects House holds, PMS blocks and late checkout, with a new deadline from the real delayed release',()=>{
 const initial=observe(source('11:30'));
 const held=source('13:20');
 held.queue.physicalBlocks={status:'CURRENT',unitIds:['B']};
 held.pms.housekeeping[0].roomBlocked=true;
 const empty=observe(held,initial);
 expect(empty.rows).toEqual([]);
 const late=source('13:30');
 late.queue.turnover[0].releaseState='LATE_CHECKOUT_HOLD';
 late.queue.turnover[0].workReleased=false;
 expect(observe(late,initial).rows.map(r=>r.roomID)).toEqual(['B']);
 const reReleased=observe(source('14:10'),empty);
 expect(score('15:00',reReleased).credit).toBe('PENDING');
 const overnight=observe(source('00:10',true),reReleased);
 expect(score('00:10',overnight,[proof('13:00')]).credit).toBe(0);
 expect(score('00:10',overnight,[proof('23:59')]).credit).toBe(1);
 expect(observe(source('00:10')).rows).toEqual([]);
 expect(observe(held,observe(source('14:05'),initial)).rows).toHaveLength(2); // out-of-order refresh
});
it('accepts a proven move, ignores stale reads and keeps unconfirmed coverage separate from a real miss',()=>{
 const first=source('11:00');
 Object.assign(first.queue.turnover[0],{readinessReason:'ROOM_MOVE',roomMoveVacancyConfirmed:true,roomMoveId:'m',
   previousRoomIDs:['A'],requirementSourceRef:bed.workId+':move:m'});
 first.queue.turnover[1].houseRoomId='room-1';
 const release=observe(first);
 expect(release.incomplete).toBe(true);
 expect(release.rows.map(r=>r.roomID)).toEqual(['A']);
 expect(score('14:00',release,[proof('13:25')]).credit).toBe('UNCONFIRMED');
 expect(score('14:00',release).units).toEqual({missed:1});
 const stale=source('12:00');
 stale.queue.sourceFreshness='STALE';
 expect(observe(stale,release)).toBe(release);
});
it('upgrades existing live history without using an occupied-only row as a new release, and retries conflicts without overwriting',async()=>{
 const {pms,queue}=source('12:00',true);
 const legacy=[{...bed,occupiedAt:stamp('07:05'),label:'10 · Bed 3'},{...room,label:'03'}];
 store.get.mockResolvedValueOnce({state:{rows:legacy},revision:3}).mockResolvedValueOnce({state:{rows:legacy},revision:4});
 store.save.mockResolvedValueOnce({ok:false}).mockResolvedValueOnce({ok:true});
 await captureInspectionHistory(pms,queue);
 const [scope,state,revision]=store.save.mock.calls[1];
 expect(scope).toBe(inspectionHistoryScope(date));
 expect(revision).toBe(4);
 expect(state.rows).toEqual(legacy);
 expect(state.releases.rows).toEqual([{...room,releasedAt:pms.asOf,inProgress:true}]);
 expect(score('14:00',state.releases,[proof('11:56',true)]).credit).toBe(1);
});

it('uses the real queue mapping and release fields for a verified physical departure with no next arrival',()=>{
 const {pms}=source('11:30');
 const assignedRooms=pms.housekeeping.map(({roomID,roomName})=>({roomID,roomName}));
 pms.departures=assignedRooms.map(unit=>({...unit,assignedRooms:[unit],reservationID:'r-'+unit.roomID,guestName:'confidential',
   guestCount:1,guestCountEstimated:false,occupiedUnits:1,status:'checked_out',checkIn:'2026-12-27',checkOut:date,estimatedArrivalTime:null}));
 pms.arrivals=[];pms.inHouse=[];
 const queue=buildCloudbedsOperationsQueue(pms,{sourceConfirmation:{at:pms.asOf,current:true}});
 queue.sourceFreshness='LIVE';
 queue.physicalBlocks={status:'CURRENT',unitIds:[]};
 const evidence=observe({pms,queue});
 expect(evidence.incomplete).toBeUndefined();
 expect(evidence.rows).toEqual(expect.arrayContaining([{...bed,releasedAt:pms.asOf},{...room,releasedAt:pms.asOf}]));
});
