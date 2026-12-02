import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {GuestCase} from '@/domain/types';
import {routineRoomMoveTurnover,roomMoveDisplayGroups,roomMoveGuestHistory,partitionGuestCare} from '@/domain/room-move-presentation';
import {historicalCase} from './helpers/commissioning-room-move-fixture';
import {roomMoveHoldFingerprint,HOLD_CLEARANCE_MEANING,type RoomMoveHoldClearance} from '@/domain/room-move-hold-clearance';
import {GuestCareSummaryRows} from '@/components/GuestCareSummaryRows';

export const move=(reservation='A',unit='100-1',day='2026-12-01',patch:Partial<GuestCase>={}):GuestCase=>({id:`FD-AUTO-MOVE-${reservation}-${unit}-${day}`,reservationID:reservation,category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',guest:'Synthetic guest '+reservation,time:day+'T15:00:00Z',severity:'medium',detail:'Cloudbeds assignment moved from Room 02 Bed 1 to Room 04 Bed 2. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.',guestOwner:'Reception',opsOwner:'Cleaning',status:'OPEN',roomId:'room-2',location:'Room 02 · Bed 1',blockedUnitIds:[unit],followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN',...patch});
const text=(n:any):string=>typeof n==='string'?n:(n?.children||[]).map(text).join('');
let view:ReactTestRenderer|undefined;
beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-12-01T20:00:00Z'));vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.useRealTimers();vi.unstubAllGlobals();});

