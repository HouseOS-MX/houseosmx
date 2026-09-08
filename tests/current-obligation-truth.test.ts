import {describe,it,expect} from 'vitest';
import {currentRequirementProjection} from '@/domain/current-requirement-projection';
import {guestCareQueueTreatment} from '@/domain/guest-care-queue';
import {controlQueueFromRequirements} from '@/server/control-engine';
import type {Requirement} from '@/domain/requirement';
import type {GuestCase} from '@/domain/types';

const row=(id:string,extra:Partial<Requirement>={}):Requirement=>({id,key:id,propertyId:'SYNTHETIC',source:'TASK',sourceRef:id,subjectType:'TASK',subjectId:id,observation:id,requiredOutcome:'Independent verified outcome',priority:'HIGH',status:'OPEN',ownerFunction:'Front Desk',policy:{source:'PUBLISHED_STANDARD',evidencePolicy:['INSPECTION'],verificationPolicy:'INDEPENDENT',independentVerification:true,deadlinePolicy:'SOURCE',escalationPolicy:[{level:'MANAGER',afterMinutes:0,notify:['Manager']}]},evidenceIds:[],createdAt:'2026-09-07T10:00:00Z',updatedAt:'2026-09-07T10:00:00Z',deadline:'2026-09-07T15:00:00Z',...extra});
const source=(id:string,status='OPEN',extra:Partial<GuestCase>={})=>({id,status,containment:false,guestOutcome:'UNKNOWN',followUpStatus:'NOT_REQUIRED',...extra} as GuestCase);
const project=(rows:Requirement[],cases:GuestCase[]=[],refs:string[]=[])=>currentRequirementProjection(rows,'DEVELOPMENT','2026-09-08',new Set(refs),cases);

describe('current obligation truth independent of accountability',()=>{
 it('retains governed current work across the operating boundary without changing records',()=>{
  const r=row('SYNTHETIC-WORK'),before=JSON.stringify(r);
  expect(project([r])).toEqual([r]);expect(JSON.stringify(r)).toBe(before);
  expect(currentRequirementProjection([r],'DEVELOPMENT','2026-09-09',new Set())).toEqual([r]);
 });
 it('uses the same Guest Care classification for old open work and unresolved historical review',()=>{
  const open=source('SYNTHETIC-OPEN'),resolved=source('SYNTHETIC-REVIEW','RESOLVED');
  const rows=[open,resolved].map(c=>row(c.id,{source:'GUEST',subjectType:'GUEST_CASE',status:'WAITING_VERIFICATION'}));
  expect(project(rows,[open,resolved]).map(r=>r.id)).toEqual([open.id]);
  expect(guestCareQueueTreatment(resolved,rows)).toMatchObject({treatment:'NEEDS_OBLIGATION_REVIEW'});
  expect(resolved.status).toBe('RESOLVED');expect(rows[1].status).toBe('WAITING_VERIFICATION');
 });
 it.each([{blockedUnitIds:['SYNTHETIC-BED']},{containment:true},{guestOutcome:'NOT_RECOVERED'},{followUpStatus:'DUE'},{noShow:{paymentOutcome:'APPROVED_CHARGE_FAILED'}},{noShow:{inventoryOutcome:'HELD'}}])('retains protected obligations despite RESOLVED source: %j',extra=>{
  const c=source('SYNTHETIC-PROTECTED','RESOLVED',extra as Partial<GuestCase>),r=row(c.id,{source:'GUEST',subjectType:'GUEST_CASE'});
  expect(project([r],[c])).toEqual([r]);
 });
 it('does not revive terminal, quarantined, unbound or absent-source history',()=>{
  const base=row('SYNTHETIC');
  for(const status of ['VERIFIED','CANCELLED','SUPERSEDED'] as const)expect(project([{...base,status}])).toEqual([]);
  expect(project([{...base,policy:{...base.policy,source:'LEGACY_UNBOUND'}}])).toEqual([]);
  expect(project([{...base,policy:{...base.policy,creationIssue:{code:'UNRESOLVED_CREATION_TIMESTAMP',status:'UNRESOLVED',sourceRef:base.sourceRef,rawCreation:'03:27 AM'}}}])).toEqual([]);
  expect(project([{...base,source:'GUEST',subjectType:'GUEST_CASE'}])).toEqual([]);
 });
 it('uses source coverage for dated snapshots, retaining current pre-07:00 demand',()=>{
  const pms=row('SYNTHETIC-PMS',{source:'CLOUDBEDS'});
  expect(project([pms],[],[pms.sourceRef])).toEqual([pms]);expect(project([pms])).toEqual([]);
  const current=row('current',{source:'SYSTEM',sourceRef:'guest-data-completeness:2026-09-08'}),old=row('old',{source:'SYSTEM',sourceRef:'guest-data-completeness:2026-09-07'});
  expect(project([current,old])).toEqual([current]);expect(project([row('operating-rule:stayover',{source:'SYSTEM'})])).toHaveLength(1);
 });
 it('requires current authoritative birthday coverage without clearing old preparation history',()=>{
  const old=row('old',{source:'GUEST',subjectType:'RESERVATION',sourceRef:'birthday-preparation:old'}),current=row('current',{source:'GUEST',subjectType:'RESERVATION',sourceRef:'birthday-preparation:current'});
  const before=JSON.stringify([old,current]);
  expect(currentRequirementProjection([old,current],'DEVELOPMENT','2026-09-08',new Set(),[],new Set([current.sourceRef]))).toEqual([current]);
  expect(JSON.stringify([old,current])).toBe(before);
 });
 it('reconstructs the 23 excluded shapes without promoting the 12 noncurrent/review shapes',()=>{
  const cases=Array.from({length:15},(_,i)=>source(`SYNTHETIC-CASE-${i}`,i<9?'OPEN':'RESOLVED'));
  const rows=cases.map(c=>row(c.id,{source:'GUEST',subjectType:'GUEST_CASE',status:'WAITING_VERIFICATION'}));
  for(let day=2;day<=8;day++)rows.push(row(`day-${day}`,{source:'SYSTEM',sourceRef:`guest-data-completeness:2026-09-0${day}`}));
  rows.push(row('operating-rule:stayover',{source:'SYSTEM'}));
  const before=JSON.stringify(rows),result=project(rows,cases);
  expect(rows).toHaveLength(23);expect(result).toHaveLength(11);
  for(let i=0;i<5;i++)expect(project(rows,cases)).toEqual(result);
  expect(new Set(result.map(r=>r.id)).size).toBe(11);expect(JSON.stringify(rows)).toBe(before);
 });
 it('keeps escalation observational for the restored work',()=>{
  const q=controlQueueFromRequirements(project([row('SYNTHETIC-LATE')]),{operatingMode:'DEVELOPMENT',asOf:'2026-09-08T16:00:00Z'});
  expect(q.counts.observedEscalated).toBe(1);expect(q.counts.escalated).toBe(0);
  expect(q.items[0].management).toMatchObject({level:'NONE',required:false,notify:[]});
 });
});
