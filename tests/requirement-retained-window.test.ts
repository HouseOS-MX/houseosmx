import {describe,expect,it} from 'vitest';
import {planCurrentRequirementDemand,requirementSourceEstablished,type RequirementCurrentContext} from '@/domain/requirement-current-demand';
import {operatingDateFor} from '@/domain/operating-day';
import {row,context} from './helpers/current-demand-fixture';

const routine=(date='2026-10-01')=>row(`stayover:SYNTHETIC:U1:${date}`,{evidenceIds:[],policy:{...row('').policy,source:'PUBLISHED_STANDARD',standardId:'std-stayover-clean'}});
const witness=(date='2026-10-02')=>({purpose:'ENDED_ROUTINE_WINDOW_ONLY' as const,propertyId:'8335835769864192',serviceDate:date,refreshedAt:'2026-10-02T12:30:00Z',authoritative:true,complete:true});
const ctx=(patch:Partial<RequirementCurrentContext>={}):RequirementCurrentContext=>context({operatingDate:'2026-10-01',at:'2026-10-02T12:45:00Z',source:null,retainedServiceWindow:witness(),...patch});
const decision=(r=routine(),c=ctx())=>planCurrentRequirementDemand([r],c).decisions[0];

describe('retained proof of an ended routine window is not current source authority',()=>{
 it('does not revive an older routine when PMS calendar date advances before 07:00',()=>{
  const r=routine('2026-09-30'),c=ctx({source:{...context().source!,serviceDate:'2026-10-02',freshness:'STALE',refreshedAt:witness().refreshedAt}}),before=JSON.stringify(r);
  expect(requirementSourceEstablished(c,r.propertyId)).toBe(false);
  expect(decision(r,c)).toMatchObject({disposition:'HISTORICAL',reasonCode:'SERVICE_WINDOW_COMPLETE',actionable:false});expect(JSON.stringify(r)).toBe(before);
 });
 it('keeps the current service window until the existing 07:00 rollover',()=>{
  const before=ctx({operatingDate:operatingDateFor(new Date('2026-10-02T12:59:59Z')),at:'2026-10-02T12:59:59Z'});
  expect(decision(routine(),before).disposition).toBe('UNCERTAIN');
  expect(decision(routine(),{...before,operatingDate:operatingDateFor(new Date('2026-10-02T13:00:00Z')),at:'2026-10-02T13:00:00Z'}).disposition).toBe('HISTORICAL');
 });
 it('preserves an established ended window after expiry and another operating-day rollover',()=>{
  const r=routine(),original=JSON.stringify(r),c=ctx({operatingDate:'2026-10-02',at:'2026-10-02T18:00:00Z'}),first=decision(r,c);
  expect(first.disposition).toBe('HISTORICAL');expect(decision(r,{...c,operatingDate:'2026-10-03',at:'2026-10-03T18:00:00Z'})).toEqual(first);expect(JSON.stringify(r)).toBe(original);
  expect(decision(routine('2026-10-02'),{...c,operatingDate:'2026-10-03'}).disposition).toBe('UNCERTAIN');
 });
 it.each([{complete:false},{authoritative:false},{propertyId:'other-property'},{serviceDate:'2026-02-31'},{serviceDate:'2099-01-01'},{refreshedAt:'invalid'},{refreshedAt:'2099-01-01T00:00:00Z'}])('does not turn invalid or incomplete retained evidence into history: %j',patch=>{
  expect(decision(routine('2026-09-30'),ctx({retainedServiceWindow:{...witness(),...patch}})).disposition).toBe('UNCERTAIN');
 });
 it('does not infer an ended window without a later complete source date',()=>{
  expect(decision(routine(),ctx({operatingDate:'2026-10-03',retainedServiceWindow:witness('2026-10-01')})).disposition).toBe('UNCERTAIN');
  expect(decision(routine('2026-09-30'),ctx({retainedServiceWindow:undefined})).disposition).toBe('UNCERTAIN');
 });
 it('preserves current human work, WAITING_OPS, physical holds and Maintenance',()=>{
  const r=routine('2026-09-30');
  for(const c of [ctx({tasks:[{id:'work',requirementId:r.id,status:'WAITING_OPS'} as any]}),ctx({rooms:{'room-1':'BLOCKED'}}),ctx({controls:{[r.id]:{requirementId:r.id,dependencyIds:[],updatedAt:'2026-10-01T16:00:00Z'}}})])expect(decision(r,c).disposition).toBe('UNCERTAIN');
  expect(decision({...r,status:'IN_PROGRESS'}).disposition).toBe('UNCERTAIN');expect(decision({...r,source:'MAINTENANCE',maintenanceId:'repair'}).disposition).toBe('CURRENT');
 });
});
