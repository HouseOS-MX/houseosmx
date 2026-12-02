import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const f=vi.hoisted(()=>({state:null as any,next:null as any,commits:0}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic',role:'Owner'},profile:{permissions:'ALL'}})}));
vi.mock('@/lib/use-cleaning-obstruction-receipts',()=>({useCleaningObstructionReceipts:(state:any)=>({state,acceptReceipt:()=>{}})}));
vi.mock('@/lib/use-shared-state',()=>({useSharedState:()=>({state:f.state,sync:{status:'SYNCED',revision:7},setState:()=>{},acceptCanonical:()=>{},commit:async(updater:(value:any)=>any)=>{f.commits++;f.next=updater(f.state)}})}));
import {HouseRuntimeProvider,useHouseRuntime} from '@/components/HouseRuntime';
import {seedRuntime} from '@/simulator/seed';
import {houseDelta} from '@/domain/house-write';
import {retainedHouseAuditTransport} from '@/server/house-save-transport';
let runtime:ReturnType<typeof useHouseRuntime>,renderer:ReactTestRenderer|undefined;
function Probe(){runtime=useHouseRuntime();return null}
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);f.commits=0;f.next=null;f.state={...structuredClone(seedRuntime),operatingDate:'2026-12-02',simulation:{...seedRuntime.simulation,playing:false},rooms:{'room-2':'DIRTY'},tasks:[{id:'TASK',title:'Synthetic work',status:'OPEN',owner:'Reception',evidence:[]}],standardAudits:[{id:'STANDARD',area:'Synthetic audit',status:'DUE'}],auditTrail:Array.from({length:550},(_,i)=>({id:'OLD-'+i,actor:'Original human',time:'10:00',type:'HISTORY',record:'x'.repeat(1000)}))}});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;vi.unstubAllGlobals()});
const actions={
 audit:()=>runtime.addAudit('SYNTHETIC','New observation'),
 room:()=>runtime.setRoomStatus('room-2','AT_RISK','Synthetic reason'),
 task:()=>runtime.transitionTask('TASK','IN_PROGRESS'),
 evidence:()=>runtime.attachTaskEvidence('TASK','Synthetic evidence'),
 reject:()=>runtime.rejectTask('TASK','Synthetic rework'),
 handover:()=>runtime.submitHandover('Synthetic facts','No exception','Next actor'),
 standard:()=>runtime.runStandardAudit('STANDARD','PASSED','Synthetic check'),
 preflight:()=>runtime.cycleEventPreflight('lead'),
};
it.each(Object.keys(actions) as Array<keyof typeof actions>)('actual %s producer retains every original audit and emits only its new entry',async name=>{
 if(name==='reject')f.state.tasks[0].status='SUBMITTED';const before=structuredClone(f.state);
 await act(async()=>{renderer=create(<HouseRuntimeProvider><Probe/></HouseRuntimeProvider>)});
 await act(async()=>actions[name]());expect(f.commits).toBe(1);expect(f.next.auditTrail).toHaveLength(551);expect(f.next.auditTrail.slice(1)).toEqual(before.auditTrail);
 const delta=houseDelta(before,f.next);expect(delta.collections.auditTrail.removeIds).toEqual([]);expect(delta.collections.auditTrail.upsert).toHaveLength(1);
 const wire=retainedHouseAuditTransport(before,f.next,7,'Synthetic Owner');expect(wire).not.toBeNull();expect(Buffer.byteLength(wire!.body)).toBeLessThan(16000);
 expect(f.next.payments).toEqual(before.payments);expect(f.next.guestCases).toEqual(before.guestCases);
});