it('counts cases rather than beds and leaves every original row reachable without changing records',async()=>{
 const rows=[move(),move('B'),move('C','100-2','2026-11-25',{location:'Room 02 · Bed 2'})],before=JSON.stringify(rows);
 await act(async()=>{view=create(<GuestCareSummaryRows rows={rows}/>);});
 expect(view!.root.findAllByType('details')).toHaveLength(1);
 expect(text(view!.root.findByType('summary'))).toContain('3 routine room-move records');
 expect(view!.root.findAll(n=>n.props['data-guest-case'])).toHaveLength(0);
 await act(async()=>view!.root.findByType('details').props.onToggle({currentTarget:{open:true}}));
 expect(view!.root.findAll(n=>n.props['data-guest-case'])).toHaveLength(3);
 expect(text(view!.toJSON())).toContain('not guest follow-ups or a count of beds awaiting inspection');expect(JSON.stringify(rows)).toBe(before);
});
it('discloses only exact repeated narratives while every safety case and recorded follow-up stays visible',async()=>{
 const detail='Medical assistance and an independently checked lower bed are still required. '.repeat(5);
 const first=move('safety','100-1','2026-12-01',{id:'safety-one',category:'Guest Conduct & Safety',detail,immediateAction:'Contact medical support',followUpStatus:'DUE',followUpNote:'Confirm safe handover'});
 const rows=[first,{...first,id:'safety-two'},{...first,id:'different-person',guest:'A different guest'},{...first,id:'new-information',detail:detail+'New unresolved promise'},{...first,id:'different-physical-hold',blockedUnitIds:['another-bed']}],before=JSON.stringify(rows);
 await act(async()=>{view=create(<GuestCareSummaryRows rows={rows} compactNarratives/>)});
 expect(view!.root.findAll(n=>n.props['data-guest-case'])).toHaveLength(5);
 expect(view!.root.findAllByType('details')).toHaveLength(1);
 expect(text(view!.root.findByType('summary'))).toContain('safety-two');
 for(const row of rows)expect(text(view!.toJSON())).toContain(row.id);
 expect(text(view!.toJSON()).match(/Contact medical support/g)).toHaveLength(5);
 expect(text(view!.toJSON()).match(/Confirm safe handover/g)).toHaveLength(5);
 expect(JSON.stringify(rows)).toBe(before);
});
it.each([
 {category:'Complaint'},{detail:'Guest requests quiet room after the move'},{detail:'Guest was promised a refund'},
 {status:'RECOVERY_IN_PROGRESS'},{severity:'high'},{containment:true},{guestOutcome:'RECOVERED'},
 {operationalOutcome:'RESTORED'},{followUpStatus:'DUE'},{followUpNote:'Call guest'},
 {followUpDue:'2026-12-01'},{lifecycleVersion:1},{lifecycleHistory:[{}]},{followUpHistory:[{}]},
 {humanAttribution:{createdBy:'human'}},{guestOwner:'Manager'},{opsOwner:'Front Desk'},
 {roomMovePhysicalReconciliations:[{}]},{roomMoveHoldClearances:[{}]},{commissioningDisposition:{}},
 {blockedUnitIds:['100-1','100-2']},{reservationID:'OTHER'},{id:'manual-move'},
 {guestOutcome:undefined},{conductResolution:{}},{operationalOutcomeBy:'human'},{guestOutcomeBy:'human'},
 ] as Partial<GuestCase>[])('keeps guest-facing, human or uncertain classification individually visible: %j',patch=>{
 expect(routineRoomMoveTurnover(move('A','100-1','2026-12-01',patch))).toBe(false);
});
it('does not hide individually important cases beyond the former seven-row limit',async()=>{
 const rows=[...Array.from({length:9},(_,i)=>move('C'+i,'100-1','2026-12-01',{detail:'Complaint '+i})),move()];
 await act(async()=>{view=create(<GuestCareSummaryRows rows={rows}/>);});
 const individual=view!.root.findAll(n=>Boolean(n.props['data-guest-case'])&&!n.parent?.props['data-routine-room-moves']);
 expect(view!.root.findAll(n=>Boolean(n.props['data-guest-case']))).toHaveLength(9);
 await act(async()=>view!.root.findByType('details').props.onToggle({currentTarget:{open:true}}));
 expect(view!.root.findAll(n=>Boolean(n.props['data-guest-case']))).toHaveLength(10);
 expect(text(view!.toJSON())).toContain('Complaint 8');expect(individual.length).toBeGreaterThanOrEqual(9);
});
it('groups identical source bed identities across dated moves, preserving order and distinct records',()=>{
 const rows=[move(),move('B','100-1','2026-11-29',{status:'WAITING_OPS'}),move('C','100-2','2026-12-01',{location:'Room 02 · Bed 2'})],before=JSON.stringify(rows);
 const groups=roomMoveDisplayGroups(rows);expect(groups).toHaveLength(2);expect(groups[0].exactBed).toBe(true);expect(groups[0].rows.map(r=>r.id)).toEqual(rows.slice(0,2).map(r=>r.id));expect(groups[1].label).toBe('Room 02 · Bed 2');expect(JSON.stringify(rows)).toBe(before);
});
it.each([
 {location:'Room 02 · Bed 2'}, {roomId:'room-3'}, {location:undefined}, {id:'FD-AUTO-MOVE-ambiguous'},
 ] as Partial<GuestCase>[])('keeps conflicting or missing bed identity separate: %j',patch=>{
 const groups=roomMoveDisplayGroups([move(),move('B','100-1','2026-12-01',patch)]);expect(groups).toHaveLength(2);expect(groups[1].exactBed).toBe(false);expect(groups[0].key).not.toBe(groups[1].key);
});
it('never merges equal bed labels with different source unit identifiers',()=>{
 const groups=roomMoveDisplayGroups([move(),move('B','200-1')]);expect(groups).toHaveLength(2);expect(groups[0].key).not.toBe(groups[1].key);
});
function clearedHistory():GuestCase{
 const original=move('A','100-1','2026-11-30'),actor={actorUserId:'synthetic-owner',actorName:'Synthetic Owner',actorUserCode:'01',actorRole:'Owner'};
 const receipt:RoomMoveHoldClearance={operationId:'synthetic-operation',auditId:'synthetic-audit',requestFingerprint:'synthetic-fingerprint',propertyId:'8335835769864192',caseId:original.id,unitId:'100-1',sourceDate:'2026-11-30',originalBlockedUnitIds:['100-1'],originalCaseFingerprint:roomMoveHoldFingerprint(original),recordedAt:'2026-12-01T18:00:00Z',actorId:actor.actorUserId,actorName:actor.actorName,note:'Existing Owner physical-only clearance',ownerPhysicallyConfirmed:true as const,sourceAt:'2026-12-01T17:59:00Z',sourceRevision:10,meaning:HOLD_CLEARANCE_MEANING};
 return{...original,blockedUnitIds:[],humanAttribution:{updated:actor},roomMoveHoldClearances:[receipt]};
}
it('keeps already-retired and exactly receipted physical-only history out of the guest-action count, with original OPEN and UNKNOWN retained',()=>{
 const rows=[historicalCase(),clearedHistory(),move(),move('promise','100-2','2026-12-01',{followUpStatus:'DUE',followUpNote:'Call guest'})],before=JSON.stringify(rows),projection=partitionGuestCare(rows);
 expect(projection.history).toHaveLength(3);expect(projection.actionable.map(r=>r.id)).toEqual([rows[3].id]);expect(rows[1]).toMatchObject({status:'OPEN',guestOutcome:'UNKNOWN'});expect(routineRoomMoveTurnover(rows[1])).toBe(false);expect(JSON.stringify(rows)).toBe(before);
});
it.each(['waiting','promise','lifecycle','wrong-actor','wrong-unit','fingerprint','missing-receipt'])( 'keeps %s uncertainty or genuine work individually visible after a physical-only clearance',kind=>{
 const row:GuestCase=clearedHistory();if(kind==='waiting')row.status='WAITING_OPS';if(kind==='promise')row.followUpNote='Promised a call';if(kind==='lifecycle')row.lifecycleVersion=1;
 if(kind==='wrong-actor')row.humanAttribution!.updated.actorUserId='different';if(kind==='wrong-unit')row.roomMoveHoldClearances![0].unitId='100-2';if(kind==='fingerprint')row.roomMoveHoldClearances![0].originalCaseFingerprint='changed';if(kind==='missing-receipt')row.roomMoveHoldClearances=[];
 expect(roomMoveGuestHistory(row)).toBe(false);
});

it('retains distinct older cases with a missing narrative without crashing the summary',async()=>{
 const base=move('legacy','100-1','2026-12-01',{category:'Request',detail:undefined as unknown as string});
 await act(async()=>{view=create(<GuestCareSummaryRows rows={[{...base,id:'legacy-one'},{...base,id:'legacy-two'}]} compactNarratives/>)});
 expect(view!.root.findAll(n=>n.props['data-guest-case'])).toHaveLength(2);expect(text(view!.toJSON())).toContain('legacy-one');expect(text(view!.toJSON())).toContain('legacy-two');
});
