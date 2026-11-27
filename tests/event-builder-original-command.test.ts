import {afterEach,expect,it,vi} from 'vitest';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {createElement} from 'react';
import {sourceState,sourceEvent} from './fixtures/event-to-activity';
import {builderOriginalCommand,builderSavedRecord,type BuilderPendingSave} from '@/domain/event-builder-save-recovery';
import {toolsWriteBody} from '@/domain/tools-write';
import {useSharedState,type PreparedSharedWrite} from '@/lib/use-shared-state';
import {clearClientSecurity,establishClientSecurity} from '@/lib/client-security-context';
import type {ToolsState} from '@/domain/tools';
const fixture=()=>{const before=sourceState(),plan={...before.eventPlans[0],intention:'Synthetic intended planning'},next={...before,eventPlans:[plan]},pending:BuilderPendingSave={kind:'PLAN',record:plan,event:sourceEvent};return{before,next,pending,command:{body:toolsWriteBody(before,next,19),expectedRevision:19}}};
let renderer:ReactTestRenderer|undefined;
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());renderer=undefined;clearClientSecurity();vi.useRealTimers();vi.unstubAllGlobals()});
it('retains only the exact named original delta and original request revision',()=>{
 const {pending,command}=fixture();expect(builderOriginalCommand(command,pending)).toEqual(command);expect(builderOriginalCommand({...command,expectedRevision:20},pending)).toBeNull();
});
it.each(['unrelated','removal','different-record','initialization'] as const)('never replays a broadened original command: %s',kind=>{
 const {pending,command,before}=fixture(),body=JSON.parse(command.body),collection=body.toolsDelta.collections.eventPlans;
 if(kind==='unrelated')body.toolsDelta.fields.scheduleStatus='PUBLISHED';if(kind==='removal')collection.removeIds=['synthetic-other'];if(kind==='different-record')collection.upsert[0].id='synthetic-other';
 if(kind==='initialization'){expect(builderOriginalCommand({body:JSON.stringify({expectedRevision:0,state:before}),expectedRevision:0},pending)).toBeNull();return;}
 expect(builderOriginalCommand({body:JSON.stringify(body),expectedRevision:19},pending)).toBeNull();
});
it('never confirms a duplicate record, changed date, unpublished requested occurrence or changed submitted value',()=>{
 const {pending,next}=fixture();expect(builderSavedRecord(pending,next)).toEqual(next.eventPlans[0]);expect(builderSavedRecord(pending,{...next,eventPlans:[...next.eventPlans,...next.eventPlans]})).toBeNull();expect(builderSavedRecord(pending,{...next,calendarEvents:[{...sourceEvent,date:'2026-08-15'}]})).toBeNull();expect(builderSavedRecord({...pending,publish:true},{...next,calendarEvents:[{...sourceEvent,status:'DRAFT'}]})).toBeNull();expect(builderSavedRecord(pending,{...next,eventPlans:[{...next.eventPlans[0],notes:'Different saved value'}]})).toBeNull();
});
it('captures the actual current request revision and exact body once, after an unrelated canonical update',async()=>{
 vi.useFakeTimers();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);const storage=new Map<string,string>(),win=new EventTarget();Object.assign(win,{setInterval,clearInterval,localStorage:{getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,value:string)=>storage.set(key,value),removeItem:(key:string)=>storage.delete(key)}});vi.stubGlobal('window',win);vi.stubGlobal('document',Object.assign(new EventTarget(),{visibilityState:'visible'}));
 establishClientSecurity({id:'synthetic-owner',role:'Owner'},{id:'synthetic',label:'Owner',mode:'USER',properties:['8335835769864192'],permissions:'ALL'});
 const {before}=fixture();let current!:ReturnType<typeof useSharedState<ToolsState>>;let revision=17,state=before;const envelope=()=>({scope:'tools',state,revision,updatedAt:'2026-11-27T12:00:00Z',updatedBy:'Synthetic'}),fetcher=vi.fn(async(_url:string,init?:RequestInit)=>{if(init?.method==='PUT'){const body=JSON.parse(String(init.body));expect(body.expectedRevision).toBe(19);revision=20;state={...state,eventPlans:[{...state.eventPlans[0],intention:'Actual prepared command'}]};}return Response.json(envelope())});vi.stubGlobal('fetch',fetcher);
 function Probe(){current=useSharedState('tools',before,'synthetic-prepared',{normalize:value=>value as ToolsState});return null;}
 await act(async()=>{renderer=create(createElement(Probe))});expect(current.sync.revision).toBe(17);
 revision=19;state={...before,marketingItems:[{id:'synthetic-independent',title:'Independent work'} as any]};await act(async()=>current.acceptCanonical(envelope()));let captured:PreparedSharedWrite|undefined;
 await act(async()=>{await current.commit(saved=>({...saved,eventPlans:[{...saved.eventPlans[0],intention:'Actual prepared command'}]}),{optimistic:false,onWritePrepared:command=>{expect(captured).toBeUndefined();captured=command}})});
 const writes=fetcher.mock.calls.filter(([,init])=>init?.method==='PUT');expect(writes).toHaveLength(1);expect(captured).toEqual({body:writes[0][1]!.body,expectedRevision:19});expect(JSON.parse(captured!.body).toolsDelta.collections.marketingItems).toBeUndefined();expect(current.state.marketingItems).toEqual(state.marketingItems);
});
