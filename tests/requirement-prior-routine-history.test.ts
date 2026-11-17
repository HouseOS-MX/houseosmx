import {describe,expect,it} from 'vitest';
import {planCurrentRequirementDemand,requirementSourceEstablished} from '@/domain/requirement-current-demand';
import type {Requirement} from '@/domain/requirement';
import type {RequirementCurrentContext} from '@/domain/requirement-current-demand';
import {operatingDateFor} from '@/domain/operating-day';
import {row,context} from './helpers/current-demand-fixture';

const old=(patch:Partial<Requirement>={})=>row('stayover:SYNTHETIC:U1:2026-09-30',{
 evidenceIds:[],policy:{...row('').policy,source:'PUBLISHED_STANDARD',standardId:'std-stayover-clean'},...patch,
});
const stale=(patch:Partial<RequirementCurrentContext>={})=>{
 const ctx=context(patch);if(ctx.source)ctx.source={...ctx.source,freshness:'STALE'};return ctx;
};
const disposition=(r=old(),ctx=stale())=>planCurrentRequirementDemand([r],ctx).decisions[0];

describe('confirmed prior-day untouched routine history',()=>{
 it.each(['STALE','UNAVAILABLE'] as const)('does not restore yesterday as current when retained evidence is %s',freshness=>{
  const ctx=stale();ctx.source!.freshness=freshness;const r=old(),before=JSON.stringify(r);
  expect(requirementSourceEstablished(ctx,r.propertyId)).toBe(false);
  expect(disposition(r,ctx)).toMatchObject({disposition:'HISTORICAL',reasonCode:'SERVICE_WINDOW_COMPLETE',actionable:false});
  expect(JSON.stringify(r)).toBe(before);expect(r.status).toBe('OPEN');
 });
 it.each(['PARTIAL','UNKNOWN'] as const)('does not upgrade %s evidence into a historical witness',freshness=>{
  const ctx=stale();ctx.source!.freshness=freshness;expect(disposition(old(),ctx).disposition).toBe('UNCERTAIN');
 });
 it('refresh/readback deterministically preserves history with original timestamps and no state writes',()=>{
  const r=old(),ctx=stale(),first=disposition(r,ctx),reopened=disposition(JSON.parse(JSON.stringify(r)),{...ctx,at:'2026-10-01T17:00:00Z'});
  expect(reopened).toEqual(first);expect(reopened.requirement.updatedAt).toBe(r.updatedAt);
 });
 it.each(['2026-10-01','2026-10-02'])('keeps current/future %s evidence uncertain under the original source gate',date=>{
  const r=old({sourceRef:`stayover:SYNTHETIC:U1:${date}`});expect(disposition(r).disposition).toBe('UNCERTAIN');
 });
 it.each([
  {assignedPersonId:'synthetic-person'}, {evidenceIds:['synthetic-evidence']},
  {verification:{result:'VERIFIED',verifiedBy:'Synthetic',verifiedAt:'2026-09-30T20:00:00Z'} as Requirement['verification']},
  {satisfiedAt:'2026-09-30T20:00:00Z'}, {relatedRequirementIds:['linked-work']},
  {maintenanceId:'synthetic-maintenance'}, {eventId:'synthetic-event'}, {guestCaseId:'synthetic-case'},
  ...(['ASSIGNED','IN_PROGRESS','WAITING_EVIDENCE','WAITING_VERIFICATION','REJECTED','BLOCKED','DISPUTED','DEFERRED','WAITING_DEPENDENCY'] as const).map(status=>({status})),
 ])('preserves human/physical work %j',patch=>expect(disposition(old(patch)).disposition).not.toBe('HISTORICAL'));
 it('preserves any saved lifecycle control, including a reopened OPEN row',()=>{
  const r=old(),ctx=stale({controls:{[r.id]:{requirementId:r.id,dependencyIds:[],updatedAt:'2026-10-01T15:00:00Z'}}});
  expect(disposition(r,ctx).disposition).toBe('UNCERTAIN');
 });
 it.each(['requirementId','sourceRef'] as const)('preserves linked tasks through %s',field=>{
  const r=old(),ctx=stale({tasks:[{id:'synthetic-task',status:'OPEN',[field]:r.id} as any]});expect(disposition(r,ctx).disposition).toBe('UNCERTAIN');
 });
 it.each(['BLOCKED','BED_BUG_CONTAINMENT','SPECIAL_HOLD','AT_RISK'])('preserves canonical %s room protection',status=>{
  expect(disposition(old(),stale({rooms:{'room-1':status}})).disposition).toBe('UNCERTAIN');
 });
 it('preserves current containment and independently governed physical holds',()=>{
  const hold=row('FD-AUTO-MOVE-SYNTHETIC-U1-2026-09-30',{source:'GUEST',subjectType:'GUEST_CASE',policy:{...old().policy,standardId:'std-frontdesk-room-move-turnover'}});
  const ctx=stale({guestCases:[{id:hold.sourceRef,status:'OPEN',blockedUnitIds:['U1']} as any]}),before=JSON.stringify(ctx.guestCases);
  const plan=planCurrentRequirementDemand([old(),hold],ctx);expect(plan.current.map(r=>r.id)).toEqual([hold.id]);expect(JSON.stringify(ctx.guestCases)).toBe(before);
  expect(disposition(old(),stale({guestCases:[{id:'containment',containment:true,roomId:'room-1'} as any]})).disposition).toBe('UNCERTAIN');
 });
 it.each(['complete','authoritative'] as const)('does not invent a witness when %s is false',key=>{
  const ctx=stale();ctx.source![key]=false;expect(disposition(old(),ctx).disposition).toBe('UNCERTAIN');
 });
 it.each(['propertyId','operatingDate','serviceDate','refreshedAt'] as const)('rejects an incompatible/invalid witness %s',key=>{
  const ctx=stale();ctx.source![key]='invalid';expect(disposition(old(),ctx).disposition).toBe('UNCERTAIN');
 });
 it('does not retire with a failed/missing source read or a future confirmation',()=>{
  expect(disposition(old(),stale({source:null})).disposition).toBe('UNCERTAIN');
  const ctx=stale();ctx.source!.refreshedAt='2099-01-01T00:00:00Z';expect(disposition(old(),ctx).disposition).toBe('UNCERTAIN');
  expect(disposition(old(),stale({at:'invalid'})).disposition).toBe('UNCERTAIN');
  expect(disposition(old({sourceRef:'stayover:SYNTHETIC:U1:2026-02-31'})).disposition).toBe('UNCERTAIN');
 });
 it('does not widen history to another Standard, source policy, malformed identity or no-show',()=>{
  for(const r of [old({policy:{...old().policy,standardId:'other-standard'}}),old({policy:{...old().policy,source:'SOURCE_TRUTH'}}),old({sourceRef:'stayover:malformed'}),row('FD-AUTO-NOSHOW-SYNTHETIC',{source:'GUEST',subjectType:'GUEST_CASE',policy:{...old().policy,standardId:'std-frontdesk-noshow'}})])expect(disposition(r).disposition).not.toBe('HISTORICAL');
 });
 it('retains Maintenance, bathroom work and current stayovers while removing only old routine attention',()=>{
  const current=old({id:'current',sourceRef:'stayover:SYNTHETIC:U1:2026-10-01'}),maintenance=row('repair',{source:'MAINTENANCE'}),bathroom=row('bathroom',{source:'STANDARD',subjectType:'OTHER'});
  const plan=planCurrentRequirementDemand([old(),current,maintenance,bathroom],stale());
  expect(plan.current.map(r=>r.id)).toEqual([current.id,maintenance.id,bathroom.id]);expect(plan.history.map(r=>r.id)).toEqual([old().id]);
 });
 it('preserves the 07:00 CDMX operating-day boundary and requires matching source-day evidence after rollover',()=>{
  const r=old({sourceRef:'stayover:SYNTHETIC:U1:2026-10-01'}),before=context({operatingDate:operatingDateFor(new Date('2026-10-02T12:59:59Z')),at:'2026-10-02T12:59:59Z'});
  expect(disposition(r,{...before,source:{...before.source!,freshness:'STALE'}}).disposition).toBe('UNCERTAIN');
  const after={...before,operatingDate:operatingDateFor(new Date('2026-10-02T13:00:00Z')),at:'2026-10-02T13:00:00Z'};
  expect(disposition(r,after).disposition).toBe('UNCERTAIN');
  after.source={...after.source!,freshness:'STALE',operatingDate:after.operatingDate!,serviceDate:after.operatingDate!,refreshedAt:'2026-10-02T13:00:00Z'};
  expect(disposition(r,after).disposition).toBe('HISTORICAL');
 });
});
