import {describe,expect,it,vi,afterEach} from 'vitest';
import {row,context} from './helpers/current-demand-fixture';
import {planCurrentRequirementDemand} from '@/domain/requirement-current-demand';
import {auditCurrentRequirements} from '@/domain/cleaner-duty-audit';
import {requirementCurrentContextFromSources} from '@/server/current-requirement-demand';
import {upsertRequirement} from '@/server/binding-store';
import {TURNOVER_ACCEPTANCE_CRITERIA,TURNOVER_VERIFIED_READY_STANDARD} from '@/domain/turnover-acceptance';
import {mergeRequirement,type Requirement} from '@/domain/requirement';
import type {CloudbedsWorkState} from '@/domain/cloudbeds-work';

const ref='turnover-2026-10-01-UNIT';
const stored=(sourceRef=ref,patch:Partial<Requirement>={})=>row(sourceRef,{subjectId:'room-1',roomId:'room-1',status:'VERIFIED',verification:{result:'VERIFIED',verifiedAt:'2026-10-01T13:02:00Z',verifiedBy:'SYSTEM · Cloudbeds requirement lifecycle',reason:'SOURCE_CONDITION_RESOLVED'},satisfiedAt:'2026-10-01T13:02:00Z',policy:{source:'PUBLISHED_STANDARD',standardId:'std-cloudbeds-turnover',standardVersion:1,evidencePolicy:[],verificationPolicy:'INDEPENDENT',independentVerification:true,deadlinePolicy:'NONE',escalationPolicy:[]},...patch});
const current=(workStatus:CloudbedsWorkState['status']='OPEN',patch:any={})=>{
 const c=context();c.source!.currentSourceRefs=new Set([ref]);c.source!.requiredCanonicalSourceRefs=new Set([ref]);
 c.source!.currentTurnovers={[ref]:{unitId:'UNIT',houseRoomId:'room-1',workStatus,verifiedReady:false,blocked:false,...patch}};return c;
};
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
describe('exact authoritative turnover occurrence overrides retained source closure only in the read model',()=>{
 it('traces the retained terminal merge boundary without changing its history-preservation policy',()=>{
  const old=stored(),candidate=stored(ref,{status:'OPEN',verification:undefined,satisfiedAt:undefined});
  expect(mergeRequirement(old,candidate)).toEqual(old);
  expect(planCurrentRequirementDemand([old],current()).current[0].status).toBe('OPEN');
 });
 it('recovers eight source-current auto-verified occurrences without mutating their retained history',()=>{
  const rows=Array.from({length:8},(_,i)=>stored(`turnover-2026-10-01-U${i}`)),c=current();
  c.source!.currentSourceRefs=new Set(rows.map(r=>r.sourceRef));c.source!.requiredCanonicalSourceRefs=c.source!.currentSourceRefs;
  c.source!.currentTurnovers=Object.fromEntries(rows.map(r=>[r.sourceRef,{unitId:r.sourceRef,houseRoomId:'room-1',workStatus:'OPEN',verifiedReady:false,blocked:false}]));
  const before=JSON.stringify(rows),plan=planCurrentRequirementDemand(rows,c),audit=auditCurrentRequirements(rows,c);
  expect(plan.current).toHaveLength(8);expect(plan.attention).toHaveLength(8);expect(plan.current.every(r=>r.status==='OPEN'&&r.currentDemand?.storedStatus==='VERIFIED')).toBe(true);
  expect(JSON.stringify(rows)).toBe(before);expect(audit.shadowReview.recordsUnchanged).toBe(true);
  expect(audit.sourceCurrentProjection).toMatchObject({authoritativeActionTurnovers:8,included:8,incorrectlyExcluded:0,recoveredStoredTerminal:8,sourceNoncurrentIncorrectlyRetained:0});
  expect(audit.releaseReview.eligible).toBe(true);
 });
 it.each([['OPEN','OPEN'],['IN_PROGRESS','IN_PROGRESS'],['SUBMITTED','WAITING_VERIFICATION'],['REJECTED','REJECTED'],['VERIFIED','WAITING_VERIFICATION']] as const)('retains %s physical work as %s even when stored source lifecycle is verified',(workStatus,status)=>{
  const plan=planCurrentRequirementDemand([stored()],current(workStatus));
  expect(plan.decisions[0]).toMatchObject({disposition:'CURRENT',reasonCode:'SOURCE_CURRENT_TURNOVER'});expect(plan.current[0].status).toBe(status);
 });
 it('keeps blocked physical work current and rejects an apparent READY state',()=>{
  const plan=planCurrentRequirementDemand([stored()],current('OPEN',{blocked:true,verifiedReady:false}));
  expect(plan.current[0].status).toBe('BLOCKED');expect(plan.attention).toHaveLength(1);
  expect(plan.current[0].currentDemand?.physicalExecutionBlocked).toBe(true);
 });
 it.each(['VERIFIED','IN_PROGRESS','WAITING_VERIFICATION'] as const)('permits complete independent READY to leave demand from retained %s without writing completion',(status)=>{
  const rows=[stored(ref,{status})],before=JSON.stringify(rows),c=current('VERIFIED',{verifiedReady:true});
  const audit=auditCurrentRequirements(rows,c);
  expect(audit.totals.current).toBe(0);expect(audit.sourceCoverage.passed).toBe(true);
  expect(audit.sourceCurrentProjection).toMatchObject({authoritativeActionTurnovers:0,independentlyReady:1,incorrectlyExcluded:0});
  expect(audit.shadowReview.hiddenLegitimate).toEqual([]);expect(JSON.stringify(rows)).toBe(before);
 });
 it('retains independent blocked or unresolved downstream consequences even when the physical checklist is ready',()=>{
  const c=current('VERIFIED',{verifiedReady:true});c.controls={ [ref]:{block:{reason:'Physical block',blockedAt:c.at}}} as any;
  expect(planCurrentRequirementDemand([stored()],c).current).toHaveLength(1);
  const r=stored(ref,{relatedRequirementIds:['missing']});expect(planCurrentRequirementDemand([r],current('VERIFIED',{verifiedReady:true})).current).toHaveLength(1);
 });
 it('does not resurrect prior dated or moved identities sharing the same physical unit',()=>{
  const old=stored('turnover-2026-09-25-UNIT'),moved=stored(ref+':move:old');
  const plan=planCurrentRequirementDemand([old,moved,stored()],current());
  expect(plan.current.map(r=>r.id)).toEqual([ref]);expect(plan.history).toHaveLength(2);
 });
 it.each(['CANCELLED','SUPERSEDED'] as const)('does not resurrect explicit %s history and reports the source mismatch',(status)=>{
  const audit=auditCurrentRequirements([stored(ref,{status})],current());
  expect(audit.totals.current).toBe(0);expect(audit.sourceCurrentProjection.incorrectlyExcluded).toBe(1);expect(audit.releaseReview.eligible).toBe(false);
 });
 it.each([{roomId:'other'},{subjectId:'other'},{propertyId:'other'},{policy:{...stored().policy,standardVersion:2}}])('fails closed for inconsistent exact governed backing %j',(patch)=>{
  const audit=auditCurrentRequirements([stored(ref,patch)],current());expect(audit.totals.current).toBe(0);expect(audit.sourceCoverage.passed).toBe(false);
 });
 it.each(['STALE','UNAVAILABLE','PARTIAL'] as const)('reports %s source uncertainty rather than healthy zero',(freshness)=>{
  const c=current();c.source!.freshness=freshness;const audit=auditCurrentRequirements([stored(),stored('turnover-2026-09-25-UNIT',{status:'OPEN'})],c);
  expect(audit.sourceCurrentProjection.status).toBe('INCOMPLETE');expect(audit.releaseReview.eligible).toBe(false);expect(audit.totals.current).toBe(1);
 });
 it('has no staffing predicate and prevents any derived state from being persisted',async()=>{
  const projected=planCurrentRequirementDemand([stored(ref,{assignedPersonId:undefined})],current()).current[0];
  const fetch=vi.fn();vi.stubGlobal('fetch',fetch);
  await expect(upsertRequirement(projected)).rejects.toThrow('projections cannot be persisted');expect(fetch).not.toHaveBeenCalled();
 });
});

