import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {GuestCase} from '@/domain/types';
import {routineHousekeepingHandoverReminder} from '@/domain/handover-source-reminders';
import {frontDeskGuestFollowUp} from '@/domain/front-desk-guest-follow-up';
import {commissioningRoomMoveHistory} from '@/domain/commissioning-room-move';
import {automaticMoveInRoom,automaticNoShowInRoom,routineContext,routineRequirement} from './helpers/house-handover-routine';
import {historicalCase} from './helpers/commissioning-room-move-fixture';

beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime('2026-12-03T18:00:00Z');});
afterEach(()=>vi.useRealTimers());
const unit={roomID:'123-56',roomName:'2 - bed 1'};

it.each(['turnover','stayover'] as const)('does not turn unrelated automatic room reminders into a separate %s handoff',kind=>{
 const row=routineRequirement(kind,'2026-12-03',unit),context=routineContext();
 const cases=[automaticNoShowInRoom(row.roomId!),automaticMoveInRoom(row.roomId!)];
 expect(cases.map(item=>frontDeskGuestFollowUp(item,{operatingDate:context.operatingDate,at:context.at}))).toEqual([false,false]);
 context.guestCases=cases;const before=JSON.stringify([row,cases]);
 expect(routineHousekeepingHandoverReminder(row,context,false)).toBe(true);
 expect(JSON.stringify([row,cases])).toBe(before);
});

it.each(['turnover','stayover'] as const)('preserves an exact-bed block even when the case is only an automatic %s reminder',kind=>{
 const row=routineRequirement(kind,'2026-12-03',unit),context=routineContext();
 context.guestCases=[automaticMoveInRoom(row.roomId!,unit.roomID)];
 expect(routineHousekeepingHandoverReminder(row,context,false)).toBe(false);
});

it('reuses proven administrative history without changing its original block or implying physical acceptance',()=>{
 const row=routineRequirement('turnover','2026-12-03',{roomID:'123-4',roomName:'1 - bed 1'}),context=routineContext(),record=historicalCase();
 expect(commissioningRoomMoveHistory(record)).toBeTruthy();context.guestCases=[record];const before=JSON.stringify(record);
 expect(routineHousekeepingHandoverReminder(row,context,false)).toBe(true);
 expect(JSON.stringify(record)).toBe(before);
 for(const patch of [{lifecycleVersion:1},{followUpNote:'A new staff promise'},{containment:true},{cleaningObstruction:{} as any},{operationalHandoff:{} as any},{caseClosure:{} as any},{commissioningDisposition:{...record.commissioningDisposition!,sourceRevision:0}}]){
  context.guestCases=[{...record,...patch}];
  expect(routineHousekeepingHandoverReminder(row,context,false)).toBe(false);
 }
});

it.each([
 {followUpNote:'A real promised callback'},
 {followUpStatus:'DUE'},
 {category:'Complaint',detail:'Staff recorded a genuine room issue'},
 {containment:true},
 {cleaningObstruction:{kind:'unknown'}},
 {operationalHandoff:{requirementId:'another-current-obligation'}},
 {lifecycleVersion:1},
 {humanAttribution:{updated:{}}},
 {noShow:{contactOutcome:'CONTACTED',contactNote:'Guest answered'}},
] as Partial<GuestCase>[])('keeps real or ambiguous same-room staff work protective: %j',patch=>{
 const row=routineRequirement('turnover','2026-12-03',unit),context=routineContext(),original=automaticNoShowInRoom(row.roomId!);
 context.guestCases=[{...original,...patch,noShow:{...original.noShow!,...patch.noShow}}];
 expect(routineHousekeepingHandoverReminder(row,context,false)).toBe(false);
});

it('preserves an unknown legacy case, a source conflict and a missing case registry',()=>{
 const row=routineRequirement('turnover','2026-12-03',unit),context=routineContext(),record=automaticNoShowInRoom(row.roomId!);
 context.guestCases=[{...record,id:'legacy-unclassified'}];
 expect(routineHousekeepingHandoverReminder(row,context,false)).toBe(false);
 context.guestCases=[record];context.noShowSource={propertyId:'8335835769864192',serviceDate:'2026-12-03',asOf:'2026-12-03T18:00:00Z',fresh:true,stays:[{reservationID:'SYNTHETIC',status:'checked_in',checkIn:'2026-12-01',checkOut:'2026-12-06'}]};
 expect(routineHousekeepingHandoverReminder(row,context,false)).toBe(false);
 expect(routineHousekeepingHandoverReminder(row,{...context,guestCases:undefined as any},false)).toBe(false);
});
