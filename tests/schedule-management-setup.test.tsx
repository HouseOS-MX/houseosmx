import {afterEach,it,expect,vi} from 'vitest';
import {act,create} from 'react-test-renderer';
import {ScheduleResponsibilitySetup} from '@/components/ScheduleResponsibilitySetup';
import {saveResponsibilityDefinition} from '@/domain/schedule-responsibility-definitions';
import {ensureOperatingWeek} from '@/domain/schedule-responsibilities';
const mock=vi.hoisted(()=>({state:{people:[],scheduleResponsibilityDefinitions:[],scheduleTemplateWeeks:[],scheduleAssignments:[],schedulePublications:{}} as any,saveResponsibilityDefinition:vi.fn(async(_input:unknown,_developmentAmendments?:boolean)=>{}),applyRecurringStaffing:vi.fn(async(_command:unknown)=>{})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>mock}));
afterEach(()=>{mock.state={people:[],scheduleResponsibilityDefinitions:[],scheduleTemplateWeeks:[],scheduleAssignments:[],schedulePublications:{}};vi.useRealTimers();vi.clearAllMocks();});
const props={department:'Management' as const,weekStart:'2026-11-09',today:'2026-11-11',canManage:true,canOneDay:true,canEditOneDay:true,canRemoveOneDay:true,writable:true,onSaved:vi.fn()};
it('actual setup caller exposes current-week DEVELOPMENT and saves distinct recurring Monday/Thursday hours without a fabricated person',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;vi.useFakeTimers({toFake:['Date']});vi.setSystemTime('2026-11-11T16:00:00Z');let tree:any;await act(async()=>{tree=create(<ScheduleResponsibilitySetup {...props} developmentAmendments/>);});
 await act(async()=>{tree.root.findAllByType('button').find((b:any)=>b.children.join('')==='+ Add responsibility').props.onClick();});
 const input=(name:string)=>tree.root.findAllByType('input').find((i:any)=>i.props['aria-label']===name);expect(input('Responsibility effective from').props.min).toBe('2026-11-09');
 for(const [label,value] of [['Responsibility name','House responsible'],['Responsibility start','12:00'],['Responsibility end','20:00']])await act(async()=>{input(label).props.onChange({target:{value}});});
 for(const day of ['Tue','Sun'])await act(async()=>{const label=tree.root.findAllByType('label').find((l:any)=>l.children.some((c:any)=>c===day));label.findByType('input').props.onChange({target:{checked:false}});});
 for(const day of ['Mon','Thu'])for(const [part,value] of [['start','11:00'],['end','19:00']])await act(async()=>{input(day+' recurring '+part).props.onChange({target:{value}});});
 await act(async()=>{tree.root.findByType('form').props.onSubmit({preventDefault(){}});});
 expect(mock.saveResponsibilityDefinition).toHaveBeenCalledWith(expect.objectContaining({department:'Management',effectiveFrom:'2026-11-09',weekdays:[1,3,4,5,6],weekdayHours:{1:{start:'11:00',end:'19:00'},4:{start:'11:00',end:'19:00'}}}),true);expect(mock.saveResponsibilityDefinition.mock.calls[0][0]).not.toHaveProperty('personId');expect(props.onSaved).toHaveBeenCalled();await act(async()=>{tree.unmount();});
});
it('keeps the normal future Monday minimum when DEVELOPMENT capability is absent',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;vi.useFakeTimers({toFake:['Date']});vi.setSystemTime('2026-11-11T16:00:00Z');let tree:any;await act(async()=>{tree=create(<ScheduleResponsibilitySetup {...props}/>);});await act(async()=>{tree.root.findAllByType('button').find((b:any)=>b.children.join('')==='+ Add responsibility').props.onClick();});const field=tree.root.findAllByType('input').find((i:any)=>i.props['aria-label']==='Responsibility effective from');expect(field.props.min).toBe('2026-11-16');expect(field.props.value).toBe('2026-11-16');await act(async()=>{tree.unmount();});
});
it('requires a selected-week review and applies the exact preview binding without any read-triggered save',async()=>{
 (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;vi.useFakeTimers({toFake:['Date']});vi.setSystemTime('2026-11-11T16:00:00Z');mock.state.people=[{id:'SYN-TANYA',name:'Synthetic Management',active:true,functions:['Management']}];mock.state=saveResponsibilityDefinition(ensureOperatingWeek(mock.state,'2026-11-09'),{department:'Management',name:'House responsible',start:'12:00',end:'20:00',weekdays:[1,3,4,5,6],weekdayHours:{1:{start:'11:00',end:'19:00'},4:{start:'11:00',end:'19:00'}},recurringPersonId:'SYN-TANYA',effectiveFrom:'2026-11-09',oneDay:false,active:true},()=> 'RSP-SYN-HOUSE',true);
 let tree:any;await act(async()=>{tree=create(<ScheduleResponsibilitySetup {...props} developmentAmendments canApplyRecurring/>);});expect(mock.applyRecurringStaffing).not.toHaveBeenCalled();await act(async()=>{tree.root.findAllByType('button').find((b:any)=>b.children.join('').startsWith('Review repeating staffing')).props.onClick();});expect(JSON.stringify(tree.toJSON())).toContain('2026-11-09');expect(mock.applyRecurringStaffing).not.toHaveBeenCalled();await act(async()=>{tree.root.findAllByType('button').find((b:any)=>b.children.join('')==='Apply to this week').props.onClick();});expect(mock.applyRecurringStaffing).toHaveBeenCalledWith(expect.objectContaining({week:'2026-11-09',responsibilityId:'RSP-SYN-HOUSE',expectedDefinition:expect.objectContaining({recurringPersonId:'SYN-TANYA',revision:1})}));await act(async()=>{tree.unmount();});
});
