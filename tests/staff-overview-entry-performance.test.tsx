import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {build} from 'esbuild';
import {resolve,relative} from 'node:path';
import {gzipSync} from 'node:zlib';

const fixture=vi.hoisted(()=>({path:'/operations/staff-overview',mounts:0,loaded:null as React.ComponentType<any>|null,loads:vi.fn(),release:null as null|(()=>void)}));
vi.mock('next/navigation',()=>({usePathname:()=>fixture.path}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('@/components/standard-house-runtime-loader',()=>({getStandardHouseRuntime:()=>fixture.loaded,loadStandardHouseRuntime:()=>fixture.loaded?Promise.resolve({default:fixture.loaded}):fixture.loads()}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>({user:{id:'synthetic-owner',role:'Owner',displayName:'Synthetic Owner'},profile:{permissions:'ALL',properties:'ALL'},verification:'AUTHENTICATED',logout:vi.fn()})}));
vi.mock('@/components/RouteAccessBoundary',()=>({RouteAccessBoundary:({children}:any)=><>{children}</>}));
vi.mock('@/components/MobileNavigation',()=>({MobileNavigation:()=>null}));
vi.mock('@/components/SidebarCollapse',()=>({SIDEBAR_ID:'synthetic',sidebarFrameClassName:'',useSidebarCollapse:()=>({collapsed:false,toggle:vi.fn()}),SidebarToggle:()=>null}));
import {StaffOverviewRoute,StandardWorkspaceWarmup} from '@/components/StaffOverviewRoute';

let view:ReactTestRenderer|undefined;
const tree=(content:React.ReactNode)=><><StandardWorkspaceWarmup/><StaffOverviewRoute>{content}</StaffOverviewRoute></>;
const text=()=>JSON.stringify(view!.toJSON());
beforeEach(()=>{fixture.path='/operations/staff-overview';fixture.mounts=0;fixture.loaded=null;fixture.loads.mockReset();fixture.loads.mockImplementation(()=>new Promise(resolve=>{fixture.release=()=>resolve({default:({children}:{children:React.ReactNode})=>{fixture.mounts++;return <section aria-label='Standard provider'>{children}</section>}})}));vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',vi.fn(()=>{throw Error('Loading code must not read records')}))});
afterEach(async()=>{if(view)await act(async()=>view!.unmount());view=undefined;vi.unstubAllGlobals()});

describe('Staff Overview entry has no standard-workspace dependency',()=>{
 it('renders Staff content immediately while the unused standard import is held indefinitely',async()=>{await act(async()=>{view=create(tree(<p>Saved staffing and urgent work</p>))});expect(text()).toContain('Saved staffing and urgent work');expect(fixture.loads).not.toHaveBeenCalled();expect(fixture.mounts).toBe(0);expect(fetch).not.toHaveBeenCalled()});
 it('preserves an explicit existing standard caller without waiting for the new default workspace',async()=>{fixture.path='/tools/events';await act(async()=>{view=create(<StaffOverviewRoute standard={<p>Existing standard caller</p>}><p>Staff child</p></StaffOverviewRoute>)});expect(text()).toContain('Existing standard caller');expect(fixture.loads).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled()});
 it('uses an already announced normal workspace without a new module request',async()=>{fixture.path='/tools/events';fixture.loaded=({children})=><section>{children}</section>;await act(async()=>{view=create(<StaffOverviewRoute><p>Existing editable brief</p></StaffOverviewRoute>)});expect(text()).toContain('Existing editable brief');expect(text()).not.toContain('Loading the authorized');expect(fixture.loads).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled()});
 it('shows a failed visible code load as unavailable rather than mounting a workspace or reading records',async()=>{fixture.path='/tools/events';fixture.loads.mockRejectedValueOnce(Error('Synthetic import failure'));await act(async()=>{view=create(<StaffOverviewRoute><p>Protected workspace</p></StaffOverviewRoute>)});expect(text()).toContain('workspace could not load');expect(text()).not.toContain('Protected workspace');expect(fixture.mounts).toBe(0);expect(fetch).not.toHaveBeenCalled()});
 it('warms only normal routes without mounting or fetching records before the route needs the workspace',async()=>{fixture.path='/tools/events';await act(async()=>{view=create(<StandardWorkspaceWarmup/>)});expect(fixture.loads).toHaveBeenCalledTimes(1);expect(fixture.mounts).toBe(0);expect(fetch).not.toHaveBeenCalled()});
 it('leaves a rejected background code warmup to the visible route without granting access or sending a request',async()=>{fixture.path='/tools/schedule';fixture.loads.mockRejectedValueOnce(Error('Synthetic chunk unavailable'));await act(async()=>{view=create(<StandardWorkspaceWarmup/>)});expect(view!.toJSON()).toBeNull();expect(fixture.mounts).toBe(0);expect(fetch).not.toHaveBeenCalled()});
 it('does not initialize an obsolete standard warmup after navigating to Staff',async()=>{fixture.path='/tools/events';await act(async()=>{view=create(<StandardWorkspaceWarmup/>)});const release=fixture.release!;fixture.path='/operations/staff-overview';await act(async()=>view!.update(tree(<p>Current Staff projection</p>)));await act(async()=>release());expect(text()).toContain('Current Staff projection');expect(fixture.mounts).toBe(0);expect(fetch).not.toHaveBeenCalled()});
 it('preserves standard provider lifetime and an unsaved form across normal route changes',async()=>{
  let mounts=0;function Workspace({children}:{children:React.ReactNode}){const[draft,setDraft]=React.useState('');React.useEffect(()=>{mounts++},[]);return <><input aria-label='Existing draft' value={draft} onChange={e=>setDraft(e.target.value)}/>{children}</>}
  fixture.path='/tools/events';fixture.loads.mockResolvedValue({default:Workspace});await act(async()=>{view=create(tree(<p>Brief</p>))});await act(async()=>view!.root.findByProps({'aria-label':'Existing draft'}).props.onChange({target:{value:'Unsaved original draft'}}));fixture.path='/tools/schedule';await act(async()=>view!.update(tree(<p>Schedule</p>)));expect(view!.root.findByProps({'aria-label':'Existing draft'}).props.value).toBe('Unsaved original draft');expect(mounts).toBe(1);expect(fetch).not.toHaveBeenCalled();
 });
});

it('keeps the actual root entry graph separated from the standard workspace payload',async()=>{
 const result=await build({entryPoints:["src/app/layout.tsx","src/app/tools/schedule/page.tsx","src/app/tools/events/page.tsx","src/app/tools/people/page.tsx","src/app/tools/maintenance/page.tsx","src/app/operations/events/page.tsx","src/app/operations/events/[id]/page.tsx","src/app/operations/housekeeping/page.tsx"].map(resolvePath=>resolve(resolvePath)),bundle:true,splitting:true,format:'esm',platform:'browser',outdir:resolve('.isolated-entry-budget'),write:false,metafile:true,minify:true,logLevel:'silent',alias:{'@':resolve('src')},external:['react','react-dom','react-dom/client','next/*'],loader:{'.css':'empty'}});
 const outputs=result.metafile!.outputs,entry=Object.entries(outputs).find(([,value])=>value.entryPoint?.endsWith('app/layout.tsx'))!;
 expect(entry).toBeDefined();const initial=new Set<string>(),walk=(name:string)=>{if(initial.has(name))return;initial.add(name);for(const dependency of outputs[name]?.imports??[])if(!dependency.external&&dependency.kind!=='dynamic-import')walk(dependency.path)};walk(entry[0]);
 const initialInputs=[...initial].flatMap(name=>Object.keys(outputs[name]?.inputs??{}));
 const initialFiles=result.outputFiles!.filter(file=>initial.has(relative(resolve('.'),file.path).replaceAll('\\','/')));
 // Fixed local build/read budgets, not runner wall time. React/Next framework
 // externals are deliberately stable exclusions in this source-entry gate.
 // Actual compiled transfer is measured separately in the browser protocol.
 expect(initialFiles.reduce((n,file)=>n+file.contents.length,0)).toBeLessThanOrEqual(64*1024);
 expect(initialFiles.reduce((n,file)=>n+gzipSync(file.contents).length,0)).toBeLessThanOrEqual(22*1024);
 const withinBudget=(inputs:string[])=>{if(inputs.some(name=>name.endsWith('/StandardHouseRuntime.tsx')))throw Error('Staff entry includes the unused standard workspace payload')};
 expect(()=>withinBudget(initialInputs)).not.toThrow();
 expect(Object.values(outputs).some(value=>Object.keys(value.inputs).some(name=>name.endsWith('/StandardHouseRuntime.tsx')))).toBe(true);
 for(const route of ["tools/schedule/page.tsx","tools/events/page.tsx","tools/people/page.tsx","tools/maintenance/page.tsx","operations/events/page.tsx","operations/events/[id]/page.tsx","operations/housekeeping/page.tsx"]){
  const routeEntry=Object.entries(outputs).find(([,value])=>value.entryPoint?.endsWith(route))!;expect(routeEntry).toBeDefined();
  const ready=new Set<string>(),include=(name:string)=>{if(ready.has(name))return;ready.add(name);for(const dependency of outputs[name]?.imports??[])if(!dependency.external&&dependency.kind!=='dynamic-import')include(dependency.path)};include(routeEntry[0]);
  expect([...ready].flatMap(name=>Object.keys(outputs[name]?.inputs??{})).some(name=>name.endsWith('/StandardHouseRuntime.tsx'))).toBe(true);
 }
 // A negative control makes this gate fail if the standard tree is folded back
 // into the initial traversal, rather than merely snapshotting a source string.
 const standard=Object.entries(outputs).find(([,value])=>Object.keys(value.inputs).some(name=>name.endsWith('/StandardHouseRuntime.tsx')))![0];
 walk(standard);expect(()=>withinBudget([...initial].flatMap(name=>Object.keys(outputs[name]?.inputs??{})))).toThrow('Staff entry includes');
});