describe('C2 physical work and independent acceptance are canonical evidence',()=>{
 const acceptance={standard:TURNOVER_VERIFIED_READY_STANDARD,criteria:TURNOVER_ACCEPTANCE_CRITERIA.map(r=>r.id),verifiedBy:'permitted-fd-verifier',verifiedAt:'2026-10-01T15:00:00Z'};
 const evidenceContext=(workState:any,itemPatch:any={},tools:any={})=>{
  const date='2026-10-01',asOf='2026-10-01T16:00:00Z';
  const item={id:ref,requirementSourceRef:ref,roomID:'UNIT',houseRoomId:'room-1',ownerFunction:'Cleaning',kind:'TURNOVER',workReleased:true,roomOccupied:false,mappingConfidence:'EXACT_ID',...itemPatch};
  return requirementCurrentContextFromSources({runtime:{operatingDate:date,guestCases:[]},tools,queue:{date,asOf,sourceFreshness:'LIVE',housekeepingAvailable:true,turnover:[item],arrivalReadiness:[]} as any,today:{data:{date,asOf,property:{id:'8335835769864192'},counts:{housekeepingAvailable:true},housekeeping:[],inHouse:[]},sync:{syncedAt:asOf,freshness:'LIVE'}} as any,workState:{[ref]:workState}});
 };
 it('requires all twelve physical acceptance criteria for READY retirement',()=>{
  const complete=evidenceContext({status:'VERIFIED',acceptance,evidence:[]});expect(planCurrentRequirementDemand([stored()],complete).current).toHaveLength(0);
  const missing=evidenceContext({status:'VERIFIED',acceptance:{...acceptance,criteria:acceptance.criteria.slice(1)},evidence:[]});
  expect(planCurrentRequirementDemand([stored()],missing).current[0].status).toBe('WAITING_VERIFICATION');
 });
 it('later room-move demand invalidates old complete acceptance for the exact occurrence',()=>{
  const c=evidenceContext({status:'VERIFIED',acceptance,updatedAt:'2026-10-01T15:00:00Z',evidence:[]},{readinessReason:'ROOM_MOVE',assignmentChangedAt:'2026-10-01T15:30:00Z'});
  expect(planCurrentRequirementDemand([stored()],c).current[0].status).toBe('OPEN');
 });
 it('keeps current Maintenance-blocked turnover visible until the defect is actually closed',()=>{
  const ticket={id:'defect',sourceWorkId:ref,defectImpact:'BLOCKING',status:'OPEN'};
  const c=evidenceContext({status:'VERIFIED',acceptance,evidence:[]},{},{maintenanceTickets:[ticket]});
  expect(planCurrentRequirementDemand([stored()],c).current[0].status).toBe('BLOCKED');
  const closed=evidenceContext({status:'VERIFIED',acceptance,evidence:[]},{},{maintenanceTickets:[{...ticket,status:'CLOSED'}]});
  expect(planCurrentRequirementDemand([stored()],closed).current).toHaveLength(0);
 });
 it('occupied or unreleased work does not qualify merely because its source ref matches',()=>{
  expect(evidenceContext({}, {roomOccupied:true}).source!.currentTurnovers).toEqual({});
  expect(evidenceContext({}, {workReleased:false}).source!.currentTurnovers).toEqual({});
 });
 it('unavailable work state cannot establish READY or revive retained terminal records',()=>{
  const c=evidenceContext(undefined);c.source!.currentTurnovers=undefined;
  expect(planCurrentRequirementDemand([stored()],c).current).toHaveLength(0);
 });
});
