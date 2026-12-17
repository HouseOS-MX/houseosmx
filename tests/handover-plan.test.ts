import {describe,expect,it} from 'vitest';
import {handoverPlan} from '@/domain/handover-plan';
import {HANDOVER_PROPERTY} from '@/domain/handover-context';
import type {ScheduleAssignment,ToolsState} from '@/domain/tools';

const people=['a','b','c'].map(id=>({id,displayName:'Person '+id,active:true,operational:true,auth:{active:true}}));
const work={propertyId:HANDOVER_PROPERTY,assignedPersonId:'a',ownerFunction:'Reception'};
const clock={date:'2026-12-20',minute:13*60};
function shift(id:string,start:string,end:string,extra:Partial<ScheduleAssignment>={}):ScheduleAssignment{
 return {id:id+start,person:id,personId:id,date:clock.date,function:'Front Desk',position:'Desk',location:'Desk',status:'PUBLISHED',start,end,...extra};
}
const am=shift('a','07:00','14:00'),pm=shift('b','14:00','21:00');
const plan=(...scheduleAssignments:ScheduleAssignment[])=>handoverPlan(work,{scheduleAssignments},people,clock);
describe('Published handover recipients',()=>{
 it('uses the outgoing end time and omits helpers leaving before the boundary',()=>{
  const result=plan(am,pm,shift('c','11:00','14:00'));
  expect(result.kind).toBe('NEXT');expect(result.options.map(x=>x.id)).toEqual(['b']);
 });
 it('handles Sunday overnight into Monday, including after midnight',()=>{
  const state={scheduleAssignments:[shift('a','21:00','07:00'),shift('b','07:00','15:00',{date:'2026-12-21'})]};
  for(const time of [{...clock,minute:23*60},{date:'2026-12-21',minute:180}]){
   expect(handoverPlan(work,state,people,time)).toMatchObject({kind:'NEXT',options:[{id:'b',shift:expect.stringContaining('Dec 21')}]});
  }
  expect(plan(am,shift('b','14:00','02:00')).options[0].shift).toContain('+1 day');
 });
 it('connects evening to Night reception and then morning without including Night coverage',()=>{
  const state={scheduleAssignments:[
   shift('a','14:00','21:00'),
   shift('c','20:00','05:00',{function:'Night',position:'Night coverage · Dec 20'}),
   shift('b','21:00','07:00',{function:'Night',position:'Night reception · Dec 20'}),
   shift('a','07:00','14:00',{date:'2026-12-21'})
  ]};
  const evening={...clock,minute:20*60};
  const morning={date:'2026-12-21',minute:4*60};
  expect(handoverPlan(work,state,people,evening)).toMatchObject({kind:'NEXT',options:[{id:'b'}]});
  expect(handoverPlan({...work,assignedPersonId:undefined},state,people,morning)).toMatchObject({kind:'NEXT',options:[{id:'b'}]});
  expect(handoverPlan({...work,assignedPersonId:'b'},state,people,morning)).toMatchObject({kind:'NEXT',options:[{id:'a'}]});
  expect(handoverPlan({...work,ownerFunction:'Night guard'},state,people,morning)).toMatchObject({kind:'NEXT',options:[{id:'c'}]});
 });
 it('keeps a genuine gap when only the guard is scheduled and Reception is a draft',()=>{
  expect(plan(am,shift('b','14:00','21:00',{function:'Night',position:'Night coverage'}),
   shift('c','14:00','21:00',{function:'Night',position:'Night reception',status:'DRAFT'})).kind).toBe('BLOCKED');
 });
 it('requires an explicit choice on overlaps and limits it to scheduled people',()=>{
  const result=plan(am,pm,pm,shift('c','11:00','16:00'));
  expect(result.kind).toBe('CHOOSE');expect(result.options.map(x=>x.id)).toEqual(['b','c']);
 });
 it('shows gaps and never skips an unlinked person to suggest a later shift',()=>{
  expect(plan(am,shift('b','15:00','21:00')).kind).toBe('GAP');
  expect(plan(am,shift('x','14:00','15:00'),shift('b','15:00','21:00')).kind).toBe('BLOCKED');
  expect(plan(am,{...pm,personId:undefined,person:'Person b'}).kind).toBe('BLOCKED');
  expect(plan(am,{...pm,date:'2026-12-22'}).kind).toBe('BLOCKED');
 });
 it('respects roles, properties, publications, login state and permissions',()=>{
  expect(plan(am,{...pm,status:'DRAFT'},{...pm,function:'Bar'},{...pm,personId:'a'}).options).toEqual([]);
  const state={scheduleAssignments:[am,pm]};
  expect(handoverPlan({...work,propertyId:'other'},state,people,clock).options).toEqual([]);
  expect(handoverPlan(work,state,people,clock,false).options).toEqual([]);
  expect(handoverPlan(work,{...state,schedulePublications:{'2026-12-14':{weekStart:'2026-12-14',status:'DRAFT'}}},people,clock).options).toEqual([]);
  for(const override of [{active:false},{operational:false},{auth:{active:false}},{bindingIssue:'AUTH_NOT_FOUND'}]){
   expect(handoverPlan(work,state,people.map(p=>({...p,...override})),clock).options).toEqual([]);
  }
 });
 it('keeps management work and the four oversight roles plus the House Manager manual',()=>{
  for(const key of ['overall','front-desk','bar','operations','night','house']){
   const state={scheduleAssignments:[am,pm],standingResponsibilityLinks:[{propertyId:HANDOVER_PROPERTY,key,personId:'a'}]} as Partial<ToolsState>;
   const result=handoverPlan(work,state,people,clock);
   expect(result.kind).toBe(key==='night'?'NEXT':'OPS');
   expect(result.options.some(p=>p.id==='a')).toBe(false);
  }
  expect(handoverPlan({...work,ownerFunction:'Management'},{},people,clock).kind).toBe('OPS');
  expect(handoverPlan({...work,ownerFunction:'Other'},{},people,clock).kind).toBe('BLOCKED');
 });
 it('uses the date’s House Manager instead of a fixed name and ignores drafts',()=>{
  const links=[{propertyId:HANDOVER_PROPERTY,key:'house',personId:'a'}] as ToolsState['standingResponsibilityLinks'];
  const cover=shift('b','15:00','23:00',{function:'Management',position:'House responsible'});
  const state={standingResponsibilityLinks:links,scheduleAssignments:[am,pm,cover]};
  expect(handoverPlan(work,state,people,clock).kind).toBe('NEXT');
  expect(handoverPlan({...work,assignedPersonId:'b'},state,people,clock).kind).toBe('OPS');
  expect(handoverPlan(work,{...state,scheduleAssignments:[am,pm,{...cover,status:'DRAFT'}]},people,clock).kind).toBe('OPS');
  expect(handoverPlan({...work,ownerFunction:'Responsible for house'},{},people,clock).kind).toBe('OPS');
 });
});