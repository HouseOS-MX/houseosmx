import * as React from 'react';
import {renderToString} from 'react-dom/server';
import {afterEach,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({profile:{properties:['8335835769864192'],permissions:[] as string[]|string},shared:vi.fn()}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:"synthetic",role:"Owner",displayName:"Synthetic"},profile:mocks.profile})}));
vi.mock('@/lib/use-shared-state',()=>({useSharedState:mocks.shared}));
import {ToolsRuntimeProvider,useToolsRuntime} from '@/components/ToolsRuntime';
function Probe(){const {sync,state}=useToolsRuntime();return React.createElement('span',null,`${sync.status}:${state.people.length}:${state.standards.length}`)}
afterEach(()=>{vi.clearAllMocks();vi.unstubAllGlobals()});
it('restricted roles neither subscribe nor expose cached/seed Tools truth',()=>{
 vi.stubGlobal('React',React);mocks.profile.permissions=['HOUSEKEEPING_VIEW'];
 expect(renderToString(React.createElement(ToolsRuntimeProvider,null,React.createElement(Probe)))).toContain('RESTRICTED:0:0');
 expect(mocks.shared).not.toHaveBeenCalled();
});
it.each([['TOOLS'], 'ALL'])('authorized Tools profiles retain their shared subscription: %s',(permissions)=>{
 vi.stubGlobal('React',React);mocks.profile.permissions=permissions;
 mocks.shared.mockImplementation((_scope,seed)=>({state:seed,sync:{status:'SYNCED',revision:2},commit:vi.fn()}));
 expect(renderToString(React.createElement(ToolsRuntimeProvider,null,React.createElement(Probe)))).toContain('SYNCED:');
 expect(mocks.shared).toHaveBeenCalledOnce();
});
