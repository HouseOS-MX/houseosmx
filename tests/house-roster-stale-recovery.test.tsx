import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {HouseRuntimeProvider,useHouseRuntime} from '@/components/HouseRuntime';
import {OperatingSpineBridge} from '@/components/OperatingSpineBridge';
import {SharedInfrastructureBridge} from '@/components/SharedInfrastructureBridge';
import {useSharedState} from '@/lib/use-shared-state';
import {seedRuntime} from '@/simulator/seed';
import {clearClientSecurity,establishClientSecurity} from '@/lib/client-security-context';
import {masterAccessProfile} from '@/config/access/permissions';
import {HOUSE_STALE_SAVE_HEADER,HOUSE_STALE_SAVE_CAPABILITY} from '@/domain/house-stale-save';
import {applyHouseDelta} from '@/domain/house-write';
import {prepareHouseStateForWrite} from '@/server/shared-state-policy';
const f=vi.hoisted(()=>({user:{id:'synthetic-owner',userCode:'81',displayName:'Synthetic',role:'Owner',active:true,createdAt:'2026-01-01T00:00:00Z'} as any,profile:null as any,tools:{} as any,toolsSync:{status:'LOADING'},logout:()=>{}}));
vi.mock('@/components/AccessGate',()=>({useAccessSession:()=>f}));
vi.mock('@/components/ToolsRuntime',()=>({useToolsRuntime:()=>({state:f.tools,sync:f.toolsSync})}));
vi.mock('next/link',()=>({default:({children,...props}:any)=><a {...props}>{children}</a>}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-session'})})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>f.profile,permissionDenied:(p:string)=>Response.json({error:p},{status:403})}));
vi.mock('@/server/house-store',async original=>({...await original<any>(),sessionUser:async()=>f.user}));
import {GET,PUT} from '@/app/api/shared/[scope]/route';

let renderer:ReactTestRenderer|undefined,house:ReturnType<typeof useHouseRuntime>,probe:ReturnType<typeof useSharedState<any>>;
let fullRevision:number,metadataRevision:number,requests:Array<{method:string;path:string;bodyBytes:number}>,putCount:number;
let sourceCase=0,sourceUrl:string;
const realDelay=setTimeout;
const canonical=()=>({...structuredClone(seedRuntime),operatingDate:'2026-11-27',simulation:{...seedRuntime.simulation,playing:false},tasks:[],guestCases:[],auditTrail:Array.from({length:550},(_,i)=>({id:'history-'+i,time:'10:00',type:'HISTORY',actor:'Synthetic',record:'Retained '+i})),publishedRoster:{weekStart:'2026-11-23',publishedAt:'2026-11-27T16:00:00Z',assignments:[]}});
const envelope=(revision=fullRevision)=>({scope:'house',revision,state:canonical(),updatedAt:'2026-11-27T16:00:00Z',updatedBy:'Synthetic'});
function Observe(){house=useHouseRuntime();return null}
function Probe(){probe=useSharedState('house',canonical(),'synthetic-house-probe',{normalize:x=>x as any});return null}
const root=()=> <HouseRuntimeProvider><OperatingSpineBridge/><SharedInfrastructureBridge/><Observe/></HouseRuntimeProvider>;
const broad=()=>requests.filter(x=>x.path.endsWith('/houseos_get_operational_house'));
const render=async()=>act(async()=>{renderer?.update(root())});
const settled=async(check:()=>void)=>{
 for(let i=0;i<100;i++){
  await act(async()=>{await vi.advanceTimersByTimeAsync(10);await new Promise(resolve=>realDelay(resolve,10))});
  try{check();return}catch(error){if(i===99)throw error}
 }
};
beforeEach(()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-27T18:00:00Z'));vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const storage=new Map<string,string>(),win=new EventTarget();Object.assign(win,{setInterval,clearInterval,localStorage:{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)}});vi.stubGlobal('window',win);vi.stubGlobal('document',Object.assign(new EventTarget(),{visibilityState:'visible'}));
 f.user={id:'synthetic-owner',userCode:'81',displayName:'Synthetic',role:'Owner',active:true,createdAt:'2026-01-01T00:00:00Z'};f.profile=masterAccessProfile;f.toolsSync={status:'LOADING'};f.tools={scheduleStatus:'PUBLISHED',schedulePublications:{},scheduleAssignments:[{id:'shift',status:'PUBLISHED',personId:'person',person:'Synthetic',function:'Cleaning',position:'Five',date:'2026-11-27',start:'11:00',end:'19:00',location:'House'}]};
 establishClientSecurity(f.user,f.profile);fullRevision=9;metadataRevision=9;requests=[];putCount=0;
 sourceUrl=`https://database-${++sourceCase}.synthetic.invalid`;vi.stubEnv('SUPABASE_URL',sourceUrl);vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_SYNTHETIC');vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','');vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','');
 vi.stubGlobal('fetch',vi.fn(async(input:string,init:RequestInit={})=>{
  if(input.startsWith('/api/shared/')){const request=new Request('https://isolated.invalid'+input,init),ctx={params:Promise.resolve({scope:'house'})};if(init.method==='PUT'){putCount++;expect(request.headers.get(HOUSE_STALE_SAVE_HEADER)).toBe(HOUSE_STALE_SAVE_CAPABILITY);return PUT(request,ctx)}return GET(request,ctx)}
  const url=new URL(input);if(url.origin!==sourceUrl||init.method&&init.method!=='GET')throw Error('Only isolated saved-source GET transport is permitted');
  let value:unknown;
  if(url.pathname.endsWith('/houseos_get_operational_house'))value=envelope();
  else if(url.pathname.endsWith('/houseos_users'))value=[{id:f.user?.id,user_code:'81',display_name:'Synthetic',role:'Owner',active:true,created_at:'2026-01-01T00:00:00Z'}];
  else if(url.pathname.endsWith('/houseos_shared_documents')){
   const scope=url.searchParams.get('scope')?.slice(3),select=url.searchParams.get('select')||'';
   const row:Record<string,unknown>={scope,revision:scope==='house'?metadataRevision:1,updated_at:'2026-11-27T16:00:00Z',updated_by:'Synthetic'};
   const source:Record<string,unknown>=scope==='house'?canonical():{people:[],scheduleAssignments:[],trainingProgress:[]};
   for(const key of select.split(',')){const match=key.match(/^(field\d+):state_json->(.+)$/);if(match)row[match[1]]=source[match[2]]??null}
   value=[row];
  }else throw Error('Unexpected synthetic source');
  const text=JSON.stringify(value);requests.push({method:'GET',path:url.pathname,bodyBytes:Buffer.byteLength(text)});return new Response(text,{headers:{'content-type':'application/json'}});
 }));
});
afterEach(async()=>{if(renderer)await act(async()=>renderer?.unmount());renderer=undefined;clearClientSecurity();vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs()});
it('automatic clearly stale request AND recovery/rerenders/polls use zero broad House reads, preserve history and show conflict with original clock',async()=>{
 await act(async()=>{renderer=create(root())});await settled(()=>expect(house.sync.status).toBe('SYNCED'));expect(broad()).toHaveLength(1);expect(putCount).toBe(0);
 requests=[];metadataRevision=10;f.toolsSync={status:'SYNCED'};await render();
 expect(putCount).toBe(1);expect(broad()).toHaveLength(0);expect(house.sync).toMatchObject({status:'CONFLICT',revision:9,updatedAt:'2026-11-27T16:00:00Z',pendingOffline:false});expect(house.state.auditTrail).toHaveLength(550);
 expect(JSON.stringify(renderer!.toJSON())).toContain('automatic roster synchronization paused');
 for(let i=0;i<5;i++)await render();
 await act(async()=>{window.dispatchEvent(new Event('focus'));window.dispatchEvent(new Event('online'));await vi.advanceTimersByTimeAsync(60000)});
 expect(putCount).toBe(1);expect(broad()).toHaveLength(0);expect(house.sync.status).toBe('CONFLICT');
});
it('deliberate user conflict retains normal canonical recovery and never replays the write',async()=>{
 await act(async()=>{renderer=create(<Probe/>)});await settled(()=>expect(probe.sync.status).toBe('SYNCED'));requests=[];fullRevision=10;metadataRevision=10;
 await act(async()=>{await expect(probe.commit((state:any)=>({...state,rooms:{synthetic:'BLOCKED'}}))).rejects.toThrow('retry explicitly')});
 expect(putCount).toBe(1);expect(broad()).toHaveLength(1);expect(probe.sync).toMatchObject({status:'SYNCED',revision:10,updatedAt:'2026-11-27T16:00:00Z'});expect(probe.state.rooms).toEqual(canonical().rooms);expect(probe.state.auditTrail).toHaveLength(550);
 await act(async()=>{await vi.advanceTimersByTimeAsync(20000)});expect(putCount).toBe(1);
});
it('deferred recovery is reload-only; partial, malformed and even plausible same-tab snapshots cannot resume it',async()=>{
 await act(async()=>{renderer=create(<Probe/>)});await settled(()=>expect(probe.sync.status).toBe('SYNCED'));metadataRevision=10;
 await act(async()=>{await probe.commit((state:any)=>({...state,rooms:{synthetic:'BLOCKED'}}),{conflictRecovery:'DEFER_AUTOMATIC'}).catch(()=>{})});
 expect(probe.sync.status).toBe('CONFLICT');
 for(const candidate of [{...envelope(10),state:undefined},{...envelope(10),state:{}},{...envelope(10),state:{operatingDate:'2026-11-27'}},{...envelope(10),revision:NaN},{...envelope(10),revision:10.5},envelope(9),envelope(10)])expect(()=>probe.acceptCanonical(candidate)).toThrow('Reload saved House');
 expect(probe.sync).toMatchObject({status:'CONFLICT',revision:9,updatedAt:'2026-11-27T16:00:00Z'});expect(putCount).toBe(1);
 await act(async()=>renderer?.unmount());fullRevision=10;await act(async()=>{renderer=create(<Probe/>)});await settled(()=>expect(probe.sync.status).toBe('SYNCED'));expect(probe.sync.revision).toBe(10);expect(putCount).toBe(1);
});
it('a changed account cannot use the deferred snapshot as a fresh accepted state or send the old intent',async()=>{
 await act(async()=>{renderer=create(<Probe/>)});await settled(()=>expect(probe.sync.status).toBe('SYNCED'));metadataRevision=10;
 await act(async()=>{await probe.commit((state:any)=>({...state,rooms:{synthetic:'BLOCKED'}}),{conflictRecovery:'DEFER_AUTOMATIC'}).catch(()=>{})});
 establishClientSecurity({...f.user,id:'different-account'},f.profile);
 expect(()=>probe.acceptCanonical(envelope(10))).toThrow('Reload saved House');
 await expect(probe.commit((state:any)=>state)).rejects.toThrow('Access changed');expect(putCount).toBe(1);
});
it('a legacy rejection still produces only one automatic intent after recovery and permits a genuinely changed intent',async()=>{
 await act(async()=>{renderer=create(root())});await settled(()=>expect(house.sync.status).toBe('SYNCED'));
 const readFetch=fetch;vi.stubGlobal('fetch',vi.fn(async(input:string,init?:RequestInit)=>{
  if(init?.method==='PUT'){putCount++;return Response.json({error:'Synthetic legacy rejection',current:envelope()},{status:409})}
  return readFetch(input,init);
 }));
 f.toolsSync={status:'SYNCED'};await render();await settled(()=>expect(house.sync.status).toBe('SYNCED'));expect(putCount).toBe(1);
 for(let i=0;i<4;i++)await render();await act(async()=>{await vi.advanceTimersByTimeAsync(30000)});expect(putCount).toBe(1);
 f.tools={...f.tools,scheduleAssignments:[{...f.tools.scheduleAssignments[0],end:'20:00'}]};await render();await settled(()=>expect(house.sync.status).toBe('SYNCED'));expect(putCount).toBe(2);
});
it('successful automatic roster updates preserve more than250 audit records and a genuinely changed shift can save once more',async()=>{
 await act(async()=>{renderer=create(root())});await settled(()=>expect(house.sync.status).toBe('SYNCED'));
 const readFetch=fetch;let saved=canonical();
 vi.stubGlobal('fetch',vi.fn(async(input:string,init?:RequestInit)=>{
  if(init?.method==='PUT'){
   putCount++;const body=JSON.parse(String(init.body));expect(body.expectedRevision).toBe(8+putCount);expect(body.houseDelta.collections.auditTrail.removeIds).toEqual([]);
   const writable=prepareHouseStateForWrite(saved,masterAccessProfile);saved={...saved,...applyHouseDelta(writable,body.houseDelta)} as typeof saved;
   return Response.json({...envelope(9+putCount),state:saved});
  }
  return readFetch(input,init);
 }));
 f.toolsSync={status:'SYNCED'};await render();await settled(()=>expect(house.sync.status).toBe('SYNCED'));expect(putCount).toBe(1);expect(house.state.auditTrail).toHaveLength(551);expect(house.state.auditTrail.slice(1)).toEqual(canonical().auditTrail);
 await render();expect(putCount).toBe(1);
 f.tools={...f.tools,scheduleAssignments:[{...f.tools.scheduleAssignments[0],end:'20:00'}]};await render();await settled(()=>expect(house.sync.status).toBe('SYNCED'));expect(putCount).toBe(2);expect(house.state.auditTrail).toHaveLength(552);expect(house.state.auditTrail.slice(2)).toEqual(canonical().auditTrail);
});
it('an ambiguous lost reply does not replay the same automatic intent when normal polling later confirms state',async()=>{
 await act(async()=>{renderer=create(root())});await settled(()=>expect(house.sync.status).toBe('SYNCED'));
 const readFetch=fetch;vi.stubGlobal('fetch',vi.fn(async(input:string,init?:RequestInit)=>{if(init?.method==='PUT'){putCount++;throw new TypeError('Synthetic lost reply')}return readFetch(input,init)}));
 f.toolsSync={status:'SYNCED'};await render();await settled(()=>expect(house.sync.status).toBe('OFFLINE'));expect(putCount).toBe(1);
 await act(async()=>{await vi.advanceTimersByTimeAsync(30000)});expect(house.sync.status).toBe('SYNCED');await render();expect(putCount).toBe(1);
});
it('revoked property access during a save clears retained source instead of accepting metadata as authority',async()=>{
 await act(async()=>{renderer=create(<Probe/>)});await settled(()=>expect(probe.sync.status).toBe('SYNCED'));requests=[];f.profile={...masterAccessProfile,properties:[]};
 await act(async()=>{await probe.commit((state:any)=>({...state,rooms:{synthetic:'BLOCKED'}}),{conflictRecovery:'DEFER_AUTOMATIC'}).catch(()=>{})});
 expect(probe.sync.status).toBe('RESTRICTED');expect(broad()).toHaveLength(0);expect(putCount).toBe(1);
});
