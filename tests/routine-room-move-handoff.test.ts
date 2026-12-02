import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {openBedBlockUnitIds} from '@/domain/front-desk-controls';
import type {GuestCase} from '@/domain/types';
import type {CloudbedsWorkItem} from '@/domain/cloudbeds-work';

const date='2026-12-01',at=date+'T20:00:00Z',moved=date+'T19:00:00Z';
const row:GuestCase={id:`FD-AUTO-MOVE-R1-100-1-${date}`,reservationID:'R1',category:'Room move turnover',immediateAction:'AUTO_DETECTED · Room move turnover',guest:'Synthetic guest',time:moved,severity:'medium',detail:'Cloudbeds assignment moved from Room 02 Bed 1 to Room 04 Bed 2. The vacated physical unit is no longer VERIFIED READY and remains blocked until Cleaning completes the published turnover/re-verification outcome.',guestOwner:'Reception',opsOwner:'Cleaning',status:'OPEN',roomId:'room-2',location:'Room 02 · Bed 1',blockedUnitIds:['100-1'],followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN'};
const moveId=`room-move:${date}:R1:100-1>100-2`,id=`turnover-${date}-100-1`;
const item:CloudbedsWorkItem={id,kind:'TURNOVER',ownerFunction:'Cleaning',reservationID:'R1',guestName:'Synthetic guest',roomID:'100-1',roomName:'Room 02 Bed 1',houseRoomId:'room-2',mappingConfidence:'EXACT_LABEL',units:1,priority:'STANDARD',dueAt:'Today',outcome:'Normal Cleaning flow',evidence:'Canonical assignment move',readinessReason:'ROOM_MOVE',roomMoveId:moveId,assignmentChangedAt:moved,previousRoomIDs:['100-1'],requirementSourceRef:`${id}:move:${moveId}`,sourceObservedAt:at,roomOccupied:false,roomBlocked:false,workReleased:true,releaseState:'RELEASED'};
const context=()=>({propertyId:'8335835769864192',sourceFreshness:'LIVE',housekeepingAvailable:true,date,asOf:at,items:[item],work:{}});
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date(at));});
afterEach(()=>vi.useRealTimers());
it('hands an exact current unambiguous vacated bed to the existing turnover flow without a duplicate Reception step or record change',()=>{
 const before=JSON.stringify(row),proof=context();expect(openBedBlockUnitIds([row],proof).has('100-1')).toBe(false);expect(JSON.stringify(row)).toBe(before);
});
it.each([
 {roomOccupied:true},{roomBlocked:true},{workReleased:false},{mappingConfidence:'UNMAPPED'},
 {reservationID:'OTHER'},{houseRoomId:'room-4'},{readinessReason:'DEPARTURE'},
 {roomMoveId:null},{assignmentChangedAt:null},{assignmentChangedAt:date+'T21:00:00Z'},
 {sourceObservedAt:date+'T19:59:00Z'},{previousRoomIDs:[]},{requirementSourceRef:'wrong'},
] as Partial<CloudbedsWorkItem>[])('keeps a concrete unresolved physical exception blocked: %j',patch=>{
 expect(openBedBlockUnitIds([row],{...context(),items:[{...item,...patch}]}).has('100-1')).toBe(true);
});
it.each([{followUpStatus:'DUE',followUpNote:'Call guest'},{containment:true},{severity:'high'},{detail:'Guest complaint after a move'}] as Partial<GuestCase>[])('does not waive independent guest or safety work: %j',patch=>{
 expect(openBedBlockUnitIds([{...row,...patch}],context()).has('100-1')).toBe(true);
});
it('fails closed without current authoritative source, with duplicate unit evidence or with an independent hold',()=>{
 expect(openBedBlockUnitIds([row],{...context(),items:[item,item]}).has('100-1')).toBe(true);
 expect(openBedBlockUnitIds([row],{...context(),asOf:date+'T19:00:00Z'}).has('100-1')).toBe(true);
 expect(openBedBlockUnitIds([row]).has('100-1')).toBe(true);
 expect(openBedBlockUnitIds([row,{...row,id:'manual-hold',category:'Safety',containment:true}],context()).has('100-1')).toBe(true);
});
it('lets the later exact-bed Cleaning demand cover earlier untouched automatic observations without cloning work or changing history',()=>{
 const later={...item,reservationID:'NEXT',roomMoveId:`room-move:${date}:NEXT:100-1>100-3`,assignmentChangedAt:date+'T19:30:00Z'};later.requirementSourceRef=`${later.id}:move:${later.roomMoveId}`;
 const older={...row,id:'FD-AUTO-MOVE-R1-100-1-2026-11-30',time:'2026-11-30T19:00:00Z'};
 const rows=[older,row],before=JSON.stringify(rows);expect(openBedBlockUnitIds(rows,{...context(),items:[later]}).size).toBe(0);expect(JSON.stringify(rows)).toBe(before);
 expect(openBedBlockUnitIds([{...older,time:'clock unavailable'}],{...context(),items:[later]}).has('100-1')).toBe(true);
});
it('hands an older routine observation to a newer confirmed exact-bed checkout, preserving the physical inspection gate',()=>{
 const older={...row,id:'FD-AUTO-MOVE-R1-100-1-2026-11-30',time:'2026-11-30T19:00:00Z'};
 const departure={...item,readinessReason:'DEPARTURE' as const,assignmentChangedAt:null,roomMoveId:null,previousRoomIDs:undefined,requirementSourceRef:null};
 expect(openBedBlockUnitIds([older],{...context(),items:[departure]}).size).toBe(0);
 for(const patch of [{roomOccupied:true},{roomBlocked:true},{workReleased:false},{releaseState:'DEPARTURE_CONFIRMATION_REQUIRED'},{mappingConfidence:'UNMAPPED'}])
  expect(openBedBlockUnitIds([older],{...context(),items:[{...departure,...patch} as CloudbedsWorkItem]}).has('100-1')).toBe(true);
 expect(openBedBlockUnitIds([row],{...context(),items:[departure]}).has('100-1')).toBe(true);
 expect(openBedBlockUnitIds([{...older,followUpStatus:'DUE'}],{...context(),items:[departure]}).has('100-1')).toBe(true);
});
it.each([{propertyId:'OTHER'},{sourceFreshness:'STALE'},{housekeepingAvailable:false},{date:'2026-11-30'}])('never exempts a hold from unavailable or wrong-scope proof: %j',patch=>{
 expect(openBedBlockUnitIds([row],{...context(),...patch}).has('100-1')).toBe(true);
});

it('treats producer case creation as administrative time, not another physical move or a demand for Reception acknowledgment',()=>{vi.setSystemTime(new Date(date+'T20:00:05Z'));const lateObservation={...row,time:date+'T19:30:00Z'},before=JSON.stringify(lateObservation);expect(openBedBlockUnitIds([lateObservation],context()).size).toBe(0);expect(JSON.stringify(lateObservation)).toBe(before);expect(openBedBlockUnitIds([{...lateObservation,time:date+'T20:00:02Z'}],context()).has('100-1')).toBe(true);});
