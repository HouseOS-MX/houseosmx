import {afterEach,expect,it,vi} from 'vitest';
import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {establishClientSecurity,clearClientSecurity} from '@/lib/client-security-context';
import {masterAccessProfile,type AccessProfile,type Permission} from '@/config/access/permissions';
import {projectToolsState} from '@/server/scoped-tools-access';
import {projectHouseState} from '@/server/shared-state-policy';
const f=vi.hoisted(()=>({profile:null as AccessProfile|null,tools:{} as any,house:{} as any,publish:vi.fn()}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:f.profile})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:f.tools,sync:{status:'SYNCED'}})}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:f.house,sync:{status:'SYNCED'},publishRoster:f.publish})}));
import {OperatingSpineBridge} from '@/components/OperatingSpineBridge';
let root:ReactTestRenderer|undefined;
afterEach(async()=>{if(root)await act(async()=>root?.unmount());root=undefined;clearClientSecurity();vi.unstubAllGlobals();vi.clearAllMocks()});
const user={id:'synthetic-user',userCode:'81',role:'Cleaning'};
const shifts=[
 {id:'own',person:'Synthetic own',personId:'person-own',date:'2026-11-27',function:'Cleaning',position:'Five',start:'11:00',end:'19:00',location:'House',status:'PUBLISHED'},
 {id:'other',person:'Synthetic other',personId:'person-other',date:'2026-11-27',function:'Cleaning',position:'Four',start:'10:00',end:'18:00',location:'House',status:'PUBLISHED'},
 {id:'bar',person:'Synthetic bar',personId:'person-bar',date:'2026-11-27',function:'Bar',position:'One',start:'13:00',end:'20:00',location:'Bar',status:'PUBLISHED'},
];
function setup(permissions:Permission[]|'ALL',properties:string[]|'ALL'=['8335835769864192']){
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);f.profile={...masterAccessProfile,permissions,properties};
 f.tools=projectToolsState({people:[{id:'person-own',authUserId:user.id,userCode:user.userCode,name:'Synthetic own',active:true,primaryFunction:'Cleaning',functions:['Cleaning']}],scheduleAssignments:shifts,scheduleStatus:'PUBLISHED',schedulePublications:{}},f.profile,user);
 f.house=projectHouseState({operatingDate:'2026-11-27',publishedRoster:{assignments:shifts}},f.profile,{id:user.id,personId:'person-own'});
 establishClientSecurity(user,f.profile);
}
it.each([['SCHEDULE_OWN_VIEW',1],['SCHEDULE_DEPARTMENT_VIEW',2]] as const)('does not mistake actual %s projection for the complete House roster',async(permission,count)=>{
 setup(['SHIFT_EXECUTION',permission]);expect(f.tools.scheduleAssignments).toHaveLength(count);expect(f.house.publishedRoster.assignments).toHaveLength(3);
 await act(async()=>{root=create(<OperatingSpineBridge/>)});expect(f.publish).not.toHaveBeenCalled();
});
it('does not derive a write from complete read access without existing House roster authority',async()=>{
 setup(['SCHEDULE_PROPERTY_VIEW']);expect(f.tools.scheduleAssignments).toHaveLength(3);
 await act(async()=>{root=create(<OperatingSpineBridge/>)});expect(f.publish).not.toHaveBeenCalled();
});
it.each(['TOOLS','TOOLS_SCHEDULE','SCHEDULE_PROPERTY_VIEW'] as const)('preserves a legitimate complete %s source and its one-intent fence',async permission=>{
 setup([permission,'SHIFT_EXECUTION']);f.house={...f.house,publishedRoster:{assignments:[]}};
 await act(async()=>{root=create(<OperatingSpineBridge/>)});expect(f.publish).toHaveBeenCalledOnce();expect(f.publish.mock.calls[0][0].assignments).toHaveLength(3);
 await act(async()=>root?.update(<OperatingSpineBridge/>));expect(f.publish).toHaveBeenCalledOnce();
});
it('does not consume the intent while access is incomplete and permits it once authorized',async()=>{
 setup(['SCHEDULE_PROPERTY_VIEW']);f.house={...f.house,publishedRoster:{assignments:[]}};
 await act(async()=>{root=create(<OperatingSpineBridge/>)});expect(f.publish).not.toHaveBeenCalled();
 setup(['SCHEDULE_PROPERTY_VIEW','SHIFT_EXECUTION']);f.house={...f.house,publishedRoster:{assignments:[]}};
 await act(async()=>root?.update(<OperatingSpineBridge/>));expect(f.publish).toHaveBeenCalledOnce();
});
it('requires the existing property scope even with complete Schedule and House grants',async()=>{
 setup(['SCHEDULE_PROPERTY_VIEW','SHIFT_EXECUTION'],['different-property']);f.house={...f.house,publishedRoster:{assignments:[]}};
 await act(async()=>{root=create(<OperatingSpineBridge/>)});expect(f.publish).not.toHaveBeenCalled();
});
