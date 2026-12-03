import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {rolePermissions,type AccessProfile} from '@/config/access/permissions';
import {expandPermissionCompatibility} from '@/config/access/permission-compat';
import {establishClientSecurity,clearClientSecurity} from '@/lib/client-security-context';
import {seedRuntime} from '@/simulator/seed';
const m=vi.hoisted(()=>({state:{} as any,tools:{} as any,profile:null as AccessProfile|null,user:{id:'synthetic-reception',role:'Reception'},verification:'AUTHENTICATED'}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>m}));
vi.mock('@/components/HouseRuntime',()=>({useHouseRuntime:()=>({state:m.state,sync:{status:'SYNCED',revision:1},addAudit:vi.fn(),transitionTask:vi.fn(),verifyTask:vi.fn(),rejectTask:vi.fn()})}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:m.tools,sync:{status:'SYNCED',revision:1}})}));
vi.mock('@/lib/use-cloudbeds-work-state',()=>({useCloudbedsWorkState:()=>({work:{},sync:{status:'SYNCED',revision:0},setWork:vi.fn()})}));
vi.mock('@/lib/use-programming-checks',()=>({useProgrammingChecks:()=>({state:{},toggle:vi.fn(),status:'SYNCED',message:''})}));
vi.mock('@/lib/use-front-desk-guest-resolution',()=>({useFrontDeskGuestResolution:()=>({savedCases:{}})}));
vi.mock('@/components/FrontDeskClosingCapture',()=>({default:()=>null}));
vi.mock('@/components/FrontDeskExceptionControls311',()=>({default:()=>null,FrontDeskExceptionControls:()=>null}));
vi.mock('@/components/GuestIssueCapture311',()=>({default:()=>null}));
vi.mock('@/components/StaffAvatar',()=>({StaffAvatar:()=>null}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
import FrontDeskPage from '@/app/app/page';
const property='8335835769864192',date='2026-12-03';
const text=(node:any):string=>typeof node==='string'?node:(node?.children??[]).map(text).join('');
let view:ReactTestRenderer|undefined;
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(date+'T15:00:00Z'));clearClientSecurity();
 m.state={...structuredClone(seedRuntime),operatingDate:date};m.user={id:'synthetic-reception',role:'Reception'};m.verification='AUTHENTICATED';
 m.profile={id:m.user.id,label:'Synthetic Reception',mode:'ROLE',properties:[property],permissions:expandPermissionCompatibility(rolePermissions.Reception)};
 m.tools={scheduleAssignments:[{id:'synthetic-published-desk',person:'Synthetic desk colleague',function:'Front Desk',position:'Desk lead',date,start:'07:00',end:'15:00',status:'PUBLISHED'}],people:[],calendarEvents:[],maintenanceTickets:[],eventPlans:[]};
 establishClientSecurity(m.user,m.profile);vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 vi.stubGlobal('window',{setInterval:vi.fn(),clearInterval:vi.fn(),addEventListener:vi.fn(),removeEventListener:vi.fn(),requestAnimationFrame:vi.fn((fn:any)=>fn())});
 vi.stubGlobal('fetch',vi.fn(async(url:any)=>String(url)==='/api/integrations/cloudbeds/front-desk'?Response.json({ok:true,date,asOf:date+'T15:00:00Z',currency:'MXN',guestBalancesAvailable:true,pendingInHouseCount:1,inHouseOutstanding:125,pendingInHouse:[{reservationID:'synthetic-reservation',guestName:'Synthetic balance guest',balance:125,currency:'MXN',checkOut:'2026-12-04'}]}):Response.json({ok:false},{status:503})));
});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;clearClientSecurity();vi.unstubAllGlobals();vi.useRealTimers()});
it.each(['Reception','Owner'] as const)('actual Front Desk entry removes coverage and preserves %s balance access through reopen',async role=>{
 m.user={id:'synthetic-'+role,role};m.profile={...m.profile!,id:m.user.id,label:'Synthetic '+role,permissions:expandPermissionCompatibility(rolePermissions[role])};establishClientSecurity(m.user,m.profile);
 const before=JSON.stringify({state:m.state,tools:m.tools});
 for(let reopen=0;reopen<2;reopen++){
  await act(async()=>{view=create(<FrontDeskPage/>)});
  expect(view!.root.findAll(node=>String(node.props.className||'').split(' ').includes('fd-coverage311'))).toHaveLength(0);
  expect(text(view!.root)).not.toContain('Responsible for Front Desk');expect(text(view!.root)).not.toContain('Next coverage');expect(text(view!.root)).not.toContain('published assignments today');
  const button=view!.root.findAllByType('button').find(node=>text(node).startsWith('Pending guest balances'))!;expect(button).toBeTruthy();expect(button.props.disabled).toBe(false);
  let parent=button.parent;while(parent&&!String(parent.props.className||'').split(' ').includes('pagehead'))parent=parent.parent;expect(parent).toBeTruthy();
  await act(async()=>button.props.onClick());const dialog=view!.root.findByProps({role:'dialog','aria-label':'Pending balances for guests in house'});expect(text(dialog)).toContain('Synthetic balance guest');expect(text(dialog)).toContain('synthetic-reservation');expect(text(dialog)).toContain('125');
  await act(async()=>dialog.findByProps({'aria-label':'Close pending guest balances'}).props.onClick());expect(view!.root.findAllByProps({role:'dialog'})).toHaveLength(0);
  expect(JSON.stringify({state:m.state,tools:m.tools})).toBe(before);await act(async()=>view!.unmount());view=undefined;
 }
 expect(vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method&&!['GET','HEAD'].includes(init.method))).toHaveLength(0);
});
