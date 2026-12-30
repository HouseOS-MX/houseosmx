import {describe, expect, it} from 'vitest';
import {bedAwaitsInspection,trainingInspectionAllowed,trainingTurnoverLabel,turnoverTrainingPhase,trainingContextForQueue,nextTurnoverTrainingBoundary,type TurnoverTrainingContext} from '@/domain/turnover-training';
import {applyHousekeepingWorkAction} from '@/domain/housekeeping-workflow';
import {TURNOVER_ACCEPTANCE_CRITERIA} from '@/domain/turnover-acceptance';
import {overviewRoomMap,displayRoomMap} from '@/domain/overview-room-map';
import type {CloudbedsWorkItem,CloudbedsWorkState} from '@/domain/cloudbeds-work';

const at=(clock:string,date='2026-12-01')=>new Date(`${date}T${clock}:00-06:00`);
const context=(clock='13:00'):TurnoverTrainingContext=>({propertyId:'8335835769864192',enabled:true,available:true,revision:0,date:'2026-12-01',asOf:at(clock).toISOString(),sourceFreshness:'LIVE',housekeepingAvailable:true});
const item:CloudbedsWorkItem={id:'training-bed-1',kind:'TURNOVER',ownerFunction:'Cleaning',reservationID:'synthetic',guestName:'Synthetic',roomID:'101-1',roomName:'Bed 1',houseRoomId:'room-11',houseRoomNumber:11,units:1,priority:'STANDARD',dueAt:'Before 14:00',outcome:'Physically ready',evidence:'Source departure',readinessReason:'DEPARTURE',mappingConfidence:'EXACT_ID',workReleased:true,releaseState:'RELEASED',roomOccupied:false,roomBlocked:false};
const open:CloudbedsWorkState={status:'OPEN',evidence:[]};
const criteria=TURNOVER_ACCEPTANCE_CRITERIA.map(row=>row.id);

