import {describe,it,expect} from 'vitest';
import {executionPlanError,measureActual,measureVariance,unresolvedDependencies} from '@/domain/event-execution-plan';
import {sharedToolsDenial} from '@/server/shared-tools-authorization';
import {deriveWave2Consequences} from '@/domain/wave2';
import type {EventPlan} from '@/domain/tools';
import type {AccessProfile} from '@/config/access/permissions';
const plan:EventPlan={id:'plan',eventId:'event',status:'DRAFT',intention:'Social',guestPromise:'Welcome',dependencies:[],contingencies:[],closeConditions:[],contentCapture:[],notes:'',departmentWork:[{id:'supplier',department:'Operations',task:'Confirm supplier',owner:'Synthetic Ops',status:'OPEN',phase:'BEFORE'},{id:'promotion',department:'Marketing',task:'Promote confirmed performance',status:'OPEN',phase:'BEFORE',dependencyIds:['supplier']}]};
describe('one canonical event execution plan',()=>{
 it('projects explicit action dates and Operations ownership into the existing calendar view',()=>{
  const rows=deriveWave2Consequences({events:[{id:'event',title:'Synthetic',type:'EVENT',date:'2026-09-20',start:'19:00',end:'23:00',location:'Synthetic',owner:'Lead',status:'PUBLISHED',guestFacing:false}],eventPlans:[{...plan,departmentWork:[{...plan.departmentWork![0],scheduledAt:'2026-09-21T10:00'}]}],marketingItems:[],standards:[],today:'2026-09-20'});
  expect(rows.find(r=>r.kind==='DEPARTMENT_WORK')).toMatchObject({department:'Operations',dueDate:'2026-09-21',status:'UPCOMING'});
 });
 it('rejects duplicated measure identities and unsupported metric sources',()=>{
  const measure={id:'m',name:'Observation',unit:'',explanation:''};
  expect(executionPlanError({...plan,successMeasures:[measure,measure]})).toMatch(/unique IDs/);
  expect(executionPlanError({...plan,successMeasures:[{...measure,metric:'invented' as never}]})).toMatch(/source/);
 });
 it('accepts legacy rows without inventing phase, timing or completion',()=>{expect(executionPlanError({...plan,departmentWork:[{id:'old',department:'Bar',task:'Close',status:'OPEN',daysBefore:0}]})).toBeNull()});
 it('requires context for a newly blocked action while preserving unchanged historical rows',()=>{const blocked={...plan,departmentWork:[{...plan.departmentWork![0],status:'BLOCKED' as const}]};expect(executionPlanError(blocked,plan)).toMatch(/require a reason/);const explained={...blocked,departmentWork:[{...blocked.departmentWork![0],blockedReason:'Supplier has not arrived'}]};expect(executionPlanError(explained,plan)).toBeNull();expect(executionPlanError({...blocked,notes:'Historical debrief edit'},blocked)).toBeNull()});
 it('shows unfinished dependency even if its dependent action is marked done',()=>{expect(unresolvedDependencies({...plan.departmentWork![1],status:'DONE'},plan.departmentWork!)).toEqual(['supplier']);expect(unresolvedDependencies(plan.departmentWork![1],plan.departmentWork!.map(r=>({...r,status:'DONE'})))).toEqual([])});
 it('rejects missing, self and cyclic dependencies',()=>{for(const dependencyIds of [['missing'],['supplier'],['promotion']])expect(executionPlanError({...plan,departmentWork:[{...plan.departmentWork![0],dependencyIds},plan.departmentWork![1]]})).toMatch(/Dependencies/)});
 it('rejects duplicate IDs and blank outcomes',()=>{expect(executionPlanError({...plan,departmentWork:[plan.departmentWork![0],plan.departmentWork![0]]})).toMatch(/unique/);expect(executionPlanError({...plan,departmentWork:[{...plan.departmentWork![0],task:' '}]})).toMatch(/outcome/)});
 it('uses occurrence financial/participation facts, retaining unknown and zero distinctly',()=>{const m={id:'m',name:'Revenue',unit:'MXN',metric:'eventRevenue' as const,actual:999,explanation:''};expect(measureActual(m,{})).toBeUndefined();expect(measureActual(m,{eventRevenue:0})).toBe(0);expect(measureActual({...m,metric:'averageGuestSpend'},{eventRevenue:100,participants:0})).toBeUndefined();expect(measureActual({...m,metric:'participationRate'},{participants:25,guestsInHouse:100})).toBe(25);expect(measureVariance(100,undefined)).toBeNull();expect(measureVariance(100,0)).toBe(-100)});
 it('requires event edit and publish authority and validates dependency graph server-side',()=>{const actor={id:'s',displayName:'Synthetic',userCode:'99'},profile:AccessProfile={id:'s',label:'Synthetic',mode:'USER',properties:['8335835769864192'],permissions:['EVENT_EDIT']};const before={eventPlans:[]};expect(sharedToolsDenial(before,{eventPlans:[plan]},profile,actor)).toBeNull();expect(sharedToolsDenial(before,{eventPlans:[plan]},{...profile,permissions:[]},actor)).toMatch(/EVENT_EDIT/);expect(sharedToolsDenial(before,{eventPlans:[{...plan,status:'PUBLISHED'}]},profile,actor)).toMatch(/EVENT_PUBLISH/);expect(sharedToolsDenial(before,{eventPlans:[{...plan,departmentWork:[{...plan.departmentWork![0],dependencyIds:['missing']}]}]},profile,actor)).toMatch(/Dependencies/)});
});
