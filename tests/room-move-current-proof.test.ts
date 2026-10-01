import {describe,it,expect} from 'vitest';
import {roomMoveCurrentProof} from '@/domain/room-move-current-proof';
import {planCurrentRequirementDemand} from '@/domain/requirement-current-demand';
import {auditCurrentRequirements} from '@/domain/cleaner-duty-audit';
import {row,context} from './helpers/current-demand-fixture';

const ref='FD-AUTO-MOVE-R-123-4-2026-09-25';
const requirement=()=>row(ref,{source:'GUEST',subjectType:'GUEST_CASE',subjectId:ref,guestCaseId:ref,evidenceIds:[],policy:{...row('').policy,standardId:'std-frontdesk-room-move-turnover'}});
function proofContext(){const ctx=context({rooms:{'room-1':'UNKNOWN'},guestCases:[{id:ref,reservationID:'R',roomId:'room-1',status:'OPEN',blockedUnitIds:['123-4'],followUpStatus:'NOT_REQUIRED'} as any]});ctx.source!.physicalUnits={'123-4':{houseRoomId:'room-1',mappingConfidence:'EXACT_LABEL'}};return ctx;}

describe('standing room-move obligation proof',()=>{
 it('distinguishes an exact standing canonical block from missing READY evidence without certifying completion',()=>{
  const r=requirement(),ctx=proofContext(),before=JSON.stringify({r,ctx});
  expect(roomMoveCurrentProof(r,ctx)).toMatchObject({established:true,classification:'CURRENT',unitId:'123-4',serviceDate:'2026-09-25',missingEvidence:[]});
  const plan=planCurrentRequirementDemand([r],ctx);expect(plan.decisions[0]).toMatchObject({disposition:'CURRENT',reasonCode:'ACTIVE_BLOCK'});expect(plan.history).toEqual([]);expect(r.status).toBe('OPEN');expect(JSON.stringify({r,ctx})).toBe(before);
  const report=auditCurrentRequirements([r],ctx);expect(report.releaseReview.eligible).toBe(true);expect(report.ambiguities.unresolvedPhysicalIdentity).toEqual([]);
 });
 it.each(['unit','case','reservation','room','block','version'])('keeps %s uncertainty current and fails the identity gate',missing=>{
  const r=requirement(),ctx=proofContext();
  if(missing==='unit')ctx.source!.physicalUnits={};
  if(missing==='case')ctx.guestCases=[];
  if(missing==='reservation')ctx.guestCases[0].reservationID='different';
  if(missing==='room')r.roomId='room-2';
  if(missing==='block')ctx.guestCases[0].blockedUnitIds=[];
  if(missing==='version')r.policy.guestCaseVersion=2;
  expect(roomMoveCurrentProof(r,ctx).established).toBe(false);
  expect(planCurrentRequirementDemand([r],ctx).current).toHaveLength(1);
  expect(auditCurrentRequirements([r],ctx).releaseReview.eligible).toBe(false);
 });
 it('never releases an unresolved block from a later arrival or terminal successor alone',()=>{
  const r=requirement(),ctx=proofContext(),successor=row('turnover-2026-10-01-123-4',{status:'VERIFIED'});
  ctx.source!.currentSourceRefs=new Set(['arrival-ready-2026-10-01-NEW-123-4']);r.relatedRequirementIds=[successor.id];
  const report=auditCurrentRequirements([r,successor],ctx);expect(report.totals.current).toBe(1);expect(report.records.find(x=>x.id===r.id)?.disposition).toBe('CURRENT');expect(r.verification).toBeUndefined();
 });
 it.each(['IN_PROGRESS','WAITING_VERIFICATION','REJECTED'] as const)('retains %s physical work',status=>{
  const r={...requirement(),status},report=auditCurrentRequirements([r],proofContext());expect(report.totals.current).toBe(1);expect(report.shadowReview.hiddenLegitimate).toEqual([]);
 });
 it('unavailable authoritative source cannot establish a release or hide the block',()=>{
  const ctx=proofContext();ctx.source!.freshness='STALE';const report=auditCurrentRequirements([requirement()],ctx);expect(report.totals.current).toBe(1);expect(report.releaseReview.eligible).toBe(false);
 });
});
