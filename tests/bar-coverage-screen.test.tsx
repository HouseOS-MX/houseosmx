import React,{createElement} from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import SchedulePage from '@/app/tools/schedule/page';
import {saveResponsibilityDefinition} from '@/domain/schedule-responsibility-definitions';
const m=vi.hoisted(()=>({definitions:[] as any[],weeks:[] as any[],permissions:'ALL' as string|string[],save:vi.fn(),assign:vi.fn(),publish:vi.fn()}));
vi.mock('@/components/ToolsNav',()=>({ToolsNav:()=>null}));
vi.mock('@/components/Primitives',()=>({PageHeader:()=>null}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:{permissions:m.permissions,properties:['8335835769864192']},user:{id:'fixture-editor',displayName:'Fixture editor'}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{scheduleResponsibilityDefinitions:m.definitions,scheduleAssignments:[],schedulePublications:{},scheduleTemplateWeeks:m.weeks,people:[]},sync:{revision:1,status:'SYNCED'},saveResponsibilityDefinition:m.save,assignResponsibility:m.assign,setScheduleWeekStatus:m.publish})}));
let view:ReactTestRenderer;
const text=(node:any):string=>typeof node==='string'?node:(node?.children??[]).map(text).join('');
const click=async(label:string)=>act(async()=>view.root.findAllByType('button').find(node=>text(node)===label)!.props.onClick());
beforeEach(async()=>{m.definitions=[];m.weeks=[];m.permissions='ALL';m.save.mockReset();m.assign.mockReset();m.publish.mockReset();vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',vi.fn(async()=>Response.json({events:[]})));vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-02T18:00:00Z'));await act(async()=>{view=create(createElement(SchedulePage))});});
afterEach(async()=>{await act(async()=>view.unmount());vi.useRealTimers();vi.unstubAllGlobals();});
it('offers a dated shift for each unconfigured Bar cell without inventing hours or editing the recurring pattern',async()=>{
 await click('Bar');expect(text(view.root)).toContain('Bar opening coverage');expect(text(view.root)).toContain('Bar volunteer coverage');
 for(const name of ['Bar opening coverage','Bar volunteer coverage']){
  expect(view.root.findAllByProps({'data-responsibility':name})).toHaveLength(7);
  for(const [index,cell] of view.root.findAllByProps({'data-responsibility':name}).entries()){
   const buttons=cell.findAllByType('button');
   expect(buttons).toHaveLength(1);
   expect(buttons[0].props['aria-label']).toBe('Add shift '+name+' 2026-11-0'+(index+2));
   expect(buttons[0].props.disabled).toBe(false);
  }
 }
 await click('+ Add shift');
 const form=view.root.findByType('form');
 expect(form.props['aria-label']).toBe('Add shift Bar opening coverage 2026-11-02');
 expect(form.findAllByType('input').map(input=>input.props.value)).toEqual(['','']);
 expect(form.findByProps({type:'submit'}).props.disabled).toBe(true);
 await click('Cancel');
 expect(text(view.root)).not.toContain('00:00');expect(m.save).not.toHaveBeenCalled();expect(m.assign).not.toHaveBeenCalled();
 await act(async()=>{view.unmount();view=create(createElement(SchedulePage))});await click('Bar');expect(text(view.root)).toContain('Bar opening coverage');expect(text(view.root)).toContain('Hours not set');
 await click('← Previous');expect(text(view.root)).not.toContain('Bar opening coverage');
});
it('keeps all unconfigured Bar cells read-only without scheduling authority',async()=>{
 m.permissions=['TOOLS_SCHEDULE'];
 await act(async()=>{view.unmount();view=create(createElement(SchedulePage))});await click('Bar');
 for(const name of ['Bar opening coverage','Bar volunteer coverage']){
  const cells=view.root.findAllByProps({'data-responsibility':name});
  expect(cells).toHaveLength(7);
  for(const cell of cells){expect(text(cell)).toContain('Hours not set');expect(cell.findAllByType('button')).toHaveLength(0);}
 }
 expect(m.save).not.toHaveBeenCalled();expect(m.assign).not.toHaveBeenCalled();
});
it('starts configuration with blank hours, no selected days and no automatic November 9 activation',async()=>{
 await click('Bar');await click('Set days and hours · Bar opening coverage');
 for(const label of ['Responsibility start','Responsibility end','Responsibility effective from'])expect(view.root.findByProps({'aria-label':label}).props.value).toBe('');
 expect(view.root.findAllByType('input').filter(n=>n.props.type==='checkbox').every(n=>n.props.checked===false)).toBe(true);
 expect(view.root.findByProps({'aria-label':'Responsibility effective from'}).props.min).toBe('2026-11-09');expect(m.save).not.toHaveBeenCalled();
});
it('saves valid chosen days/hours via the existing canonical workflow and survives fresh authorized readback',async()=>{
 await click('Bar');await click('Set days and hours · Bar opening coverage');
 for(const [label,value] of [['Responsibility start','10:00'],['Responsibility end','16:00'],['Responsibility effective from','2026-11-09']])await act(async()=>view.root.findByProps({'aria-label':label}).props.onChange({target:{value}}));
 const monday=view.root.findAllByType('input').find(n=>n.props.type==='checkbox')!;await act(async()=>monday.props.onChange({target:{checked:true}}));
 m.save.mockImplementation(async input=>{const next=saveResponsibilityDefinition({scheduleAssignments:[],schedulePublications:{},scheduleTemplateWeeks:m.weeks,scheduleResponsibilityDefinitions:m.definitions} as any,input,()=>{throw Error('ID must remain stable')});m.definitions=JSON.parse(JSON.stringify(next.scheduleResponsibilityDefinitions));m.weeks=next.scheduleTemplateWeeks??[];});
 await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));
 expect(m.save).toHaveBeenCalledWith(expect.objectContaining({responsibilityId:'RSP-BAR-OPENING-COVERAGE',expectedRevision:1,weekdays:[1],effectiveFrom:'2026-11-09'}));
 expect(text(view.root)).toContain('Bar opening coverage saved · from 2026-11-09');expect(view.root.findAllByProps({'aria-label':'Assign Bar opening coverage 2026-11-09'})).toHaveLength(1);
 m.permissions=['TOOLS_SCHEDULE'];await act(async()=>{view.unmount();view=create(createElement(SchedulePage))});await click('Next →');await click('Bar');
 expect(text(view.root)).toContain('10:00–16:00');expect(text(view.root)).toContain('Bar volunteer coverage');
 expect(view.root.findByProps({'aria-label':'Assign Bar opening coverage 2026-11-09'}).props.disabled).toBe(true);
 expect(view.root.findAllByType('button').some(node=>text(node).startsWith('Set days and hours'))).toBe(false);
});
it('retains entered fields and clear failure feedback when canonical save fails',async()=>{
 await click('Bar');await click('Set days and hours · Bar volunteer coverage');m.save.mockRejectedValueOnce(Error('Choose valid active weekdays.'));
 await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));
 expect(view.root.findByType('form')).toBeTruthy();expect(view.root.findByProps({'aria-label':'Responsibility name'}).props.value).toBe('Bar volunteer coverage');
 expect(text(view.root)).toContain('Not saved · Choose valid active weekdays.');expect(m.assign).not.toHaveBeenCalled();expect(m.publish).not.toHaveBeenCalled();
});
