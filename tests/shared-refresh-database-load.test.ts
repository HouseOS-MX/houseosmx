import {writeFileSync} from 'node:fs';
import {AsyncLocalStorage} from 'node:async_hooks';
import {createHash} from 'node:crypto';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({context:null as import('node:async_hooks').AsyncLocalStorage<string>|null,users:new Map<string,string>(),revision:1,subscribers:new Set<any>(),requests:[] as Array<{resource:string;bytes:number}>,clientBytes:0,latencies:[] as number[],sentAt:0}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:f.context!.getStore()})})}));
vi.mock('@/server/backend-revision-bus',()=>({subscribeBackendRevisions:(subscriber:any)=>{f.subscribers.add(subscriber);queueMicrotask(()=>subscriber.status(true));return()=>f.subscribers.delete(subscriber);}}));
const scope='housekeeping-2026-11-03',state=()=>Object.fromEntries(Array.from({length:600},(_,i)=>['UNIT-'+i,{status:i===0&&f.revision>1?'SUBMITTED':'OPEN',evidence:[],updatedAt:'2026-11-03T15:00:00Z',updatedBy:'Synthetic'}]));
const summary=()=>({databaseRequests:f.requests.length,databaseResponseBytes:f.requests.reduce((n,r)=>n+r.bytes,0),resources:Object.fromEntries([...new Set(f.requests.map(r=>r.resource))].map(key=>[key,f.requests.filter(r=>r.resource===key).length])),clientResponseBytes:f.clientBytes});
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date','setTimeout','clearTimeout','setInterval','clearInterval']});vi.setSystemTime(new Date('2026-11-03T15:00:00Z'));
 vi.stubEnv('SUPABASE_URL','https://synthetic-database.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_SYNTHETIC_ONLY');
 f.revision=1;f.subscribers.clear();f.requests=[];f.clientBytes=0;f.latencies=[];
 f.context=new AsyncLocalStorage();for(let i=0;i<12;i++)f.users.set('eq.'+createHash('sha256').update('synthetic-session-'+i).digest('hex'),'synthetic-user-'+i);
 vi.stubGlobal('fetch',vi.fn(async(input:string|URL|Request)=>{
  const url=new URL(String(input));if(url.origin!=='https://synthetic-database.invalid')throw Error('Provider access forbidden in load fixture');
  const session=url.pathname.endsWith('houseos_sessions'),metadata=url.searchParams.get('select')==='scope,revision,updated_at,updated_by',access=url.searchParams.get('scope')==='eq.access';
  const selected=url.searchParams.get('select')?.split(',').filter(field=>field.includes(':state_json->'))??[];
  const records:Record<string,unknown>=state();
  const fields=selected.length?Object.fromEntries(selected.map(field=>{const [alias,key]=field.split(':state_json->');return [alias,records[key]??null]})):{state_json:records};
  const body=session?[{expires_at:'2099-01-01T00:00:00Z',user:{id:f.users.get(url.searchParams.get('token_hash')!),user_code:'98',display_name:'Synthetic Manager',role:'General Manager',pin_hash:'synthetic-hash',active:true,created_at:'2026-11-03T15:00:00Z'}}]:access?[]:[{scope,revision:f.revision,...(!metadata?fields:{}),updated_at:'2026-11-03T15:00:00Z',updated_by:'Synthetic'}];
  const text=JSON.stringify(body);f.requests.push({resource:session?'session':access?'access':metadata?'metadata':'canonical',bytes:Buffer.byteLength(text)});return new Response(text,{headers:{'content-type':'application/json'}});
 }));
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();});
async function consume(response:Response){expect(response.status).toBe(200);f.clientBytes+=Buffer.byteLength(await response.text());}
it('counts authenticated DB traffic, idle/reconnect costs and changed-record readback across server processes',async()=>{
 const rows:any[]=[];
 for(const [devices,processes] of [[1,1],[2,1],[12,3]]){
  vi.resetModules();const shared=await import('@/app/api/shared/[scope]/route');
  f.requests=[];f.clientBytes=0;
  // Released generic GET is unchanged; replay its exact 10-second client cadence.
  for(let tick=0;tick<=30;tick++)for(let i=0;i<devices;i++)await consume(await f.context!.run('synthetic-session-'+i,()=>shared.GET(new Request('https://houseos.invalid/api/shared/'+scope+(tick?'?metadata=1':'')),{params:Promise.resolve({scope})})));
  const baseline=summary();f.requests=[];f.clientBytes=0;
  const servers:any[]=[];for(let process=0;process<processes;process++){vi.resetModules();servers.push({stream:(await import('@/app/api/housekeeping/changes/route')).GET,record:(await import('@/app/api/housekeeping/work/route')).GET,shared:(await import('@/app/api/shared/[scope]/route')).GET});}
  const controllers:AbortController[]=[],drains:Promise<void>[]=[];let changed=0;
  const open=async(i:number)=>{
   const server=servers[i%processes],controller=new AbortController();controllers.push(controller);
   const response=await f.context!.run('synthetic-session-'+i,()=>server.stream(new Request('https://houseos.invalid/api/housekeeping/changes?date=2026-11-03',{signal:controller.signal})));expect(response.status).toBe(200);
   const reader=response.body!.getReader();drains.push((async()=>{while(true){const r=await reader.read();if(r.done)return;const text=new TextDecoder().decode(r.value);f.clientBytes+=r.value.length;if(text.includes('event: revision')&&text.includes('"revision":2')){await consume(await f.context!.run('synthetic-session-'+i,()=>server.record(new Request('https://houseos.invalid/api/housekeeping/work?date=2026-11-03&revision=2&id=UNIT-0'))));f.latencies.push(performance.now()-f.sentAt);changed++;}}})());
  };
  for(let i=0;i<devices;i++){await consume(await f.context!.run('synthetic-session-'+i,()=>servers[i%processes].shared(new Request('https://houseos.invalid/api/shared/'+scope),{params:Promise.resolve({scope})})));await open(i);}
  await vi.advanceTimersByTimeAsync(0);const initial=summary();
  // 55-second SSE lifetime + a representative 3-second native reconnect.
  for(let tick=0;tick<5;tick++){await vi.advanceTimersByTimeAsync(58000);for(let i=0;i<devices;i++)await open(i);await vi.advanceTimersByTimeAsync(0);}
  await vi.advanceTimersByTimeAsync(10000);const idle=summary();
  f.revision=2;f.sentAt=performance.now();for(const subscriber of f.subscribers)subscriber.change({scope,fromRevision:1,revision:2,keys:['UNIT-0']});
  await vi.waitFor(()=>expect(changed).toBe(devices));const afterChange=summary();
  controllers.forEach(c=>c.abort());await Promise.all(drains);
  rows.push({devices,processes,baseline,initial,candidateFiveMinuteIdle:idle,candidateAfterOneChange:afterChange,notificationCpuMs:{median:f.latencies.slice().sort((a,b)=>a-b)[Math.floor(f.latencies.length/2)],slowest:Math.max(...f.latencies)},note:'Actual server/auth/canonical code; synthetic HTTP responses and in-memory broker. Realtime internal SQL and network latency are NOT measured. Baseline cadence reconstructed from unchanged released GET and hook tests.'});
  expect(idle.resources.metadata).toBe(processes*6);expect(idle.databaseRequests).toBeLessThan(baseline.databaseRequests);expect(afterChange.resources.canonical-idle.resources.canonical).toBe(processes); // Existing in-flight reads coalesce within each process.
  f.revision=1;f.latencies=[];
 }
 const report={isolated:true,rows,sourceJobs:'Additional 8 coordination DB requests per executed property/source job, measured separately by interval tests; source adapter reads/writes remain workload dependent.',realtime:'One private join per warm server process; normal SSE reconnect within the grace window does not reopen it. Count internal Realtime authorization separately during authorized activation.'};
 if(process.env.REFRESH_LOAD_EVIDENCE)writeFileSync(process.env.REFRESH_LOAD_EVIDENCE,JSON.stringify(report,null,2));
 console.info('D311_DATABASE_LOAD '+JSON.stringify(report));
},30000);
