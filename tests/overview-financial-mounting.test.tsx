import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import OverviewPage from '@/app/operations/overview/page';
import {AccessGate} from '@/components/AccessGate';
import {clearClientSecurity} from '@/lib/client-security-context';
import {rolePermissions,type AccessProfile} from '@/config/access/permissions';
import {expandPermissionCompatibility} from '@/config/access/permission-compat';

vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:{operatingDate:'2026-10-27',exceptions:[],eventPreflight:{},guestCases:[],roomControls:{}}})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:{maintenanceTickets:[],calendarEvents:[],eventPlans:[],scheduleAssignments:[],scheduleStatus:'PUBLISHED'}})}));
vi.mock('@/lib/use-cloudbeds-work-state',()=>({useCloudbedsWorkState:()=>({work:{},sync:{status:'UNAVAILABLE'}})}));
vi.mock('next/link',()=>({default:({children,...props}:React.ComponentProps<'a'>)=>React.createElement('a',props,children)}));
let view:ReactTestRenderer|undefined,calls:string[];
let role:keyof typeof rolePermissions,grants:AccessProfile;
beforeEach(()=>{clearClientSecurity();calls=[];role='Reception';grants={id:'synthetic',label:'Synthetic',mode:'ROLE',permissions:[],properties:['8335835769864192']};vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('window',{location:{origin:'http://house.test'},setTimeout,clearTimeout,setInterval:()=>1,clearInterval:()=>{},addEventListener:()=>{},removeEventListener:()=>{}});
 vi.stubGlobal('fetch',vi.fn(async(input:RequestInfo|URL)=>{const url=String(input);calls.push(url);if(url==='/api/auth/status')return Response.json({authenticated:true,user:{id:'synthetic-'+role,userCode:'91',displayName:'Synthetic',role,active:true},profile:grants,needsBootstrap:false});return Response.json({ok:false,error:'Synthetic provider unavailable'},{status:502})}));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;clearClientSecurity();vi.unstubAllGlobals()});
const financialPaths=['/api/integrations/cloudbeds/finance','/api/integrations/cloudbeds/management','/api/reports/accommodation-performance','/api/integrations/parrot/yesterday','/api/integrations/parrot/today','/api/operations/overview-financial-pulse'];
describe('actual House Overview financial hook admission',()=>{
 it.each(['Reception','Front Desk Lead','Night Staff','Maintenance'] as const)('%s retains operational Overview without mounting management financial reads',async current=>{
  role=current;grants.permissions=expandPermissionCompatibility(rolePermissions[current]);await act(async()=>{view=create(<AccessGate><OverviewPage/></AccessGate>)});
  expect(calls.filter(url=>financialPaths.some(p=>url.startsWith(p)))).toEqual([]);
  const tiles=view!.root.findAll(node=>node.type==='article'&&Boolean(node.props['data-overview-hero-pulse']));
  expect(tiles).toHaveLength(2);
  for(const tile of tiles){expect(tile.props['data-financial-access']).toBe('NOT_LOADED');expect(tile.findAllByType('b').map(b=>b.children.join(''))).toEqual(['N/A','N/A'])}
  expect(calls).toContain('/api/operations/staff-overview?surface=house&sections=condition');expect(calls).not.toContain('/api/integrations/cloudbeds/today');expect(calls).not.toContain('/api/operations/overview-truth');expect(JSON.stringify(view!.toJSON())).toContain('House condition');
 });
 it('Owner mounts the existing authorized financial sources with one saved request per Bed/Bar section',async()=>{role='Owner';grants.permissions=expandPermissionCompatibility(rolePermissions.Owner);await act(async()=>{view=create(<AccessGate><OverviewPage/></AccessGate>)});for(const path of financialPaths)expect(calls.some(url=>url.startsWith(path))).toBe(true);expect(calls.filter(url=>url.startsWith('/api/operations/overview-financial-pulse'))).toEqual(['/api/operations/overview-financial-pulse?section=bed','/api/operations/overview-financial-pulse?section=bar']);});
 it('even an Owner profile cannot mount property financial sources for another property',async()=>{role='Owner';grants.permissions='ALL';grants.properties=['other-property'];await act(async()=>{view=create(<AccessGate><OverviewPage/></AccessGate>)});expect(calls.filter(url=>financialPaths.some(p=>url.startsWith(p)))).toEqual([])});
});
