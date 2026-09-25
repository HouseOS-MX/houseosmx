import {describe,expect,it} from 'vitest';
import {cloudbedsCandidates} from '@/server/requirement-engine';
import {controlQueueFromRequirements} from '@/server/control-engine';
import type {CloudbedsWorkItem} from '@/domain/cloudbeds-work';

const item:CloudbedsWorkItem={id:'turnover-2026-09-16-unit',kind:'TURNOVER',reservationID:'SYNTHETIC',guestName:'Synthetic guest',roomID:'opaque-unit',roomName:'opaque-unit',units:1,priority:'SAME_DAY_ARRIVAL',ownerFunction:'Cleaning',dueAt:'14:00',outcome:'Verify the physical bed before arrival',evidence:'Departure',houseRoomId:'room-3',houseRoomNumber:3,houseRoomName:'Ceiba',bedNumber:2,mappingConfidence:'EXACT_ID',sourceObservedAt:'2026-09-16T16:00:00Z'};
const candidate=(patch:Partial<CloudbedsWorkItem>={})=>cloudbedsCandidates({...item,...patch},{status:'OPEN',evidence:[]},{},false)[0];

describe('canonical turnover operator labels',()=>{
 it('carries mapped room and bed through Requirement and control projections',()=>{
  const requirement=candidate();
  expect(requirement.observation).toBe('TURNOVER · 03 · Ceiba · Bed 2');
  const queue=controlQueueFromRequirements([requirement],{operatingMode:'DEVELOPMENT',asOf:'2026-09-16T16:05:00Z'});
  expect(queue.items[0].observation).toBe(requirement.observation);
  expect(queue.items[0].requiredOutcome).toBe(item.outcome);
  expect(requirement.sourceRef).toBe(item.id);
  expect(requirement.roomId).toBe('room-3');
  expect(requirement.ownerFunction).toBe('Cleaning');
 });
 it('preserves source labels when no canonical room mapping exists',()=>{
  expect(candidate({houseRoomId:null,houseRoomNumber:null,houseRoomName:null,bedNumber:null,roomName:'Source unit label',mappingConfidence:'UNMAPPED'}).observation).toBe('TURNOVER · Source unit label');
 });
 it('keeps unresolved reconciliation explicit and does not invent a room',()=>{
  expect(candidate({kind:'RECONCILE',houseRoomId:null,houseRoomNumber:null,houseRoomName:null,bedNumber:null,mappingConfidence:'UNMAPPED'}).observation).toBe('Unmapped Cloudbeds unit · opaque-unit');
  expect(candidate({kind:'RECONCILE',mappingConfidence:'EXACT_LABEL'}).observation).toBe('Current occupant state unresolved · 03 · Ceiba · Bed 2');
 });
 it('retains room-move provenance and the same canonical requirement key',()=>{
  expect(candidate({readinessReason:'ROOM_MOVE'}).observation).toBe('ROOM MOVE · TURNOVER · 03 · Ceiba · Bed 2');
  expect(candidate({roomName:'changed source label'}).key).toBe(candidate().key);
 });
 it('does not materialize Cleaning work before a continuing stay releases the unit',()=>{
  expect(cloudbedsCandidates({...item,workReleased:false,releaseState:'LATE_CHECKOUT_HOLD'},{status:'OPEN',evidence:[]},{},false)).toEqual([]);
 });
});
