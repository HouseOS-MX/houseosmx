import {describe,expect,it} from 'vitest';
import {planCurrentRequirementDemand,type RequirementCurrentContext} from '@/domain/requirement-current-demand';
import {operatingDateFor} from '@/domain/operating-day';
import type {Requirement} from '@/domain/requirement';
import type {GuestCase} from '@/domain/types';
import {applyHousekeepingWorkAction} from '@/domain/housekeeping-workflow';
import {TURNOVER_ACCEPTANCE_CRITERIA} from '@/domain/turnover-acceptance';

const date='2026-10-01',at='2026-10-01T16:00:00Z';
import {row,context} from './helpers/current-demand-fixture';
const noShow=(patch:Partial<GuestCase>={}):GuestCase=>({id:'FD-AUTO-NOSHOW-R',time:'2026-09-25T15:00:00Z',guest:'Fixture',category:'No-show',severity:'medium',detail:'Original observation',guestOwner:'Reception',opsOwner:'Reception',status:'OPEN',containment:false,followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN',noShow:{reservationID:'R',guestName:'Fixture',detectionKind:'EXPLICIT_NO_SHOW',path:'ONE_NIGHT',nights:1,checkIn:'2026-09-25',checkOut:'2026-09-26',sourceStatus:'no_show',operatingDate:'2026-09-25',observedAt:'2026-09-25T15:00:00Z',detectedAt:'2026-09-25T15:00:00Z',lastObservedAt:'2026-09-25T15:00:00Z',contactOutcome:'NOT_RECORDED',paymentOutcome:'NOT_RECORDED',inventoryOutcome:'NOT_RECORDED',reservationOutcome:'NOT_RECORDED'},...patch});
const noShowRow=(patch:Partial<Requirement>={})=>row('FD-AUTO-NOSHOW-R',{source:'GUEST',subjectType:'GUEST_CASE',subjectId:'FD-AUTO-NOSHOW-R',guestCaseId:'FD-AUTO-NOSHOW-R',policy:{...row('').policy,source:'PUBLISHED_STANDARD',standardId:'std-frontdesk-noshow'},...patch});

describe('canonical current operating demand',()=>{
 it('retires an old no-show event with incomplete historical verification fields while retaining every fact',()=>{
  const original=noShowRow({status:'WAITING_VERIFICATION'}),source=noShow(),before=JSON.stringify({original,source});
  const plan=planCurrentRequirementDemand([original],context({guestCases:[source]}));
  expect(plan.current).toEqual([]);expect(plan.historical[0].requirement).toEqual(original);expect(JSON.stringify({original,source})).toBe(before);
 });
 it('retires the historical no-show parent while an explicitly represented unpaid consequence remains current',()=>{
  const source=noShow();source.noShow!.paymentOutcome='APPROVED_CHARGE_FAILED';
  const payment=row(`guest-consequence:payment:${source.id}`,{source:'GUEST',guestCaseId:source.id,ownerFunction:'Management',subjectType:'GUEST_CASE',subjectId:source.id});
  const plan=planCurrentRequirementDemand([noShowRow({relatedRequirementIds:[payment.id]}),payment],context({guestCases:[source]}));
  expect(plan.historical.map(x=>x.requirement.id)).toEqual([source.id]);expect(plan.current.map(x=>x.id)).toEqual([payment.id]);
 });
 it('keeps inline failed payment protected until a consequence is explicitly represented',()=>{
  const source=noShow();source.noShow!.paymentOutcome='APPROVED_CHARGE_FAILED';
  expect(planCurrentRequirementDemand([noShowRow()],context({guestCases:[source]})).uncertain).toHaveLength(1);
 });
 it('preserves the existing resolved routine late-checkout retirement rule and original chronology',()=>{
  const source={...noShow(),id:'FD-AUTO-LATE-OLD',category:'Late checkout',noShow:undefined,status:'RESOLVED',followUpStatus:'COMPLETED',guestOutcome:'RECOVERED',guestOutcomeAt:at,followUpNote:'Confirmed routine departure outcome'} as GuestCase;
  const late=row(source.id,{source:'GUEST',subjectType:'GUEST_CASE',subjectId:source.id,guestCaseId:source.id,policy:{...row('').policy,standardId:'std-frontdesk-late-checkout',independentVerification:false}});
  const plan=planCurrentRequirementDemand([late],context({guestCases:[source]}));expect(plan.historical).toHaveLength(1);expect(plan.historical[0].requirement.createdAt).toBe(late.createdAt);expect(late.status).toBe('OPEN');
 });
 it('derives history for Sep 25 routine daily stayover on Oct 1 without fabricating cleaning or verification',()=>{
  const original=row('stayover:R:U1:2026-09-25',{status:'OPEN'});
  const plan=planCurrentRequirementDemand([original],context());expect(plan.current).toEqual([]);expect(plan.historical[0].requirement).toEqual(original);
 });
 it('keeps current eligible dirty stayover',()=>{
  const current=row(`stayover:R:U1:${date}`),ctx=context();ctx.source!.currentStayoverRefs=new Set([current.sourceRef]);
  expect(planCurrentRequirementDemand([current],ctx).current).toEqual([current]);
 });
 it('retires prior-day arrival absent from complete current source',()=>expect(planCurrentRequirementDemand([row('arrival-ready-2026-09-25-R-U1')],context()).historical).toHaveLength(1));
 it('keeps today pending arrival',()=>{const current=row(`arrival-ready-${date}-R-U1`),ctx=context();ctx.source!.currentSourceRefs=new Set([current.sourceRef]);expect(planCurrentRequirementDemand([current],ctx).current).toEqual([current]);});
 it('retires prior-day routine departure without claiming it was completed',()=>expect(planCurrentRequirementDemand([row('departure-reconcile-2026-09-25-R:U1')],context()).historical).toHaveLength(1));
 it.each(['OPEN','IN_PROGRESS','WAITING_VERIFICATION','REJECTED','BLOCKED'] as const)('keeps current turnover %s and never advances independent verification',status=>{
  const current=row(`turnover-${date}-U1`,{status}),ctx=context();ctx.source!.currentSourceRefs=new Set([current.sourceRef]);
  const plan=planCurrentRequirementDemand([current],ctx);expect(plan.current).toHaveLength(1);expect(plan.current[0].status).toBe(status);expect(plan.historical).toEqual([]);
 });
 it('keeps pending prior turnover current until independent READY proof exists',()=>{const plan=planCurrentRequirementDemand([row('turnover-2026-09-25-U1',{status:'WAITING_VERIFICATION'})],context());expect(plan.current).toHaveLength(1);expect(plan.decisions[0].reasonCode).toBe('AWAITING_VERIFICATION');expect(plan.history).toEqual([]);});
 it('supersedes an old turnover cycle only when a canonical current cycle replaces it on that exact unit',()=>{
  const old=row('turnover-2026-09-25-U1'),current=row(`turnover-${date}-U1`),ctx=context();ctx.source!.currentSourceRefs=new Set([current.sourceRef]);ctx.source!.turnoverSuccessorRefs=new Set([current.sourceRef]);
  const plan=planCurrentRequirementDemand([old,current],ctx);expect(plan.historical.map(x=>x.requirement.id)).toEqual([old.id]);expect(plan.current).toEqual([current]);
 });
 it('a newly dated vacant-dirty row alone cannot erase pending Front Desk inspection',()=>{
  const old=row('turnover-2026-09-25-U1',{status:'WAITING_VERIFICATION'}),current=row(`turnover-${date}-U1`),ctx=context();ctx.source!.currentSourceRefs=new Set([current.sourceRef]);
  const plan=planCurrentRequirementDemand([old,current],ctx);expect(plan.historical).toEqual([]);expect(plan.current).toHaveLength(2);
 });
 it('VERIFIED READY is history while independent Front Desk inspection still requires SUBMITTED work and all physical checks',()=>{
  const closed=row(`turnover-${date}-U1`,{status:'VERIFIED'});expect(planCurrentRequirementDemand([closed],context()).current).toEqual([]);
  const started=applyHousekeepingWorkAction({status:'OPEN',evidence:[]},'START','Cleaner',undefined,at);
  const submitted=applyHousekeepingWorkAction(started,'SUBMIT','Cleaner',undefined,at);
  expect(submitted.status).toBe('SUBMITTED');expect(()=>applyHousekeepingWorkAction(submitted,'VERIFY','Cleaner',undefined,at,TURNOVER_ACCEPTANCE_CRITERIA.map(x=>x.id))).toThrow();
  expect(applyHousekeepingWorkAction(submitted,'VERIFY','Front Desk',undefined,at,TURNOVER_ACCEPTANCE_CRITERIA.map(x=>x.id)).status).toBe('VERIFIED');
 });
 it.each(['UNAVAILABLE','PARTIAL','UNKNOWN','STALE'] as const)('never retires on %s source',freshness=>{
  const ctx=context({guestCases:[noShow()]});ctx.source!.freshness=freshness;
  const rows=[row('stayover:R:U1:2026-09-25'),noShowRow(),row('arrival-ready-2026-09-25-R-U1')];expect(planCurrentRequirementDemand(rows,ctx).current).toHaveLength(3);expect(planCurrentRequirementDemand(rows,ctx).historical).toEqual([]);
 });
 it('keeps old unresolved Maintenance independently of missing PMS',()=>{const persistent=row('MT-old',{source:'MAINTENANCE',status:'WAITING_VERIFICATION'});expect(planCurrentRequirementDemand([persistent],context({source:null})).current).toEqual([persistent]);});
 it('retires a dated guest-data snapshot only with a canonical current-date successor',()=>{
  const old=row('guest-data-completeness:2026-09-25',{source:'SYSTEM',subjectType:'HOUSE',subjectId:'guest-data-completeness:2026-09-25',roomId:undefined}),current={...old,id:'today',sourceRef:`guest-data-completeness:${date}`,subjectId:`guest-data-completeness:${date}`};
  expect(planCurrentRequirementDemand([old,current],context()).historical).toHaveLength(1);expect(planCurrentRequirementDemand([old],context()).uncertain).toHaveLength(1);
 });
 it('distinguishes future deferral from current attention without hiding its canonical obligation',()=>{
  const deferred=row('persistent',{status:'DEFERRED'}),ctx=context({controls:{persistent:{requirementId:'persistent',dependencyIds:[],statusOverride:'DEFERRED',updatedAt:at,deferral:{reason:'Scheduled work',scheduledAt:'2026-10-02T16:00:00Z',recordedAt:at,recordedBy:'Operator',operationalImpact:'None today',guestEffect:'None'}}}});
  const plan=planCurrentRequirementDemand([deferred],ctx);expect(plan.current).toHaveLength(1);expect(plan.attention).toEqual([]);
 });
 it.each(['stayover:R:U1:2026-10-02','arrival-ready-2026-10-02-R-U1','turnover-2026-10-02-U1','future-occupancy:2026-10-02'])('retains future source work %s without counting it as today attention',ref=>{
  const plan=planCurrentRequirementDemand([row(ref)],context());expect(plan.current).toHaveLength(0);expect(plan.scheduled).toHaveLength(1);expect(plan.attention).toEqual([]);expect(plan.history).toEqual([]);
 });
 it('uses the existing 07:00 Mexico City operating-day boundary',()=>{
  expect(operatingDateFor(new Date('2026-10-01T12:59:59Z'))).toBe('2026-09-30');expect(operatingDateFor(new Date('2026-10-01T13:00:00Z'))).toBe(date);
  const ctx=context();ctx.source!.serviceDate='2026-09-30';expect(planCurrentRequirementDemand([row('stayover:R:U1:2026-09-25')],ctx).historical).toEqual([]);
 });
});

describe('retained no-show history across saved-source expiry',()=>{
 const expired=()=>{const ctx=context({guestCases:[noShow()],at:'2026-10-01T16:00:31Z',retainedServiceWindow:{purpose:'ENDED_ROUTINE_WINDOW_ONLY',propertyId:'8335835769864192',serviceDate:date,refreshedAt:at,authoritative:true,complete:true}});ctx.source!.freshness='UNAVAILABLE';return ctx;};
 it('keeps the identical ended event historical at 30s expiry, without changing records or original clocks',()=>{
  const original=noShowRow(),fresh=expired();fresh.source!.freshness='LIVE';fresh.at='2026-10-01T16:00:21Z';
  const stale=expired(),before=JSON.stringify({original,fresh,stale});
  expect(planCurrentRequirementDemand([original],fresh).historical).toHaveLength(1);
  const after=planCurrentRequirementDemand([original],stale);
  expect(after.historical[0].requirement).toEqual(original);expect(after.current).toEqual([]);
  expect(after.historical[0].reasonCode).toBe('SERVICE_WINDOW_COMPLETE');
  expect(JSON.stringify({original,fresh,stale})).toBe(before);
 });
 it('retains only ended-event history when the live reader expires entirely',()=>{
  const ctx=expired();ctx.source=null;
  expect(planCurrentRequirementDemand([noShowRow()],ctx).historical).toHaveLength(1);
 });
 it('does not promote retained confirmation into current-source or physical execution authority',()=>{
  const old=noShowRow(),turnover=row('turnover-2026-09-25-U1',{status:'WAITING_VERIFICATION'}),capacity=row('capacity:2026-09-25:PROPERTY:cycle:1',{priority:'HIGH'});
  const plan=planCurrentRequirementDemand([old,turnover,capacity],expired());
  expect(plan.history.map(r=>r.id)).toEqual([old.id]);expect(plan.current.map(r=>r.id)).toEqual([turnover.id,capacity.id]);
  expect(plan.current.find(r=>r.id===turnover.id)?.status).toBe('WAITING_VERIFICATION');
 });
 it.each(['STALE','UNAVAILABLE'] as const)('keeps ended history on %s evidence with the same complete saved-window proof',freshness=>{
  const ctx=expired();ctx.source!.freshness=freshness;expect(planCurrentRequirementDemand([noShowRow()],ctx).historical).toHaveLength(1);
 });
 it.each(['PARTIAL','UNKNOWN'] as const)('does not borrow prior history over new %s source uncertainty',freshness=>{
  const ctx=expired();ctx.source!.freshness=freshness;expect(planCurrentRequirementDemand([noShowRow()],ctx).uncertain).toHaveLength(1);
 });
 it.each(['missing','incomplete','notAuthoritative','differentProperty','nextOperatingDay','newSourceClock','futureConfirmation','invalidObservation','newObservation','invalidArrival'] as const)('retains uncertainty for %s evidence',kind=>{
  const ctx=expired(),g=ctx.guestCases[0];
  if(kind==='missing')ctx.retainedServiceWindow=null;
  if(kind==='incomplete')ctx.retainedServiceWindow!.complete=false;
  if(kind==='notAuthoritative')ctx.retainedServiceWindow!.authoritative=false;
  if(kind==='differentProperty')ctx.retainedServiceWindow!.propertyId='other-property';
  if(kind==='nextOperatingDay')ctx.operatingDate='2026-10-02';
  if(kind==='newSourceClock')ctx.source!.refreshedAt='2026-10-01T16:00:30Z';
  if(kind==='futureConfirmation')ctx.at='2026-10-01T15:59:59Z';
  if(kind==='invalidObservation')g.noShow!.lastObservedAt='invalid';
  if(kind==='newObservation')g.noShow!.lastObservedAt='2026-10-01T16:00:32Z';
  if(kind==='invalidArrival')g.noShow!.checkIn='2026-02-30';
  expect(planCurrentRequirementDemand([noShowRow()],ctx).uncertain).toHaveLength(1);
 });
 it.each(['containment','blockedUnit','conduct','notRecovered','followUpDue','highSeverity','failedCharge','heldInventory','missingCase','caseVersion','roomBlock','event','maintenance','lifecycleBlock','missingLink'] as const)('preserves %s protection after expiry',kind=>{
  const ctx=expired(),g=ctx.guestCases[0],r=noShowRow();
  if(kind==='containment')g.containment=true;
  if(kind==='blockedUnit')g.blockedUnitIds=['U1'];
  if(kind==='conduct')g.conduct={} as GuestCase['conduct'];
  if(kind==='notRecovered')g.guestOutcome='NOT_RECOVERED';
  if(kind==='followUpDue')g.followUpStatus='DUE';
  if(kind==='highSeverity')g.severity='high';
  if(kind==='failedCharge')g.noShow!.paymentOutcome='APPROVED_CHARGE_FAILED';
  if(kind==='heldInventory')g.noShow!.inventoryOutcome='HELD';
  if(kind==='missingCase')ctx.guestCases=[];
  if(kind==='caseVersion')r.policy={...r.policy,guestCaseVersion:2};
  if(kind==='roomBlock')ctx.rooms={'room-1':'BLOCKED'};
  if(kind==='event')r.eventId='event-kept';
  if(kind==='maintenance')r.maintenanceId='ticket-kept';
  if(kind==='lifecycleBlock')ctx.controls={[r.id]:{requirementId:r.id,dependencyIds:[],statusOverride:'BLOCKED',updatedAt:at}};
  if(kind==='missingLink')r.relatedRequirementIds=['unavailable-consequence'];
  expect(planCurrentRequirementDemand([r],ctx).current).toHaveLength(1);
  expect(planCurrentRequirementDemand([r],ctx).history).toEqual([]);
 });
 it('retains a separately represented payment consequence and its missing verification',()=>{
  const ctx=expired(),g=ctx.guestCases[0];g.noShow!.paymentOutcome='APPROVED_CHARGE_FAILED';
  const payment=row('guest-consequence:payment:'+g.id,{source:'GUEST',guestCaseId:g.id,ownerFunction:'Management',subjectType:'GUEST_CASE',subjectId:g.id,status:'WAITING_VERIFICATION'});
  const original=noShowRow({relatedRequirementIds:[payment.id]}),before=JSON.stringify({original,payment,ctx});
  const plan=planCurrentRequirementDemand([original,payment],ctx);
  expect(plan.historical.map(d=>d.requirement.id)).toEqual([original.id]);expect(plan.current).toEqual([payment]);
  expect(JSON.stringify({original,payment,ctx})).toBe(before);
 });
 it('keeps a still-open arrival or changed non-ended reservation uncertain',()=>{
  const ctx=expired(),g=ctx.guestCases[0];g.noShow!.sourceStatus='confirmed';g.noShow!.checkOut='2026-10-03';
  expect(planCurrentRequirementDemand([noShowRow()],ctx).uncertain).toHaveLength(1);
  g.noShow!.checkIn=date;g.noShow!.sourceStatus='no_show';
  expect(planCurrentRequirementDemand([noShowRow()],ctx).uncertain).toHaveLength(1);
 });
 it('preserves independent PMS and later same-day case observation clocks',()=>{
  const ctx=expired(),g=ctx.guestCases[0];g.noShow!.operatingDate=date;g.noShow!.lastObservedAt='2026-10-01T16:00:30Z';
  const before=JSON.stringify(ctx),plan=planCurrentRequirementDemand([noShowRow()],ctx);
  expect(plan.historical).toHaveLength(1);expect(JSON.stringify(ctx)).toBe(before);
  g.noShow!.operatingDate='2026-10-02';
  expect(planCurrentRequirementDemand([noShowRow()],ctx).uncertain).toHaveLength(1);
 });
 it('preserves canonical resolution as history, without fabricating Requirement verification',()=>{
  const ctx=expired();ctx.guestCases[0].status='RESOLVED';ctx.guestCases[0].followUpStatus='COMPLETED';
  const original=noShowRow({status:'WAITING_VERIFICATION'});
  expect(planCurrentRequirementDemand([original],ctx).historical[0].requirement).toEqual(original);
 });
});
