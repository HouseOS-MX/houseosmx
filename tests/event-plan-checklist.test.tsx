import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {EventExecutionPlan} from '@/components/EventExecutionPlan';
import type {EventDepartmentWork,EventPlan} from '@/domain/tools';

const actions:EventDepartmentWork[]=[
 {id:'welcome',department:'Activities',phase:'DURING',task:'Welcome guests',owner:'Lead',status:'OPEN',dependencyIds:['lights','doors']},
 {id:'doors',department:'Security',phase:'BEFORE',task:'Open doors',owner:'Pat',status:'BLOCKED',blockedReason:'Waiting for venue'},
 {id:'lights',department:'Operations',phase:'BEFORE',task:'Check lights',owner:'Sam',status:'DONE'},
 {id:'music',department:'Bar',phase:'DURING',task:'Start music',owner:'Taylor',status:'OPEN'},
];
const plan:EventPlan={id:'plan',eventId:'event',status:'DRAFT',intention:'',guestPromise:'',dependencies:[],contingencies:[],contentCapture:[],closeConditions:[],notes:'',departmentWork:actions};
let editor:ReactTestRenderer;
let draft:EventPlan;
function update(next:EventPlan){
 draft=next;
 editor.update(<EventExecutionPlan plan={next} onChange={update}/>);
}
const article=(id:string)=>editor.root.findByProps({'data-review-action':id});
const toggle=(id:string)=>article(id).findAllByType('button').find(button=>button.props['aria-expanded']!==undefined)!;
const options=()=>editor.root.findAllByType('label').filter(label=>label.findAllByType('span').length&&label.findAllByProps({type:'checkbox'}).length);
const filters=()=>editor.root.findByProps({className:'event-plan-filters'}).findAllByType('select');

describe('Master execution plan checklist',()=>{
 beforeEach(async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  draft=plan;
  await act(async()=>{editor=create(<EventExecutionPlan plan={draft} onChange={update}/>);});
 });
 afterEach(async()=>{await act(async()=>editor.unmount());vi.unstubAllGlobals();});

 it('renders a long draft without expanding the cross-product of possible dependencies',()=>{
  const many=Array.from({length:71},(_,i)=>({...actions[3],id:String(i),task:'Action '+i}));
  const html=renderToStaticMarkup(<EventExecutionPlan plan={{...plan,departmentWork:many}} onChange={update}/>);
  expect(html.match(/aria-expanded="false"/g)).toHaveLength(71);
  expect(html.match(/type="checkbox"/g)!.length).toBeLessThan(1000);
  expect(html).not.toContain('Search actions');
 });

 it('shows selected actions and pending warnings while closed, and searches all other departments without dropping links',async()=>{
  await act(async()=>filters()[0].props.onChange({target:{value:'Activities'}}));
  expect(editor.root.findAllByType('article')).toHaveLength(1);
  expect(toggle('welcome').props['aria-expanded']).toBe(false);
  expect(article('welcome').findByProps({role:'status'}).children.join('')).toContain('Dependency not complete: Open doors');
  expect(article('welcome').findAllByType('p').some(p=>p.children.join('').includes('Check lights'))).toBe(true);
  await act(async()=>toggle('welcome').props.onClick());
  expect(options()).toHaveLength(3);
  await act(async()=>editor.root.findByProps({'aria-label':'Search actions'}).props.onChange({target:{value:'TAYLOR'}}));
  expect(options()).toHaveLength(1);
  const check=(checked:boolean)=>act(async()=>options()[0].findByType('input').props.onChange({target:{checked}}));
  await check(true);
  expect(draft.departmentWork![0].dependencyIds).toEqual(['lights','doors','music']);
  await check(false);
  expect(draft.departmentWork).toEqual(actions);
  await act(async()=>toggle('welcome').props.onClick());
  expect(options()).toHaveLength(0);
 });

 it('inserts a fresh action below the selected one and keeps the filters that still match',async()=>{
  await act(async()=>filters()[0].props.onChange({target:{value:'Activities'}}));
  await act(async()=>filters()[1].props.onChange({target:{value:'DURING'}}));
  await act(async()=>article('welcome').findAllByType('button').find(button=>button.children.join('')==='Add another')!.props.onClick());
  const rows=draft.departmentWork!,added=rows[1];
  expect(added).toEqual({id:expect.any(String),task:'',department:'Activities',phase:'DURING',status:'OPEN'});
  expect(rows.filter(row=>row.id!==added.id)).toEqual(actions);
  expect(filters().map(filter=>filter.props.value)).toEqual(['Activities','DURING']);
  await act(async()=>article(added.id).findByProps({'aria-label':'Department'}).props.onChange({target:{value:'Bar'}}));
  expect(filters().map(filter=>filter.props.value)).toEqual(['All','DURING']);
  expect(article(added.id).findByProps({'aria-label':'Department'}).props.value).toBe('Bar');
 });
});
