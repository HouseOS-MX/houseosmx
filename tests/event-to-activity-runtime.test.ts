import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import * as React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {ToolsRuntimeProvider,useToolsRuntime} from '@/components/ToolsRuntime';
import {sourceEvent,sourcePlan,sourceState,recreatedStandard} from './fixtures/event-to-activity';
import type {ToolsState} from '@/domain/tools';
const mocks=vi.hoisted(()=>({state:null as ToolsState|null,commit:vi.fn()}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:{id:'owner',label:'Owner',mode:'USER',properties:['8335835769864192'],permissions:'ALL'},user:{displayName:'Owner'}})}));
vi.mock('@/lib/use-shared-state',()=>({useSharedState:()=>({state:mocks.state,sync:{status:'SYNCED',revision:1,pendingOffline:false},commit:mocks.commit})}));
let api:ReturnType<typeof useToolsRuntime>,renderer:ReactTestRenderer|undefined;
function Probe(){api=useToolsRuntime();return null;}
beforeEach(async()=>{vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);mocks.state=sourceState();mocks.commit.mockImplementation(async(update:(state:ToolsState)=>ToolsState)=>{mocks.state=update(mocks.state!);return mocks.state;});await act(async()=>{renderer=create(React.createElement(ToolsRuntimeProvider,null,React.createElement(Probe)));});});
afterEach(async()=>{if(renderer)await act(async()=>renderer!.unmount());mocks.commit.mockReset();vi.unstubAllGlobals();});
describe('Recreation uses the existing canonical Standard persistence',()=>{
 it('writes only the new Standard and keeps source Event/Plan unchanged',async()=>{await api.saveStandardConfirmed(recreatedStandard(),undefined,{event:sourceEvent,plan:sourcePlan});expect(mocks.state!.standards).toHaveLength(1);expect(mocks.state!.calendarEvents).toEqual([sourceEvent]);expect(mocks.state!.eventPlans).toEqual([sourcePlan]);});
 it.each(['event','plan'])('rejects a source %s change at canonical commit, including after rebase',async kind=>{if(kind==='event')mocks.state!.calendarEvents[0].owner='New owner';else mocks.state!.eventPlans[0].intention='Changed purpose';const before=JSON.stringify(mocks.state);await expect(api.saveStandardConfirmed(recreatedStandard(),undefined,{event:sourceEvent,plan:sourcePlan})).rejects.toThrow(/Source Event brief changed/);expect(JSON.stringify(mocks.state)).toBe(before);});
 it('uses canonical version cloning and keeps source provenance on the new version',async()=>{const published=recreatedStandard(sourceState(),'PUBLISHED');mocks.state!.standards=[published];await api.cloneStandardVersion(published.id);expect(mocks.state!.standards).toHaveLength(2);expect(mocks.state!.standards[0]).toMatchObject({version:2,status:'DRAFT',activityDefinition:{sourceEvent:published.activityDefinition!.sourceEvent}});expect(mocks.state!.standards[1]).toEqual(published);});
});
