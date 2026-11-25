import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect} from 'vitest';
import {noShowCurrentAssessment as assess,noShowSourceFromToday,retainedNoShowFollowUp,type NoShowCurrentContext} from '@/domain/no-show-current';
import {guestCareQueueTreatment} from '@/domain/guest-care-queue';
import {planCurrentRequirementDemand} from '@/domain/requirement-current-demand';
import {noShowSourceObservation} from '@/domain/front-desk-no-show';
import {operatingDateFor} from '@/domain/operating-day';
import NoShowSourceContext from '@/components/NoShowSourceContext';
import type {GuestCase} from '@/domain/types';
import type {CloudbedsStay} from '@/server/cloudbeds';
import {context as requirementContext,row} from './helpers/current-demand-fixture';

const at='2026-11-25T13:25:38.406Z',day='2026-11-25';
export const arrivalCase=(patch:Partial<GuestCase>={}):GuestCase=>({id:'FD-AUTO-NOSHOW-SYNTHETIC',time:at,guest:'Synthetic arrival',category:'No-show',severity:'medium',detail:'Original source observation',guestOwner:'Reception',opsOwner:'Reception',status:'OPEN',reservationID:'SYNTHETIC',followUpStatus:'NOT_REQUIRED',guestOutcome:'UNKNOWN',noShow:{reservationID:'SYNTHETIC',guestName:'Synthetic arrival',detectionKind:'OVERDUE_NON_ARRIVAL',path:'ONE_NIGHT',nights:1,checkIn:'2026-11-24',checkOut:day,sourceStatus:'confirmed',operatingDate:day,observedAt:at,detectedAt:'2026-11-25T06:00:42.056Z',lastObservedAt:at,contactOutcome:'NOT_RECORDED',paymentOutcome:'NOT_RECORDED',inventoryOutcome:'NOT_RECORDED',reservationOutcome:'NOT_RECORDED'},...patch});
export const today=(status='confirmed')=>({ok:true,property:{id:'8335835769864192'},date:day,asOf:at,sync:{syncedAt:at,freshness:'LIVE',source:'CLOUDBEDS_PMS',scope:'canonical:8335835769864192:pms-today',serviceDate:day},arrivals:[] as Array<{reservationID:string;status:string;checkIn:string;checkOut:string}>,inHouse:[],departures:[{reservationID:'SYNTHETIC',status,checkIn:'2026-11-24',checkOut:day}]});
const ctx=(snapshot=today()):NoShowCurrentContext=>({operatingDate:day,at,source:noShowSourceFromToday(snapshot,day,at)});
const requirement=()=>row('FD-AUTO-NOSHOW-SYNTHETIC',{source:'GUEST',subjectType:'GUEST_CASE',subjectId:'FD-AUTO-NOSHOW-SYNTHETIC',guestCaseId:'FD-AUTO-NOSHOW-SYNTHETIC',roomId:undefined,policy:{...row('').policy,standardId:'std-frontdesk-noshow'}});
describe('current arrival evidence versus retained outcome debt',()=>{
 it('reproduces the saved confirmed/checked-out disagreement consistently without changing records',()=>{
  const g=arrivalCase(),c=ctx(today('checked_out')),before=JSON.stringify({g,c});
  const a=assess(g,c);expect(a).toMatchObject({state:'UNCERTAIN',sourceConflict:true});expect(retainedNoShowFollowUp(g,c)).toBe(false);expect(guestCareQueueTreatment(g,[],c).treatment).toBe('ACTIVE');
  const rc=requirementContext({operatingDate:day,at,guestCases:[g],noShowSource:c.source});rc.source={...rc.source!,serviceDate:day,operatingDate:day,refreshedAt:at};
  const decision=planCurrentRequirementDemand([requirement()],rc).decisions[0];expect({disposition:decision.disposition,reasonCode:decision.reasonCode,reason:decision.reason}).toMatchObject({disposition:'UNCERTAIN',reasonCode:'SOURCE_INCONSISTENT',reason:expect.stringContaining('Source inconsistent')});
  expect(renderToStaticMarkup(<NoShowSourceContext row={g} context={c}/>)).toContain('Source inconsistent — review required');expect(JSON.stringify({g,c})).toBe(before);
 });
 it.each(['checked_in','checked_out','canceled','cancelled'])('keeps source-changed %s case open but presents it as retained',status=>{
  const g=arrivalCase();g.noShow!.sourceStatus=status;const c=ctx(today(status)),before=JSON.stringify(g);
  expect(assess(g,c).state).toBe('RETAINED');expect(retainedNoShowFollowUp(g,c)).toBe(true);expect(guestCareQueueTreatment(g,[],c).treatment).toBe('RETAINED_NO_SHOW');expect(g.status).toBe('OPEN');expect(JSON.stringify(g)).toBe(before);
 });
 it.each(['no_show','confirmed'])('retains ended prior %s events across failed refresh without claiming completion',status=>{
  const g=arrivalCase();Object.assign(g.noShow!,{checkIn:'2026-09-05',checkOut:'2026-09-06',sourceStatus:status});
  for(const source of [null,noShowSourceFromToday(today(),day,'2026-11-25T13:31:00Z')])expect(assess(g,{operatingDate:day,at,source}).state).toBe('RETAINED');
  expect(g.noShow!.contactOutcome).toBe('NOT_RECORDED');
 });
 it.each([{containment:true},{blockedUnitIds:['UNIT']},{followUpStatus:'DUE'},{guestOutcome:'NOT_RECOVERED'},{severity:'critical'},{status:'RECOVERY_IN_PROGRESS'},{status:'WAITING_OPS'},{status:'FOLLOW_UP_PENDING'}] as Partial<GuestCase>[])('keeps existing material/action protection %j',patch=>{
  const g=arrivalCase(patch);g.noShow!.sourceStatus='checked_out';const c=ctx(today('checked_out'));expect(retainedNoShowFollowUp(g,c)).toBe(false);expect(guestCareQueueTreatment(g,[],c).treatment).toBe('ACTIVE');
 });
 it.each(['paymentOutcome','inventoryOutcome'] as const)('preserves %s consequences',field=>{const g=arrivalCase();g.noShow!.sourceStatus='checked_out';Object.assign(g.noShow!,{[field]:field==='paymentOutcome'?'APPROVED_CHARGE_FAILED':'HELD'});expect(retainedNoShowFollowUp(g,ctx(today('checked_out')))).toBe(false);});
 it('keeps linked execution active without changing Requirement or verification',()=>{const g=arrivalCase();g.noShow!.sourceStatus='checked_out';const r={...requirement(),status:'IN_PROGRESS' as const};expect(guestCareQueueTreatment(g,[r],ctx(today('checked_out'))).treatment).toBe('ACTIVE');expect(r.status).toBe('IN_PROGRESS');});
 it('does not collapse two room statuses or a changed stay into a reservation outcome',()=>{
  const s=today();s.departures.push({...s.departures[0],status:'checked_out'});expect(assess(arrivalCase(),ctx(s)).sourceConflict).toBe(true);
  s.departures=[{...s.departures[0],checkOut:'2026-11-26'}];expect(assess(arrivalCase(),ctx(s)).sourceConflict).toBe(true);
 });
 it('deduplicated identical room rows do not create a false source conflict',()=>{const s=today();s.departures.push({...s.departures[0]});expect(assess(arrivalCase(),ctx(s)).state).toBe('CURRENT');});
 it('missing saved reservation is not proof of absence or a fabricated terminal outcome',()=>{const s=today();s.departures=[];const g=arrivalCase();expect(assess(g,ctx(s)).state).toBe('CURRENT');expect(g.noShow!.sourceStatus).toBe('confirmed');expect(assess(g,ctx(s)).reason).toContain('do not prove physical absence');});
 it.each(['STALE','UNAVAILABLE'])('does not present current %s evidence as confirmed',freshness=>{const s=today();s.sync.freshness=freshness;expect(assess(arrivalCase(),ctx(s)).state).toBe('UNCERTAIN');});
 it('keeps genuine current provider no-show distinct from inferred overdue arrival',()=>{const g=arrivalCase();Object.assign(g.noShow!,{checkIn:day,checkOut:'2026-11-26',sourceStatus:'no_show',detectionKind:'EXPLICIT_NO_SHOW'});const s=today();s.departures=[];expect(assess(g,ctx(s))).toMatchObject({state:'CURRENT',reason:expect.stringContaining('Cloudbeds-reported')});});
 it('does not promote missing identity, invalid or future observation clocks',()=>{
  for(const patch of [{reservationID:'OTHER'},{noShow:undefined}])expect(assess(arrivalCase(patch),ctx()).state).toBe('UNCERTAIN');
  for(const clock of ['invalid','2026-11-25T14:00:00Z']){const g=arrivalCase();g.noShow!.lastObservedAt=clock;expect(assess(g,ctx()).state).toBe('UNCERTAIN');}
  const malformed=arrivalCase();delete (malformed.noShow as any).sourceStatus;expect(assess(malformed,ctx()).state).toBe('UNCERTAIN');const s=today();s.departures=[null as any];expect(noShowSourceFromToday(s,day,at)?.fresh).toBe(false);
 });
});
describe('original source clocks and House-day boundary',()=>{
 it.each(['2026-11-25T05:59:59Z','2026-11-25T06:00:01Z','2026-11-25T12:59:59Z','2026-11-25T13:00:00Z'])('uses existing 07:00 day at %s without changing source clocks',clock=>{
  const g=arrivalCase(),s=today();s.asOf=clock;s.sync.syncedAt=clock;s.date=clock<'2026-11-25T06:00:00Z'?'2026-11-24':day;s.sync.serviceDate=s.date;const operating=operatingDateFor(new Date(clock)),source=noShowSourceFromToday(s,operating,clock);
  expect(source?.fresh).toBe(true);expect(source?.asOf).toBe(clock);expect(noShowSourceObservation({reservationID:'SYNTHETIC',guestName:'Synthetic',status:'confirmed',checkIn:'2026-11-24',checkOut:day} as CloudbedsStay,operating,clock)?.detectionKind).toBe(operating==='2026-11-24'?undefined:'OVERDUE_NON_ARRIVAL');
  g.noShow!.lastObservedAt=clock;expect(assess(g,{operatingDate:operating,source,at:clock}).state).toBe(operating==='2026-11-24'?'UNCERTAIN':'CURRENT');
 });
 it.each(['property','date','clock','failed','expired','future'])('rejects %s source without replacing its clock',kind=>{const s=today();if(kind==='property')s.property.id='OTHER';if(kind==='date')s.date='2026-11-24';if(kind==='clock')s.asOf='invalid';if(kind==='expired')s.sync.syncedAt='2026-11-25T13:00:00Z';if(kind==='future')s.asOf='2026-11-25T14:00:00Z';expect(noShowSourceFromToday(s,day,at,kind==='failed')?.fresh).toBe(false);});
});
