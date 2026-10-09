import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {rolePermissions,type AccessProfile} from '@/config/access/permissions';
import {expandPermissionCompatibility} from '@/config/access/permission-compat';
const state=vi.hoisted(()=>({profile:null as AccessProfile|null}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({profile:state.profile})}));
vi.mock('next/navigation',()=>({usePathname:()=>'/operations/money'}));
import {FrontDeskAutomationBridge} from '@/components/FrontDeskAutomationBridge';
import {FinancialHealthBridge} from '@/components/FinancialHealthBridge';
let view:ReactTestRenderer|undefined;
beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',vi.fn());});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals();});
const profile=(role:keyof typeof rolePermissions)=>state.profile={id:'synthetic',label:'Synthetic',mode:'USER',permissions:expandPermissionCompatibility(rolePermissions[role]),properties:['8335835769864192']};
describe('C2A critical global client consumers',()=>{
 it.each(['Cleaning','Bar','Volunteer'] as const)('%s global mount does not invoke Front Desk automation',async role=>{profile(role);await act(async()=>{view=create(<FrontDeskAutomationBridge/>)});expect(view!.toJSON()).toBeNull();expect(fetch).not.toHaveBeenCalled();});
 it.each(['Reception','Cleaning','Bar','General Manager'] as const)('%s Money route does not mount/request Owner financial controls',async role=>{profile(role);await act(async()=>{view=create(<FinancialHealthBridge/>)});expect(view!.toJSON()).toBeNull();expect(fetch).not.toHaveBeenCalled();});
 it('wrong-property finance authority does not mount or request data',async()=>{state.profile={...profile('Owner'),properties:['OTHER']};await act(async()=>{view=create(<FinancialHealthBridge/>)});expect(view!.toJSON()).toBeNull();expect(fetch).not.toHaveBeenCalled();});
});
