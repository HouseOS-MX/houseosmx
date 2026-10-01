import {describe,expect,it} from 'vitest';
import {auditCurrentRequirements} from '@/domain/cleaner-duty-audit';
import {lifecyclePolicyFor,requirementLifecyclePolicies} from '@/domain/requirement-lifecycle-policy';
import {row,context} from './helpers/current-demand-fixture';

describe('read-only Cleaner Duty',()=>{
 it('reports full current/history/unknown population, exact reasons and oldest by source without changing evidence',()=>{
  const old=row('stayover:R:U:2026-09-25'),unknown=row('new-source-type',{source:'SYSTEM'}),done=row('retained-completed',{status:'VERIFIED'});
  const rows=[old,unknown,done],before=JSON.stringify(rows),report=auditCurrentRequirements(rows,context());
  expect(report.totals).toMatchObject({total:3,storedNonterminal:2,current:1,historical:2,movingToHistory:1,unclassified:1});
  expect(report.missingPolicies.map(r=>r.id)).toContain(unknown.id);
  expect(report.records.find(r=>r.id===old.id)).toMatchObject({reasonCode:'SERVICE_WINDOW_COMPLETE',status:'OPEN',disposition:'HISTORICAL'});
  expect(report.oldestCurrentBySource.SYSTEM.id).toBe(unknown.id);
  expect(report.shadowReview).toMatchObject({passed:true,recordsUnchanged:true,unknownFailSafe:true,historyWritesRequired:false});
  expect(JSON.stringify(rows)).toBe(before);
 });
 it('explicitly defines current, history, persistence, terminals, successors and protections for every registered type',()=>{
  expect(new Set(requirementLifecyclePolicies.map(p=>p.id)).size).toBe(requirementLifecyclePolicies.length);
  for(const policy of requirementLifecyclePolicies){expect(policy.current).toBeTruthy();expect(policy.normalHistory).toBeTruthy();expect(policy.successor).toBeTruthy();expect(policy.terminalStates).toContain('VERIFIED');expect(policy.neverHide.length).toBeGreaterThan(0);}
  expect(lifecyclePolicyFor(row('never-classified',{source:'SYSTEM'})).id).toBe('UNKNOWN_LIFECYCLE_POLICY');
 });
 it.each(['IN_PROGRESS','WAITING_EVIDENCE','WAITING_VERIFICATION','REJECTED','BLOCKED'] as const)('never hides prior-date physical work in %s',status=>{
  const old=row('stayover:R:U:2026-09-25',{status}),report=auditCurrentRequirements([old],context());
  expect(report.totals.current).toBe(1);expect(report.shadowReview.hiddenLegitimate).toEqual([]);expect(report.totals.movingToHistory).toBe(0);
 });
 it('retains actual blocked room and unresolved management controls across service dates',()=>{
  const old=row('arrival-ready-2026-09-25-R-U'),ctx=context({rooms:{'room-1':'BED_BUG_CONTAINMENT'}});
  const report=auditCurrentRequirements([old],ctx);expect(report.totals.current).toBe(1);expect(report.records[0].reasonCode).toBe('ACTIVE_BLOCK');
 });
 it('keeps guest follow-up due even after the no-show event ended',()=>{
  const r=row('FD-AUTO-NOSHOW-R',{source:'GUEST',subjectType:'GUEST_CASE',guestCaseId:'case',policy:{...row('').policy,standardId:'std-frontdesk-noshow'}});
  const report=auditCurrentRequirements([r],context({guestCases:[{id:'case',followUpStatus:'DUE',noShow:{checkIn:'2026-09-25',checkOut:'2026-09-26',sourceStatus:'no_show'}} as any]}));
  expect(report.totals.current).toBe(1);expect(report.records[0].reasonCode).toBe('FOLLOW_UP_DUE');
 });
 it('keeps unrepresented financial obligations, Maintenance and unknown sources current independently of age',()=>{
  const unknown=row('unknown',{source:'SYSTEM',createdAt:'2000-01-01T00:00:00Z'}),maintenance=row('MT',{source:'MAINTENANCE'});
  const report=auditCurrentRequirements([unknown,maintenance],context({source:null}));expect(report.totals.current).toBe(2);expect(report.shadowReview.unknownFailSafe).toBe(true);
 });
 it('future scheduled service is neither history nor current demand and remains queryable in the audit',()=>{
  const future=row('stayover:R:U:2026-10-02'),report=auditCurrentRequirements([future],context());
  expect(report.totals).toMatchObject({total:1,current:0,historical:0,scheduledOrWaiting:1});expect(report.records[0].reasonCode).toBe('FUTURE_SERVICE_DATE');
 });
 it('stale, incomplete or wrong-property source cannot hide dated work',()=>{
  const ctx=context();ctx.source!.propertyId='other-property';const report=auditCurrentRequirements([row('stayover:R:U:2026-09-25')],ctx);
  expect(report.shadowReview.sourceEstablished).toBe(false);expect(report.totals.current).toBe(1);expect(report.totals.movingToHistory).toBe(0);
 });
 it('flags suspicious older current work by service identity without using an expiry threshold',()=>{
  const ctx=context({source:null}),old=row('arrival-ready-2026-09-25-R-U'),report=auditCurrentRequirements([old],ctx);
  expect(report.suspiciouslyOldCurrent.map(r=>r.id)).toContain(old.id);expect(report.totals.current).toBe(1);
 });
 it('withholds release when a complete source reports current cleaning without a canonical Requirement',()=>{
  const ctx=context();ctx.source!.currentSourceRefs=new Set(['turnover-2026-10-01-U']);
  const report=auditCurrentRequirements([],ctx);
  expect(report.sourceCoverage).toMatchObject({sourceEstablished:true,expectedCount:1,representedCount:0,missingCurrentSourceRefs:['turnover-2026-10-01-U'],passed:false});
  expect(report.shadowReview.passed).toBe(false);expect(report.releaseReview.eligible).toBe(false);
 });
 it('does not treat automatic source retirement as independent READY proof when cleaning returns',()=>{
  const ref='turnover-2026-10-01-U',ctx=context();ctx.source!.currentSourceRefs=new Set([ref]);
  const retired=row(ref,{status:'VERIFIED',verification:{result:'VERIFIED',verifiedBy:'SYSTEM · Cloudbeds requirement lifecycle',verifiedAt:ctx.at!,reason:'SOURCE_CONDITION_RESOLVED'}}),before=JSON.stringify(retired);
  const report=auditCurrentRequirements([retired],ctx);
  expect(report.sourceCoverage.missingCurrentSourceRefs).toEqual([ref]);expect(report.releaseReview.eligible).toBe(false);
  expect(report.totals).toMatchObject({storedTerminal:1,current:0,historical:1});expect(JSON.stringify(retired)).toBe(before);
 });
 it('accepts current source coverage only for canonical work in the same property',()=>{
  const ref='turnover-2026-10-01-U',ctx=context();ctx.source!.currentSourceRefs=new Set([ref]);
  const active=row(ref),covered=auditCurrentRequirements([active],ctx);
  expect(covered.sourceCoverage.passed).toBe(true);expect(covered.releaseReview.eligible).toBe(true);
  const foreign=auditCurrentRequirements([row(ref,{propertyId:'other-property'})],ctx);
  expect(foreign.sourceCoverage.missingCurrentSourceRefs).toEqual([ref]);expect(foreign.releaseReview.eligible).toBe(false);
 });
 it('includes stayover source obligations and withholds release on source failure even with no stored rows',()=>{
  const ctx=context();ctx.source!.currentStayoverRefs=new Set(['stayover:R:U:2026-10-01']);
  expect(auditCurrentRequirements([],ctx).sourceCoverage.missingCurrentSourceRefs).toEqual(['stayover:R:U:2026-10-01']);
  expect(auditCurrentRequirements([],context({source:null})).releaseReview.eligible).toBe(false);
 });
 it('allows an arrival to share its canonical turnover while still auditing that turnover backing',()=>{
  const turnover='turnover-2026-10-01-U',ctx=context();
  ctx.source!.currentSourceRefs=new Set([turnover,'arrival-ready-2026-10-01-R-U']);
  ctx.source!.requiredCanonicalSourceRefs=new Set([turnover]);
  expect(auditCurrentRequirements([row(turnover)],ctx).sourceCoverage.passed).toBe(true);
  expect(auditCurrentRequirements([],ctx).sourceCoverage.missingCurrentSourceRefs).toEqual([turnover]);
 });
});
