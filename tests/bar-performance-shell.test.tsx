import React from 'react';
import {act,create} from 'react-test-renderer';
import {afterEach,it,expect,vi} from 'vitest';
const f=vi.hoisted(()=>({path:'/tools/reports/bar-performance',standard:vi.fn()}));
vi.mock('next/navigation',()=>({usePathname:()=>f.path}));
vi.mock('next/link',()=>({default:({children,prefetch,...p}:any)=><a {...p}>{children}</a>}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{displayName:'Synthetic owner',role:'Owner'},profile:{id:'fixture',permissions:'ALL',properties:'ALL'}})}));
vi.mock('@/components/RouteAccessBoundary',()=>({RouteAccessBoundary:({children}:any)=>children}));
vi.mock('@/components/MobileNavigation',()=>({MobileNavigation:()=>null}));
vi.mock('@/components/SidebarCollapse',()=>({SIDEBAR_ID:'fixture-nav',SidebarToggle:()=>null,sidebarFrameClassName:'',useSidebarCollapse:()=>({collapsed:false,toggle:()=>{}})}));
import {StaffOverviewRoute} from '@/components/StaffOverviewRoute';
let view:ReturnType<typeof create>|undefined;
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals();f.standard.mockClear()});
const Standard=()=>{f.standard();return <p>Mutable standard runtime</p>};
async function mount(path:string){f.path=path;vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',vi.fn(()=>{throw Error('No background request is expected')}));await act(async()=>{view=create(<StaffOverviewRoute standard={<Standard/>}><h1>Read-only report</h1></StaffOverviewRoute>)});}
it('opens Bar Performance without mutable providers or background requests, retaining authorized management navigation',async()=>{await mount('/tools/reports/bar-performance');expect(f.standard).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled();expect(view!.root.findAllByType('a').map(x=>x.props.href)).toContain('/tools/reports');expect(view!.root.findAllByType('a').map(x=>x.props.href)).toContain('/operations/money');expect(view!.root.findByType('h1').children).toEqual(['Read-only report'])});
it('keeps the existing Staff overview shell Owner-section exclusion',async()=>{await mount('/operations/staff-overview');expect(f.standard).not.toHaveBeenCalled();expect(view!.root.findAllByType('a').map(x=>x.props.href)).not.toContain('/operations/money')});
it('does not change other report or operational route shells',async()=>{await mount('/tools/reports');expect(f.standard).toHaveBeenCalledOnce();expect(view!.root.findByType('p').children).toEqual(['Mutable standard runtime'])});
