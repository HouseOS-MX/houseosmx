import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {clearClientSecurity,establishClientSecurity,pauseClientSecurity} from '@/lib/client-security-context';
import {masterAccessProfile} from '@/config/access/permissions';
const route=vi.hoisted(()=>({path:'/operations/overview'}));
vi.mock('next/navigation',()=>({usePathname:()=>route.path}));
const f=vi.hoisted(()=>({profile:null as any,tools:{} as any,house:{} as any,toolsSync:{status:'SYNCED'},houseSync:{status:'SYNCED'},publish:vi.fn()}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:f.profile})}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:f.house,sync:f.houseSync,publishRoster:f.publish})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:f.tools,sync:f.toolsSync})}));
import {OperatingSpineBridge} from '@/components/OperatingSpineBridge';
const user={id:'synthetic-owner',role:'Owner'},shift={id:'synthetic',date:'2026-11-27',function:'Cleaning',position:'Five',person:'Synthetic',personId:'synthetic-person',start:'11:00',end:'19:00',location:'House',notes:'Original',status:'PUBLISHED'};
let renderer:ReactTestRenderer;
const render=async()=>act(async()=>{if(renderer)renderer.update(<OperatingSpineBridge/>);else renderer=create(<OperatingSpineBridge/>)});
beforeEach(()=>{renderer=undefined as any;vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);f.profile=masterAccessProfile;establishClientSecurity(user,masterAccessProfile);f.tools={scheduleStatus:'PUBLISHED',scheduleAssignments:[{...shift}],schedulePublications:{}};f.house={operatingDate:'2026-11-27',publishedRoster:{assignments:[]}};f.toolsSync={status:'SYNCED'};f.houseSync={status:'SYNCED'};f.publish=vi.fn()});
afterEach(async()=>{if(renderer)await act(async()=>renderer.unmount());clearClientSecurity();vi.unstubAllGlobals()});
it('fences the same rejected/ambiguous intent across new callback, feedback, row-array and render identities',async()=>{
 await render();expect(f.publish).toHaveBeenCalledOnce();
 const first=f.publish;
 for(let i=0;i<8;i++){f.publish=vi.fn();f.tools={...f.tools,scheduleAssignments:f.tools.scheduleAssignments.map((x:any)=>({...x}))};f.house={...f.house};f.houseSync={status:'SYNCED'};await render();expect(f.publish).not.toHaveBeenCalled()}
 expect(first.mock.calls[0][0].assignments).toHaveLength(1);
});
it.each(['end','personId','notes'])('allows a genuinely changed %s intent after a rejected intent',async field=>{
 await render();f.tools={...f.tools,scheduleAssignments:[{...shift,[field]:field==='end'?'20:00':'changed'}]};await render();expect(f.publish).toHaveBeenCalledTimes(2);
});
it('allows a fresh explicit publication while ignoring unrelated Tools changes',async()=>{
 await render();f.tools={...f.tools,calendarEvents:[{id:'unrelated'}]};await render();expect(f.publish).toHaveBeenCalledOnce();
 f.tools={...f.tools,schedulePublications:{'2026-11-23':{weekStart:'2026-11-23',status:'PUBLISHED',publishedAt:'2026-11-27T18:00:00Z'}}};await render();expect(f.publish).toHaveBeenCalledTimes(2);
});
it('does not write a matching successful roster, including harmless assignment ordering',async()=>{
 f.house={...f.house,publishedRoster:{assignments:[{...shift}]}};await render();expect(f.publish).not.toHaveBeenCalled();
 f.house={...f.house,publishedRoster:{assignments:[]}};await render();expect(f.publish).toHaveBeenCalledOnce();
 f.house={...f.house,publishedRoster:{assignments:[{...shift}]}};await render();f.publish=vi.fn();await render();expect(f.publish).not.toHaveBeenCalled();
});
it.each(['LOADING','OFFLINE','CONFLICT','RESTRICTED'])('never publishes from a %s House snapshot',async status=>{
 f.houseSync={status};await render();expect(f.publish).not.toHaveBeenCalled();
});
it('waits for canonical Tools and a verified account without consuming the intent during a pause',async()=>{
 f.toolsSync={status:'LOADING'};await render();expect(f.publish).not.toHaveBeenCalled();
 f.toolsSync={status:'SYNCED'};pauseClientSecurity();await render();expect(f.publish).not.toHaveBeenCalled();
 establishClientSecurity(user,masterAccessProfile);await render();expect(f.publish).toHaveBeenCalledOnce();
});

it('never republishes Schedule from Bar and reconciles the latest publication on leaving',async()=>{
 route.path='/operations/bar';
 try{
  await render();
  f.tools={...f.tools,scheduleAssignments:[{...shift,notes:'New publication'}]};
  await render();
  expect(f.publish).not.toHaveBeenCalled();
  route.path='/operations/overview';
  await render();
  expect(f.publish).toHaveBeenCalledTimes(1);
  expect(f.publish.mock.calls[0][0].assignments[0].notes).toBe('New publication');
 }finally{route.path='/operations/overview'}
});
