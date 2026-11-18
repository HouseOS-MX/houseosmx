import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {MaintenanceSteps} from '@/components/MaintenanceSteps';
import type {MaintenanceTicket,RosterPerson} from '@/domain/tools';
import type {AccessProfile} from '@/config/access/permissions';
import type {MaintenanceStepCommand} from '@/domain/maintenance-steps';
const ticket={id:'synthetic',title:'Synthetic repair',status:'ASSIGNED',evidence:[]} as unknown as MaintenanceTicket;
const people=[{id:'buyer',name:'Synthetic Buyer',active:true}] as RosterPerson[];
const profile={permissions:'ALL',properties:['8335835769864192']} as AccessProfile;
let view:ReactTestRenderer;const save=vi.fn(),refresh=vi.fn();
const render=(patch:Partial<React.ComponentProps<typeof MaintenanceSteps>>={})=><MaintenanceSteps ticket={ticket} people={people} profile={profile} personId="buyer" available onSave={save} onRefresh={refresh} {...patch}/>;
const text=()=>JSON.stringify(view.toJSON());
const button=(name:string)=>view.root.findAllByType('button').find(b=>b.children.join('')===name)!;
const label=(name:string)=>view.root.findAllByType('label').find(l=>l.children[0]===name)!;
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
