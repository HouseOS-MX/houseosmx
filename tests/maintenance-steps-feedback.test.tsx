import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {startTestDraftSession} from './helpers/staff-draft-session';
import {MaintenanceSteps} from '@/components/MaintenanceSteps';
import type {MaintenanceTicket,RosterPerson} from '@/domain/tools';
import type {AccessProfile} from '@/config/access/permissions';
import type {MaintenanceStep,MaintenanceStepCommand,MaintenanceWorkSteps} from '@/domain/maintenance-steps';
const ticket={id:'synthetic',title:'Synthetic repair',status:'ASSIGNED',evidence:[]} as unknown as MaintenanceTicket;
const people=[{id:'buyer',name:'Synthetic Buyer',active:true}] as RosterPerson[];
const profile={permissions:'ALL',properties:['8335835769864192']} as AccessProfile;
let view:ReactTestRenderer;const save=vi.fn(),refresh=vi.fn();
const render=(patch:Partial<React.ComponentProps<typeof MaintenanceSteps>>={})=><MaintenanceSteps ticket={ticket} people={people} profile={profile} personId="buyer" available onSave={save} onRefresh={refresh} {...patch}/>;
const text=()=>JSON.stringify(view.toJSON());
const button=(name:string)=>view.root.findAllByType('button').find(b=>b.children.join('')===name)!;
const label=(name:string)=>view.root.findAllByType('label').find(l=>l.children[0]===name)!;
const step=(id='one',personId='buyer'):MaintenanceStep=>({id,action:'Obtain approved part',personId,personName:personId==='buyer'?'Synthetic Buyer':'Synthetic Repairer',status:'PENDING'});
const work=(steps:MaintenanceStep[],revision=steps.length):MaintenanceWorkSteps=>({revision,steps,history:Array.from({length:revision},(_,i)=>({id:'seed-'+i,fingerprint:'synthetic',at:'2026-11-17T18:00:00Z',actorUserId:'synthetic-coordinator',actorName:'Synthetic Coordinator',type:'ADD',stepId:steps[0]?.id??'one',before:null,after:steps[0]??step()}))});
beforeEach(async()=>{vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);save.mockReset();refresh.mockReset();refresh.mockResolvedValue(undefined);await act(async()=>{view=create(render())});});
afterEach(async()=>{await act(async()=>view.unmount());vi.unstubAllGlobals()});
const draft=async()=>{await act(async()=>button('Add repair step').props.onClick());await act(async()=>{label('Action').findByType('input').props.onChange({target:{value:'Obtain approved part'}});});await act(async()=>label('Step owner').findByType('select').props.onChange({target:{value:'buyer'}}));};
it('shows persisted feedback only after confirmation and suppresses repeated clicks while saving',async()=>{
 await draft();let finish!:(v:unknown)=>void;save.mockReturnValue(new Promise(r=>finish=r));const submit=view.root.findByType('form').props.onSubmit;
 await act(async()=>{submit({preventDefault(){}});submit({preventDefault(){}})});expect(save).toHaveBeenCalledOnce();expect(text()).toContain('Saving repair step');expect(text()).not.toContain('Step saved.');
 await act(async()=>finish({ok:true}));expect(text()).toContain('Step saved.');expect(view.root.findAllByType('form')).toHaveLength(0);
});
it('retains draft values on rejection and refresh instead of discarding unsaved work',async()=>{
 await draft();save.mockResolvedValue({ok:false,error:'Steps changed; review again'});await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));expect(label('Action').findByType('input').props.value).toBe('Obtain approved part');expect(text()).toContain('Steps changed');
 await act(async()=>button('Refresh saved steps').props.onClick());expect(refresh).toHaveBeenCalledOnce();expect(label('Step owner').findByType('select').props.value).toBe('buyer');
 await act(async()=>view.update(render({ticket:{...ticket,workSteps:{revision:1,steps:[],history:[]}}})));expect(label('Action').findByType('input').props.value).toBe('Obtain approved part');expect(save.mock.calls[0][0].expectedRevision).toBe(0);
});
it('recovers the actual stale editor after explicit canonical review instead of resubmitting revision zero forever',async()=>{
 let canonical={...ticket,workSteps:work([step()])};const submitted:MaintenanceStepCommand[]=[];
 save.mockImplementation(async(command:MaintenanceStepCommand)=>{submitted.push(command);return command.expectedRevision===canonical.workSteps.revision?{ok:true}:{ok:false,error:'Repair steps changed. Refresh and review.'};});
 refresh.mockImplementation(async()=>view.update(render({ticket:canonical})));
 await draft();await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));expect(submitted.map(c=>c.expectedRevision)).toEqual([0]);expect(button('Save step').props.disabled).toBe(true);
 await act(async()=>button('Refresh saved steps').props.onClick());expect(label('Action').findByType('input').props.value).toBe('Obtain approved part');expect(label('Step owner').findByType('select').props.value).toBe('buyer');
 expect(submitted).toHaveLength(1);await act(async()=>button('Use reviewed saved version').props.onClick());expect(submitted).toHaveLength(1);
 await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));expect(submitted.map(c=>c.expectedRevision)).toEqual([0,1]);expect(submitted[1].operationId).not.toBe(submitted[0].operationId);expect(submitted[1]).toMatchObject({action:'Obtain approved part',personId:'buyer',type:'ADD'});expect(text()).toContain('Step saved.');
});
it('preserves both an unsaved editor and worker note while reviewing a rejected completion, without accepting new steps',async()=>{
 const initial={...ticket,workSteps:work([step()])},canonical={...ticket,workSteps:work([step(),step('two','repairer')])};const submitted:MaintenanceStepCommand[]=[];
 await act(async()=>view.update(render({ticket:initial})));
 await draft();await act(async()=>label('Progress note / reason').findByType('input').props.onChange({target:{value:'Purchased part, not yet independently verified'}}));
 save.mockImplementation(async(command:MaintenanceStepCommand)=>{submitted.push(command);return command.expectedRevision===canonical.workSteps.revision?{ok:true}:{ok:false,error:'Steps changed'};});refresh.mockImplementation(async()=>view.update(render({ticket:canonical})));
 await act(async()=>button('Complete step & hand over').props.onClick());await act(async()=>button('Refresh saved steps').props.onClick());
 expect(label('Action').findByType('input').props.value).toBe('Obtain approved part');expect(label('Progress note / reason').findByType('input').props.value).toBe('Purchased part, not yet independently verified');
 await act(async()=>button('Use reviewed saved version').props.onClick());expect(submitted).toHaveLength(1);expect(label('Progress note / reason').findByType('input').props.value).toBe('Purchased part, not yet independently verified');expect(text()).toContain('waiting for previous step');
 await act(async()=>button('Complete step & hand over').props.onClick());expect(submitted.map(c=>c.expectedRevision)).toEqual([1,2]);expect(submitted[1]).toMatchObject({stepId:'one',note:'Purchased part, not yet independently verified'});expect(label('Action').findByType('input').props.value).toBe('Obtain approved part');
});
it('keeps a withdrawn owner’s note visible and refuses to rebase it onto another person',async()=>{
 const initial={...ticket,workSteps:work([step()])},canonical={...ticket,workSteps:work([step('one','repairer')],2)};
 await act(async()=>view.update(render({ticket:initial})));await act(async()=>label('Progress note / reason').findByType('input').props.onChange({target:{value:'My unsaved work note'}}));save.mockResolvedValue({ok:false,error:'Owner changed'});refresh.mockImplementation(async()=>view.update(render({ticket:canonical})));
 await act(async()=>button('Complete step & hand over').props.onClick());await act(async()=>button('Refresh saved steps').props.onClick());await act(async()=>button('Use reviewed saved version').props.onClick());
 expect(save).toHaveBeenCalledOnce();expect(text()).toContain('My unsaved work note');expect(text()).toContain('Your unsaved note');expect(text()).toContain('owner, access or preceding work changed');
});
it('cannot prepare a rejected draft without a successful refresh or after assignment access is withdrawn',async()=>{
 await draft();save.mockResolvedValue({ok:false,error:'Steps changed'});await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));refresh.mockRejectedValueOnce(Error('Saved source unavailable'));
 await act(async()=>button('Refresh saved steps').props.onClick());expect(button('Use reviewed saved version').props.disabled).toBe(true);await act(async()=>button('Use reviewed saved version').props.onClick());expect(save).toHaveBeenCalledOnce();
 refresh.mockImplementation(async()=>view.update(render({ticket:{...ticket,workSteps:work([step()])},profile:{...profile,permissions:['MAINTENANCE_VIEW']}})));
 await act(async()=>button('Refresh saved steps').props.onClick());await act(async()=>button('Use reviewed saved version').props.onClick());expect(save).toHaveBeenCalledOnce();expect(text()).toContain('Assignment access or the editor changed');expect(label('Action').findByType('input').props.value).toBe('Obtain approved part');
});
it('never rebases or changes the immutable uncertain request when canonical steps arrive during refresh',async()=>{
 await draft();save.mockResolvedValueOnce({ok:false,error:'Receipt unknown',uncertain:true}).mockResolvedValueOnce({ok:true});await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));const original=structuredClone(save.mock.calls[0][0]);
 refresh.mockImplementation(async()=>view.update(render({ticket:{...ticket,workSteps:work([step()])}})));await act(async()=>button('Refresh saved steps').props.onClick());expect(button('Use reviewed saved version')).toBeUndefined();expect(button('Save step').props.disabled).toBe(true);expect(label('Action').findByType('input').props.disabled).toBe(true);
 await act(async()=>button('Check / retry same action').props.onClick());expect(save.mock.calls[1][0]).toEqual(original);expect(save.mock.calls[1][0].expectedRevision).toBe(0);expect(save.mock.calls[1][0].operationId).toBe(original.operationId);
});
it('starting a step does not erase its unsaved completion note',async()=>{await act(async()=>view.update(render({ticket:{...ticket,workSteps:work([step()])}})));await act(async()=>label('Progress note / reason').findByType('input').props.onChange({target:{value:'Work note kept while starting'}}));save.mockResolvedValue({ok:true});await act(async()=>button('Start step').props.onClick());expect(label('Progress note / reason').findByType('input').props.value).toBe('Work note kept while starting');});
it('preserves an EDIT action, owner and reason through explicit conflict review, keeping the original step ID',async()=>{
 await act(async()=>view.update(render({ticket:{...ticket,workSteps:work([step()])}})));await act(async()=>button('Change action / owner').props.onClick());
 await act(async()=>label('Action').findByType('input').props.onChange({target:{value:'Collect the corrected approved part'}}));await act(async()=>label('Reason for change').findByType('input').props.onChange({target:{value:'Corrected specification, same named owner'}}));
 const submitted:MaintenanceStepCommand[]=[];save.mockImplementation(async(command:MaintenanceStepCommand)=>{submitted.push(command);return command.expectedRevision===2?{ok:true}:{ok:false,error:'Steps changed'};});refresh.mockImplementation(async()=>view.update(render({ticket:{...ticket,workSteps:work([step(),step('two','repairer')])}})));
 await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));await act(async()=>button('Refresh saved steps').props.onClick());await act(async()=>button('Use reviewed saved version').props.onClick());
 expect(label('Action').findByType('input').props.value).toBe('Collect the corrected approved part');expect(label('Step owner').findByType('select').props.value).toBe('buyer');expect(label('Reason for change').findByType('input').props.value).toBe('Corrected specification, same named owner');
 await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));expect(submitted.map(c=>c.expectedRevision)).toEqual([1,2]);expect(submitted[1]).toMatchObject({type:'EDIT',stepId:'one',personId:'buyer',note:'Corrected specification, same named owner'});
});
it('keeps the unsaved draft visible if the repair is submitted by someone else before refresh',async()=>{await draft();save.mockResolvedValue({ok:false,error:'Repair was submitted'});await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));refresh.mockImplementation(async()=>view.update(render({ticket:{...ticket,status:'SUBMITTED',workSteps:work([step()])}})));await act(async()=>button('Refresh saved steps').props.onClick());expect(text()).toContain('Your unsaved step draft');expect(text()).toContain('Obtain approved part');expect(button('Use reviewed saved version').props.disabled).toBe(true);expect(save).toHaveBeenCalledOnce();});
it('retries an uncertain response with the exact same operation rather than creating another step',async()=>{
 await draft();save.mockResolvedValueOnce({ok:false,error:'Response unavailable',uncertain:true}).mockResolvedValueOnce({ok:true});await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));const original=save.mock.calls[0][0] as MaintenanceStepCommand;
 await act(async()=>button('Check / retry same action').props.onClick());expect(save.mock.calls[1][0]).toEqual(original);expect(text()).toContain('Step saved.');
});
it('displays clear ordered ownership, blocks future work and separates progress from verification',async()=>{
 const steps={revision:2,history:[],steps:[{id:'one',action:'Obtain approved part',personId:'buyer',personName:'Synthetic Buyer',status:'PENDING' as const},{id:'two',action:'Install part',personId:'repairer',personName:'Synthetic Repairer',status:'PENDING' as const}]};await act(async()=>view.update(render({ticket:{...ticket,workSteps:steps}})));
 expect(text()).toContain('Synthetic Buyer');expect(text()).toContain('waiting for previous step');expect(text()).toContain('not spending approval');expect(view.root.findAllByType('button').filter(b=>b.children.join('').includes('Complete step'))).toHaveLength(1);
 await act(async()=>view.update(render({profile:{...profile,permissions:['MAINTENANCE_VIEW']}})));expect(text()).not.toContain('Add repair step');expect(text()).not.toContain('Complete step &');
 await act(async()=>view.update(render({ticket:{...ticket,status:'SUBMITTED',workSteps:steps}})));expect(text()).toContain('read-only after submission');expect(text()).not.toContain('Add repair step');
});

it('reopens the original action and operation ID after refresh before a save reply',async()=>{
 await act(async()=>startTestDraftSession());
 await draft();save.mockResolvedValueOnce({ok:false,uncertain:true}).mockResolvedValueOnce({ok:true});
 await act(async()=>view.root.findByType('form').props.onSubmit({preventDefault(){}}));
 const sent=save.mock.calls[0][0];await act(async()=>view.unmount());await act(async()=>{view=create(render())});
 expect(label('Action').findByType('input').props.value).toBe('Obtain approved part');
 await act(async()=>button('Check / retry same action').props.onClick());
 expect(save.mock.calls[1][0]).toEqual(sent);expect(text()).toContain('Step saved.');
});