describe('scheduled property-scoped turnover training',()=>{
 it.each([['10:59',null],['11:00','TURNOVER'],['12:59','TURNOVER'],['13:00','INSPECTION'],['23:59','INSPECTION']] as const)('uses the exact CDMX %s boundary', (clock,phase)=>expect(turnoverTrainingPhase(context(clock),at(clock))).toBe(phase));
 it.each(['08:00','10:59','11:00','12:59','13:00'])('shows only released, available beds as awaiting inspection at %s',clock=>{
  const c=context(clock),now=at(clock);
  expect(trainingTurnoverLabel(item,open,c,now)).toBe('AWAITING_INSPECTION');
  for(const override of [{roomOccupied:true},{confirmedCheckIn:true},{roomBlocked:true},{entryHold:'Service refused'},{workReleased:false}]){
   expect(trainingTurnoverLabel({...item,...override},open,c,now)).toBeNull();
  }
  expect(trainingTurnoverLabel(item,open,{...c,enabled:false},now)).toBeNull();
  expect(trainingTurnoverLabel(item,open,c,now,true)).toBeNull();
  expect(trainingTurnoverLabel(item,{...open,status:'REJECTED'},c,now)).toBeNull();
 });
 it('does not re-stamp source time or manufacture a submission at the cutoff',()=>{
  const c=context('12:59'),before=structuredClone(open);
  expect(trainingTurnoverLabel(item,open,c,at('12:59'))).toBe('AWAITING_INSPECTION');
  expect(trainingTurnoverLabel(item,open,c,at('13:00'))).toBe('AWAITING_INSPECTION');
  expect(open).toEqual(before);expect(c.asOf).toBe(at('12:59').toISOString());
 });
 it.each(['11:00','12:59'])('cannot bypass submission before inspection handoff at %s',clock=>{
  expect(trainingInspectionAllowed(item,open,context(clock),at(clock))).toBe(false);
  expect(()=>applyHousekeepingWorkAction(open,'VERIFY','Inspector',undefined,at(clock).toISOString(),criteria,{item,context:context(clock)})).toThrow(/SUBMITTED/);
 });
 it('accepts a real twelve-check inspection from OPEN without creating a cleaning actor',()=>{
  const result=applyHousekeepingWorkAction(open,'VERIFY','Actual Inspector',undefined,at('13:00').toISOString(),criteria,{item,context:context()});
  expect(result.status).toBe('VERIFIED');expect(result.verifier).toBe('Actual Inspector');expect(result.updatedBy).toBe('Actual Inspector');
  expect(result.acceptance?.verifiedAt).toBe(at('13:00').toISOString());expect(result.acceptance?.criteria).toEqual(criteria);expect(open.status).toBe('OPEN');
 });
 it('still requires every physical acceptance check',()=>expect(()=>applyHousekeepingWorkAction(open,'VERIFY','Inspector',undefined,at('13:00').toISOString(),criteria.slice(1),{item,context:context()})).toThrow());
 it('records failure with a reason, keeps REJECTED out of the automatic inspection label, and permits deliberate physical reinspection',()=>{
  expect(()=>applyHousekeepingWorkAction(open,'REJECT','Inspector','',at('13:00').toISOString(),undefined,{item,context:context()})).toThrow(/reason/);
  const rejected=applyHousekeepingWorkAction(open,'REJECT','Inspector','Bed still needs cleaning',at('13:00').toISOString(),undefined,{item,context:context()});
  expect(rejected.status).toBe('REJECTED');expect(rejected.rejectionReason).toBe('Bed still needs cleaning');
  expect(trainingTurnoverLabel(item,rejected,context('14:00'),at('14:00'))).toBeNull();
  const verified=applyHousekeepingWorkAction(rejected,'VERIFY','Inspector',undefined,at('14:00').toISOString(),criteria,{item,context:context('14:00')});expect(verified.status).toBe('VERIFIED');
 });
 it('keeps real submission and started-cleaning independence',()=>{
  for(const status of ['SUBMITTED','IN_PROGRESS'] as const) expect(()=>applyHousekeepingWorkAction({...open,status,updatedBy:'Inspector'},'VERIFY','Inspector',undefined,at('13:00').toISOString(),criteria,{item,context:context()})).toThrow(/Independent/);
 });
 it.each([
  ['occupied',{roomOccupied:true}],['unknown occupancy',{roomOccupied:undefined}],['blocked',{roomBlocked:true}],['unknown block',{roomBlocked:undefined}],
  ['late checkout',{workReleased:false,releaseState:'LATE_CHECKOUT_HOLD'}],['unconfirmed release',{workReleased:undefined}],['departure confirmation',{releaseState:'DEPARTURE_CONFIRMATION_REQUIRED'}],
  ['room move',{readinessReason:'ROOM_MOVE'}],['vacant dirty',{readinessReason:'VACANT_DIRTY'}],['unmapped',{mappingConfidence:'UNMAPPED'}],['missing unit',{roomID:null}],['missing room',{houseRoomId:null}],
 ] as Array<[string,Partial<CloudbedsWorkItem>]>)('does not admit %s',(_label,patch)=>expect(trainingInspectionAllowed({...item,...patch},open,context(),at('13:00'))).toBe(false));
 it.each([
  ['other property',{propertyId:'another'}],['disabled',{enabled:false}],['unavailable setting',{available:false}],['stale',{sourceFreshness:'STALE'}],['missing housekeeping',{housekeepingAvailable:false}],['missing original clock',{asOf:''}],['wrong date',{date:'2026-11-30'}],
 ] as Array<[string,Partial<TurnoverTrainingContext>]>)('fails closed for %s',(_label,patch)=>expect(trainingInspectionAllowed(item,open,{...context(),...patch},at('13:00'))).toBe(false));
 it('rejects expired/future source clocks and House holds',()=>{
  expect(trainingInspectionAllowed(item,open,context('12:54'),at('13:00'))).toBe(false);
  expect(trainingInspectionAllowed(item,open,context('13:01'),at('13:00'))).toBe(false);
  expect(trainingInspectionAllowed(item,open,context(),at('13:00'),true)).toBe(false);
 });
 it('lists fresh overnight releases immediately without enabling early sign-off',()=>{
  const now=at('03:00'),source=context('03:00');
  expect(trainingTurnoverLabel(item,open,source,now)).toBe('AWAITING_INSPECTION');
  expect(bedAwaitsInspection(item,open,source,now,false,true)).toBe(true);
  expect(bedAwaitsInspection(item,open,source,now,false)).toBe(false);
  expect(trainingInspectionAllowed(item,open,source,now,false)).toBe(false);
  expect(bedAwaitsInspection(item,open,source,now,true,true)).toBe(false);
  expect(bedAwaitsInspection(item,open,context('02:50'),now,false,true)).toBe(false);
  expect(bedAwaitsInspection(item,open,context('23:59'),at('00:01','2026-12-02'),false,true)).toBe(false);
 });
 it('does not carry yesterday’s training cohort through property midnight or the07operating rollover',()=>{
  expect(turnoverTrainingPhase(context('23:59'),at('00:00','2026-12-02'))).toBeNull();
  expect(turnoverTrainingPhase(context(),at('13:00','2026-12-02'))).toBeNull();
  expect(turnoverTrainingPhase({...context(),date:'2026-12-02',asOf:at('13:00','2026-12-02').toISOString()},at('13:00','2026-12-02'))).toBe('INSPECTION');
 });
 it('supports released beds joining after 13:00 and keeps normal workflow available when switched off',()=>{
  expect(trainingInspectionAllowed(item,open,context('15:00'),at('15:00'))).toBe(true);
  expect(()=>applyHousekeepingWorkAction(open,'VERIFY','Inspector',undefined,at('15:00').toISOString(),criteria,{item,context:{...context('15:00'),enabled:false}})).toThrow(/SUBMITTED/);
  const started=applyHousekeepingWorkAction(open,'START','Cleaner');const submitted=applyHousekeepingWorkAction(started,'SUBMIT','Cleaner');expect(applyHousekeepingWorkAction(submitted,'VERIFY','Inspector',undefined,at('15:00').toISOString(),criteria).status).toBe('VERIFIED');
 });
 it('schedules display-only wakeups exactly at 11, 13:00 and midnight',()=>{
  expect(nextTurnoverTrainingBoundary(at('10:59'))).toBe(at('11:00').getTime());expect(nextTurnoverTrainingBoundary(at('12:59'))).toBe(at('13:00').getTime());
  expect(nextTurnoverTrainingBoundary(at('23:59'))).toBe(at('00:00','2026-12-02').getTime());
 });
});


