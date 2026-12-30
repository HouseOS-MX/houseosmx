import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import MarketingTool from '@/app/tools/marketing/page';
import type {CalendarEvent,MarketingItem} from '@/domain/tools';
import {marketingComplete,marketingOwnerId,marketingStageAllowed} from '@/domain/marketing-work';
import {deriveWave2Consequences} from '@/domain/wave2';

const fixture=vi.hoisted(()=>({
 query:new URLSearchParams(),
 state:{calendarEvents:[] as CalendarEvent[],marketingItems:[] as MarketingItem[],people:[{id:'p',name:'Demo Lead'}]},
 sync:{status:'SYNCED'},setMarketingStage:vi.fn(),setMarketingPromiseStatus:vi.fn()
}));
vi.mock('next/navigation',()=>({useSearchParams:()=>fixture.query}));
vi.mock('next/link',()=>({default:'a'}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>fixture}));
vi.mock('@/components/ToolsNav',()=>({ToolsNav:()=>null}));
vi.mock('@/components/Primitives',()=>({PageHeader:()=>null}));
const event:CalendarEvent={id:'ev',title:'Demo',type:'EVENT',date:'2026-12-24',start:'17:00',end:'19:00',location:'Hall',
 owner:'Activities',status:'PUBLISHED',guestFacing:false,eventLeadPersonId:'p'};
const task:MarketingItem={id:'a ?+/#',title:'Demo · content capture',due:'Event',eventId:'ev',stage:'BRIEF',channel:'Content library',
 deliverable:'Film opening',status:'DRAFT',owner:'Event lead',promiseStatus:'NONE'};
const campaign:MarketingItem={...task,id:'b',channel:'Campaign',title:'Demo · brief',deliverable:'Announcement',owner:'Marketing'};
const wave=(item:MarketingItem)=>deriveWave2Consequences({events:[event],eventPlans:[],standards:[],marketingItems:[item],today:'2026-12-28'}).find(row=>row.kind==='MARKETING')?.status;
let page:ReactTestRenderer|undefined;
const render=async()=>act(async()=>{page=create(<MarketingTool/>);});
const buttons=(name:string)=>page!.root.findAllByType('button').filter(b=>b.children.join('')===name);
const text=()=>JSON.stringify(page!.toJSON());
beforeEach(()=>{
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 fixture.query=new URLSearchParams('task='+encodeURIComponent(task.id));
 fixture.state.calendarEvents=[event];
 fixture.state.marketingItems=[{...task,id:'duplicate-title',deliverable:'Other task'},task,campaign];
 fixture.setMarketingStage.mockReset();
 fixture.setMarketingPromiseStatus.mockReset();
});
afterEach(async()=>{await act(async()=>{page?.unmount();page=undefined;});vi.unstubAllGlobals();});

it('uses the same completion rules for existing and new deliverables and never treats publication as footage',()=>{
 for(const item of [task,campaign]){
  const capture=item===task;
  for(const stage of ['BRIEF','APPROVED','SCHEDULED','PUBLISHED','CAPTURED','RESULTS'] as const){
   const row={...item,stage};
   const done=stage==='RESULTS'||(capture?stage==='CAPTURED':stage==='PUBLISHED');
   expect(marketingComplete(row)).toBe(done);
   expect(wave(row)).toBe(done?'COMPLETE':'OVERDUE');
  }
  expect(wave({...item,status:'ARCHIVED'})).toBeUndefined();
  expect(marketingOwnerId(item,event)).toBe(capture?'p':null);
 }
 expect(marketingOwnerId(task,{...event,eventLeadPersonId:undefined})).toBeNull();
});
it('addresses one exact task, requires confirmation, and does not present a rejected save as completed',async()=>{
 await render();
 expect(text()).toContain('Demo Lead · Event lead');
 expect(text()).toContain('Film opening');
 expect(text()).not.toContain('Other task');
 await act(async()=>buttons('Complete task')[0].props.onClick());
 expect(fixture.setMarketingStage).not.toHaveBeenCalled();
 fixture.setMarketingStage.mockRejectedValueOnce(Error('Conflict · refresh'));
 await act(async()=>buttons('Confirm completion')[0].props.onClick());
 expect(fixture.setMarketingStage).toHaveBeenCalledWith(task.id,'CAPTURED');
 expect(page!.root.findByProps({role:'alert'}).children).toContain('Conflict · refresh');
 expect(text()).not.toContain('Task completed');
 expect(buttons('Complete task')).toHaveLength(1);
});
it('preserves pending decisions, including an existing RESULTS stage, and does not complete a rejected promise',async()=>{
 const pending={...task,operationalPromise:'Welcome drink',promiseStatus:'PENDING' as const,stage:'RESULTS' as const};
 fixture.state.marketingItems=[pending];
 await render();
 expect(buttons('Complete task')).toHaveLength(0);
 expect(buttons('Operations accepts')).toHaveLength(1);
 expect(marketingComplete(pending)).toBe(false);
 expect(wave(pending)).toBe('OVERDUE');
 expect(wave({...pending,promiseStatus:'REJECTED'})).toBe('BLOCKED');
 expect(marketingStageAllowed(pending,'PUBLISHED')).toBe(false);
 expect(marketingComplete({...pending,promiseStatus:'ACCEPTED'})).toBe(true);
 expect(fixture.setMarketingPromiseStatus).not.toHaveBeenCalled();
});
it('does not open a different card when a link is stale or ambiguous',async()=>{
 fixture.state.marketingItems=[task,{...task},campaign];
 await render();
 expect(text()).toContain('could not be identified');
 expect(page!.root.findAllByType('select')).toHaveLength(0);
});