describe('shared room map training handoff',()=>{
 const mapped={...item,roomID:'syn-2',roomName:'2 - bed 1',houseRoomId:'room-2',houseRoomNumber:2};
 const unit={roomID:'syn-2',roomName:'2 - bed 1',roomOccupied:false,roomBlocked:false,roomCondition:'dirty'};
 const rows=(clock='12:59',state:CloudbedsWorkState=open,units=[unit],blocked=new Set<string>(),controls={})=>overviewRoomMap({housekeeping:units},[mapped],{[mapped.id]:state},controls,blocked,{verifiedOnly:true,training:context(clock),now:at(clock).getTime()});
 it.each(['OPEN','IN_PROGRESS','SUBMITTED'] as const)('all nonfailed pending%s map displays follow the training window while saved state stays real',status=>{const state={...open,status};expect(rows('12:59',state).find(row=>row.room.id==='room-2')?.readiness).toBe('INSPECTION_DUE');expect(rows('13:00',state).find(row=>row.room.id==='room-2')?.readiness).toBe('INSPECTION_DUE');expect(state.status).toBe(status)});
 it('keeps the same inspection count across the sign-off boundary without a submission',()=>{
  const before=rows(),section={state:'CURRENT',asOf:context('12:59').asOf,data:before};
  expect(before.find(row=>row.room.id==='room-2')?.readiness).toBe('INSPECTION_DUE');
  const after=displayRoomMap(section,at('13:00').getTime()).find(row=>row.room.id==='room-2')!;
  expect(after.readiness).toBe('INSPECTION_DUE');expect(after.readinessLabel).toMatch(/1 awaiting inspection/);expect(after.trainingHandoff?.context.asOf).toBe(context('12:59').asOf);
  expect(open.status).toBe('OPEN');expect(rows('13:00').find(row=>row.room.id==='room-2')?.readiness).toBe(after.readiness);
 });
 it('does not convert a mixed occupied room into Ready or vacant',()=>{
  const mixed=[unit,{...unit,roomID:'syn-2b',roomName:'2 - bed 2',roomOccupied:true}];const row=rows('13:00',open,mixed).find(row=>row.room.id==='room-2')!;
  expect(row.status).toBe('OCCUPIED');expect(row.readiness).toBe('INSPECTION_DUE');expect(row.occupancyLabel).toBe('1/2 occupied');
 });
 it.each(['physical','manual','rejected','unavailable'] as const)('does not override %s with scheduled readiness',kind=>{
  const state=kind==='rejected'?{...open,status:'REJECTED' as const,rejectionReason:'Still dirty'}:open;
  const controls=kind==='manual'?{'room-2':{status:'SPECIAL_HOLD'}}:{};
  const row=rows('13:00',state,[unit],kind==='physical'?new Set([unit.roomID]):new Set(),controls).find(row=>row.room.id==='room-2')!;
  if(kind==='physical'||kind==='manual')expect(row.readiness).toBe('BLOCKED');
  if(kind==='rejected')expect(row.readiness).toBe('AT_RISK');
  if(kind==='unavailable'){
   const unavailable=overviewRoomMap({housekeeping:[unit]},[mapped],{[mapped.id]:open},{},new Set(),{verifiedOnly:true,training:context(),trainingUnavailableWorkIds:new Set([mapped.id]),now:at('13:00').getTime()});
   expect(unavailable[1].readiness).not.toBe('INSPECTION_DUE');
  }
 });
 it('requires actual acceptance for Ready and never reintroduces verified work on a clock tick',()=>{
  const verified=applyHousekeepingWorkAction(open,'VERIFY','Inspector',undefined,at('13:00').toISOString(),criteria,{item:mapped,context:context()});
  const row=rows('13:00',verified).find(row=>row.room.id==='room-2')!;expect(row.readiness).toBe('READY');expect(row.trainingHandoff).toBeUndefined();
  expect(displayRoomMap({state:'CURRENT',asOf:context().asOf,data:[row]},at('13:01').getTime()).find(row=>row.room.id==='room-2')!.readiness).toBe('READY');
 });
 it('drops the old scheduled cohort at property midnight without creating Ready',()=>{
  const old=rows('23:59');const row=displayRoomMap({state:'CURRENT',asOf:context('23:59').asOf,data:old},at('00:00','2026-12-02').getTime()).find(row=>row.room.id==='room-2')!;
  expect(row.readiness).not.toBe('INSPECTION_DUE');expect(row.readiness).not.toBe('READY');
 });
});

it('a real earlier submission still follows the training display window without changing its stored status',()=>{const submitted={status:'SUBMITTED' as const,evidence:[],updatedBy:'Actual cleaner'};expect(trainingTurnoverLabel(item,submitted,context('12:59'),at('12:59'))).toBe('AWAITING_INSPECTION');expect(trainingTurnoverLabel(item,submitted,context(),at('13:00'))).toBe('AWAITING_INSPECTION');expect(submitted.status).toBe('SUBMITTED')});
