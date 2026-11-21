import {readFileSync,writeFileSync} from 'node:fs';
import {spawnSync,spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {beforeAll,beforeEach,afterAll,afterEach,expect,it,vi} from 'vitest';
import {resultsFixture,resultEventIds} from './fixtures/recurring-results';
import type {ToolsState,EventDepartmentWork} from '@/domain/tools';
import type {HumanActorAttribution} from '@/domain/human-attribution';
const cookie=vi.hoisted(()=>({token:'isolated-owner-session'}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:cookie.token})})}));
import {GET,PATCH} from '@/app/api/events/[id]/execution/route';
import {prepareEventActionAttribution} from '@/server/event-execution-atomic';
import {attributeHumanWrite} from '@/server/human-attribution-writer';
import {withApapachoLivePolicy} from '@/config/properties/apapacho-live-policy';
import {GET as oldGET,PATCH as oldPATCH} from './fixtures/event-execution-route-483';

const runtime=JSON.parse(readFileSync('.isolated/postgres/runtime.json','utf8'));
const base='http://127.0.0.1:55533/rest/v1/',eventId=resultEventIds[1];
const bin=runtime.psql;
const ids={owner:'11111111-1111-4111-8111-111111111111',lead:'22222222-2222-4222-8222-222222222222',viewer:'33333333-3333-4333-8333-333333333333'};
const users=Object.entries(ids).map(([kind,id],i)=>({id,user_code:String(81+i),display_name:`Synthetic ${kind}`,role:kind==='owner'?'Owner':'Volunteer',pin_salt:'synthetic',pin_hash:'synthetic',active:true,created_at:'2026-01-01T00:00:00Z'}));
const literal=(v:unknown)=>"'"+JSON.stringify(v).replaceAll("'","''")+"'::jsonb";
function sql(q:string){const r=spawnSync(bin,['-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','55531','-U','event_fixture','-d','postgres'],{input:q,encoding:'utf8',windowsHide:true,maxBuffer:32*1024*1024,env:{...process.env,PGCLIENTENCODING:'UTF8'}});if(r.status!==0)throw Error(r.stderr||r.error?.message);return r.stdout.trim();}
const stored=()=>JSON.parse(sql("select jsonb_build_object('state',state_json,'revision',revision) from public.houseos_shared_documents where scope='tools'")) as {state:ToolsState;revision:number};
const journal=()=>Number(sql("select count(*) from public.houseos_operational_events where event_type='SHARED_DOCUMENT_COMMITTED' and source_ref='tools'"));
const realFetch=globalThis.fetch;
const rest=async(resource:string,body?:unknown,token=runtime.serviceRoleTestToken)=>{const r=await realFetch(base+resource,{...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)}),headers:{Authorization:'Bearer '+token,'content-type':'application/json'}});const text=await r.text();return{status:r.status,body:text?JSON.parse(text):null};};
const snapshot=async(userId=ids.owner)=>(await rest('rpc/houseos_get_event_execution',{p_event_id:eventId,p_user_id:userId})).body;
const actor=(s:any):HumanActorAttribution=>({actorUserId:s.user.id,...(s.people.length===1&&(!s.people[0].userCode||s.people[0].userCode===s.user.userCode)?{actorPersonId:s.people[0].id}:{}),actorName:s.user.displayName,actorUserCode:s.user.userCode,actorRole:s.user.role});
function command(s:any,index=0,patch:Partial<EventDepartmentWork>={status:'DONE'}){const a=s.plan.departmentWork[index];return{p_event_id:eventId,p_user_id:s.user.id,p_expected:{event:s.event,plan:{id:s.plan.id,eventId:s.plan.eventId,status:s.plan.status},people:s.people,authority:s.authority},p_expected_action:a,p_patch:patch,p_actor:actor(s),p_attributed_action:prepareEventActionAttribution(s.plan,a,patch,actor(s))};}
const context=()=>({params:Promise.resolve({id:eventId})});
const save=(action:EventDepartmentWork,patch:unknown)=>PATCH(new Request('http://isolated.invalid/',{method:'PATCH',body:JSON.stringify({actionId:action.id,expectedAction:action,patch})}),context());
const read=()=>GET(new Request('http://isolated.invalid/'),context());
let initial:ToolsState;const evidence:{case:string;passed:boolean}[]=[];
function passed(name:string){evidence.push({case:name,passed:true})}
beforeAll(()=>{
 expect(runtime.classification).toBe('DISPOSABLE LOCAL SYNTHETIC ONLY');expect(runtime.host).toBe('127.0.0.1');
 for(const k of Object.keys(process.env))if(/SUPABASE|CLOUDBEDS|PARROT|VERCEL|DATABASE_URL|^PG[A-Z]/.test(k))vi.stubEnv(k,'');
 vi.stubEnv('SUPABASE_URL','http://127.0.0.1:55533');vi.stubEnv('SUPABASE_SECRET_KEY',runtime.serviceRoleTestToken);vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','true');
 initial=resultsFixture();initial.people=users.map(u=>({id:'person-'+u.id,authUserId:u.id,userCode:u.user_code,name:u.display_name,active:true,primaryFunction:'Activities',functions:['Activities'],phone:'',availability:'',notes:''}));
 initial.calendarEvents[1].eventLeadPersonId='person-'+ids.lead;
 initial.eventPlans[1].departmentWork!.push({...initial.eventPlans[1].departmentWork![0],id:'second-action'});
 const historian={actorUserId:'synthetic-historian',actorName:'Synthetic Historian',actorUserCode:'90',actorRole:'General Manager'};
 (initial as ToolsState&{humanAttribution:unknown}).humanAttribution={created:historian};initial.eventPlans[1].humanAttribution={created:historian};
 initial.eventPlans[1].departmentWork!.forEach(a=>{a.humanAttribution={observedBy:historian,retainedEvidence:historian};});
 (initial as any).protectedUnknown={history:['Synthetic retained history'],timestamp:'2026-01-01T00:00:00Z'};
});
beforeEach(()=>{
 vi.setSystemTime(new Date('2026-11-21T05:00:00.000Z'));cookie.token='isolated-owner-session';
 sql('truncate public.houseos_sessions,public.houseos_users,public.houseos_shared_documents,public.houseos_operational_events cascade;');
 for(const u of users){sql(`insert into public.houseos_users select * from jsonb_populate_record(null::public.houseos_users,${literal(u)});`);const kind=Object.keys(ids).find(k=>ids[k as keyof typeof ids]===u.id);sql(`insert into public.houseos_sessions values('${randomUUID()}','${createHash('sha256').update('isolated-'+kind+'-session').digest('hex')}','${u.id}','2099-01-01',now());`);}
 const assignments=Object.fromEntries(['lead','viewer'].map(k=>[ids[k as keyof typeof ids],{userId:ids[k as keyof typeof ids],permissions:k==='lead'?['EVENT_CHECKLIST_EXECUTE']:['EVENTS_VIEW'],properties:['8335835769864192']} ]));
 sql(`insert into public.houseos_shared_documents values('tools',10,${literal(initial)},now(),'Synthetic seed'),('access',20,${literal({assignments})},now(),'Synthetic seed');`);
});
afterEach(()=>vi.unstubAllGlobals());
afterAll(()=>{writeFileSync('.isolated/postgres/case-evidence.json',JSON.stringify({classification:'Actual disposable PostgreSQL 17.11 and PostgREST 14.5; synthetic only',evidence},null,2));vi.useRealTimers();vi.unstubAllEnvs()});

it('executes the actual authenticated route, durable receipt, independent GET and journal under service-role ACL',async()=>{
 const before=stored(),response=await save(before.state.eventPlans[1].departmentWork![0],{status:'DONE',observation:'Synthetic durable completion'});
 expect(response.status).toBe(200);const receipt=await response.json(),fresh=await (await read()).json();expect(fresh.plan).toEqual(receipt.plan);expect(fresh.revision).toBe(11);expect(journal()).toBe(2);
 expect(stored().state.eventPlans[0]).toEqual(before.state.eventPlans[0]);expect(stored().state.standards).toEqual(before.state.standards);expect((stored().state as any).protectedUnknown).toEqual((before.state as any).protectedUnknown);
 const action=receipt.plan.departmentWork[0];expect(action.humanAttribution.observedBy.actorUserId).toBe(ids.owner);expect(action.observedAt).toBe('2026-11-21T05:00:00.000Z');passed('authenticated route/receipt/fresh GET/unchanged sources/journal');
});

it('commits different actions in the SAME plan concurrently without global-revision retries or dropped history',async()=>{
 const s=await snapshot(),lead=await snapshot(ids.lead),a=command(s,0,{status:'DONE'}),b=command(lead,1,{status:'BLOCKED',blockedReason:'Synthetic reason'});
 const results=await Promise.all([rest('rpc/houseos_commit_event_action',a),rest('rpc/houseos_commit_event_action',b)]);
 expect(results.map(r=>r.status)).toEqual([200,200]);expect(results.every(r=>r.body.ok===true)).toBe(true);
 const fresh=stored();expect(fresh.revision).toBe(12);expect(fresh.state.eventPlans[1].departmentWork!.map(a=>a.status)).toEqual(['DONE','BLOCKED']);
 expect(fresh.state.eventPlans[1].departmentWork!.map(a=>a.humanAttribution!.updated.actorUserId)).toEqual([ids.owner,ids.lead]);expect(journal()).toBe(3);passed('real concurrent same-plan independent actions / distinct immutable actors');
});

it('rejects one of two simultaneous same-action attempts without duplicate durable revisions',async()=>{
 const s=await snapshot();const results=await Promise.all([rest('rpc/houseos_commit_event_action',command(s,0,{observation:'Attempt A'})),rest('rpc/houseos_commit_event_action',command(s,0,{observation:'Attempt B'}))]);
 expect(results.filter(r=>r.body.ok===true)).toHaveLength(1);expect(results.find(r=>!r.body.ok)!.body.kind).toBe('ACTION_CONFLICT');expect(stored().revision).toBe(11);expect(journal()).toBe(2);passed('same-action conflict/exactly one journal revision');
});

it('coexists with an old full-Tools writer: stale CAS rejects and a fresh retry retains the new action',async()=>{
 const before=stored(),s=await snapshot();expect((await rest('rpc/houseos_commit_event_action',command(s))).body.ok).toBe(true);
 const old=await rest('rpc/houseos_save_shared_document',{p_scope:'tools',p_state:{...before.state,exportHistory:[]},p_expected_revision:10,p_updated_by:'Synthetic old writer'});expect(old.body.ok).toBe(false);
 const current=stored();const retry=await rest('rpc/houseos_save_shared_document',{p_scope:'tools',p_state:{...current.state,exportHistory:[{id:'synthetic-export'}]},p_expected_revision:current.revision,p_updated_by:'Synthetic old writer'});
 expect(retry.body.ok).toBe(true);expect(stored().state.eventPlans[1].departmentWork![0].status).toBe('DONE');expect(journal()).toBe(3);passed('actual old full-writer stale CAS/fresh retry coexistence');
});

function holdTransaction(expression:string){
 let ready!:()=>void,fail!:(error:Error)=>void;const locked=new Promise<void>((ok,no)=>{ready=ok;fail=no});
 const p=spawn(bin,['-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p','55531','-U','event_fixture','-d','postgres'],{windowsHide:true,env:{...process.env,PGCLIENTENCODING:'UTF8'}});let stdout='',stderr='';
 p.stdout.on('data',b=>{stdout+=b;if(stdout.includes('EVENT_FIXTURE_LOCK_HELD'))ready()});p.stderr.on('data',b=>stderr+=b);
 const finished=new Promise<void>((ok,no)=>{p.on('error',e=>{fail(e);no(e)});p.on('exit',code=>{if(code){const e=Error(stderr);fail(e);no(e)}else ok()})});
 p.stdin.end(`begin;do $$declare r jsonb;begin r:=${expression};if r->>'ok'<>'true' then raise exception 'Fixture writer failed';end if;end$$;\n\\echo EVENT_FIXTURE_LOCK_HELD\nselect pg_sleep(0.3);commit;`);
 return{locked,finished};
}

it.each(['new-first','old-first'] as const)('coexists with a genuinely overlapping old full-Tools transaction, %s',async order=>{
 const before=stored(),s=await snapshot(),c=command(s);
 const oldState={...before.state,exportHistory:[{id:'synthetic-old-writer'}]};
 const oldExpression=`public.houseos_save_shared_document('tools',${literal(oldState)},10,'Synthetic old writer')`;
 const newExpression=`public.houseos_commit_event_action('${eventId}','${ids.owner}',${literal(c.p_expected)},${literal(c.p_expected_action)},${literal(c.p_patch)},${literal(c.p_actor)},${literal(c.p_attributed_action)})`;
 const held=holdTransaction(order==='new-first'?newExpression:oldExpression);await held.locked;
 const reply=order==='new-first'?await rest('rpc/houseos_save_shared_document',{p_scope:'tools',p_state:oldState,p_expected_revision:10,p_updated_by:'Synthetic old writer'}):await rest('rpc/houseos_commit_event_action',c);
 await held.finished;
 expect(reply.body.ok).toBe(order==='old-first');expect(stored().state.eventPlans[1].departmentWork![0].status).toBe('DONE');
 if(order==='old-first'){expect(stored().state.exportHistory).toEqual(oldState.exportHistory);expect(stored().revision).toBe(12);expect(journal()).toBe(3)}
 else{expect(stored().revision).toBe(11);expect(journal()).toBe(2)}passed('overlapping old/new writers, lock order/no deadlock: '+order);
});

it.each(['status-only','observation','no-op'] as const)('matches existing attribution and exact unrelated values for %s',async kind=>{
 const before=stored(),s=await snapshot();const patch=kind==='status-only'?{status:'DONE' as const}:kind==='observation'?{observation:'New observation'}:{};
 const c=command(s,0,patch);const response=await rest('rpc/houseos_commit_event_action',c);expect(response.body.ok).toBe(true);
 const next=structuredClone(before.state);next.eventPlans[1].departmentWork![0]={...c.p_expected_action,...patch};
 if(kind==='observation'){next.eventPlans[1].departmentWork![0].observedAt='2026-11-21T05:00:00.000Z';next.eventPlans[1].departmentWork![0].observedBy=c.p_actor.actorName;}
 expect(stored().state).toEqual(attributeHumanWrite('tools',before.state,next,c.p_actor,true));passed('full original attribution equivalence: '+kind);
});

it('keeps original authors and generic legacy clock behavior byte-equivalent',async()=>{
 const state=stored().state,a=state.eventPlans[1].departmentWork![0] as any;
 a.createdBy='Synthetic original creator';a.generatedBy='Synthetic original generator';a.actor='Synthetic old actor';a.verifier='Synthetic old verifier';
 sql(`update public.houseos_shared_documents set state_json=${literal(state)} where scope='tools';`);
 const s=await snapshot(),c=command(s,0,{status:'DONE'}),before=stored();expect((await rest('rpc/houseos_commit_event_action',c)).body.ok).toBe(true);
 const next=structuredClone(before.state);next.eventPlans[1].departmentWork![0].status='DONE';expect(stored().state).toEqual(attributeHumanWrite('tools',before.state,next,c.p_actor,true));passed('legacy original-author and clock/provenance equivalence');
});

it('gives an independently authorized lead the same saved truth and denies a viewer',async()=>{
 const a=stored().state.eventPlans[1].departmentWork![0];expect((await save(a,{status:'DONE'})).status).toBe(200);const owner=await (await read()).json();
 cookie.token='isolated-lead-session';const lead=await read();expect(lead.status).toBe(200);expect(await lead.json()).toEqual(owner);
 cookie.token='isolated-viewer-session';expect((await read()).status).toBe(403);expect((await save(a,{status:'DONE'})).status).toBe(403);expect(stored().revision).toBe(11);passed('independent authorized readback / denied view-only access');
});

it.each(['archived-event','archived-plan','revoked-lead','revoked-actor','revoked-permission'] as const)('rejects %s without an action or audit revision',async change=>{
 const s=await snapshot(change==='revoked-lead'?ids.lead:ids.owner),c=command(s),state=stored().state;
 if(change==='archived-event')state.calendarEvents[1].status='ARCHIVED';
 if(change==='archived-plan')state.eventPlans[1].status='ARCHIVED';
 if(change==='revoked-lead')delete state.calendarEvents[1].eventLeadPersonId;
 if(change==='revoked-actor')sql(`update public.houseos_users set active=false where id='${ids.owner}';`);
 else if(change==='revoked-permission')sql(`update public.houseos_shared_documents set revision=revision+1,state_json=jsonb_set(state_json,array['assignments','${ids.owner}'],${literal({userId:ids.owner,permissions:['EVENTS_VIEW'],properties:['8335835769864192']})}) where scope='access';`);
 else sql(`update public.houseos_shared_documents set revision=revision+1,state_json=${literal(state)} where scope='tools';`);
 const before=stored(),count=journal();const reply=await rest('rpc/houseos_commit_event_action',c);expect(reply.body.ok).toBe(false);expect(stored()).toEqual(before);expect(journal()).toBe(count);
 if(change==='revoked-lead')cookie.token='isolated-lead-session';
 expect((await save(c.p_expected_action,{status:'DONE'})).status).toBe(change.startsWith('archived')?409:change==='revoked-actor'?401:403);passed('safe rejection: '+change);
});

it('reauthorizes an explicitly rejected context once; a revoked assignment cannot ride the old snapshot',async()=>{
 cookie.token='isolated-lead-session';const a=stored().state.eventPlans[1].departmentWork![0];let writes=0;
 vi.stubGlobal('fetch',async(input:string,init?:RequestInit)=>{
  if(String(input).includes('/houseos_commit_event_action')){writes++;if(writes===1)sql(`update public.houseos_shared_documents set revision=revision+1,state_json=jsonb_set(state_json,array['assignments','${ids.lead}'],${literal({userId:ids.lead,permissions:['EVENTS_VIEW'],properties:['8335835769864192']})}) where scope='access';`);}
  return realFetch(input,init);
 });
 expect((await save(a,{status:'DONE'})).status).toBe(403);expect(writes).toBe(1);expect(stored().revision).toBe(10);expect(journal()).toBe(1);passed('context rejection/fresh permission denial, no replay');
});

it('never replays a lost response and finds the committed result on independent reopening',async()=>{
 const a=stored().state.eventPlans[1].departmentWork![0];let writes=0;
 vi.stubGlobal('fetch',async(input:string,init?:RequestInit)=>{const response=await realFetch(input,init);if(String(input).includes('/houseos_commit_event_action')){writes++;expect(response.ok).toBe(true);throw new TypeError('Synthetic response lost AFTER commit');}return response;});
 expect((await save(a,{status:'DONE'})).status).toBe(503);expect(writes).toBe(1);expect(stored().revision).toBe(11);expect(journal()).toBe(2);
 expect((await (await read()).json()).plan.departmentWork[0].status).toBe('DONE');expect((await save(a,{status:'DONE'})).status).toBe(409);expect(writes).toBe(1);passed('real commit/lost HTTP response/no automatic or duplicate replay/fresh read');
});

it('fails closed on unavailable storage before commit without manufacturing a receipt',async()=>{
 const before=stored();vi.stubGlobal('fetch',async(input:string,init?:RequestInit)=>{if(String(input).includes('/houseos_commit_event_action'))throw new TypeError('Synthetic unavailable write transport');return realFetch(input,init)});
 expect((await save(before.state.eventPlans[1].departmentWork![0],{status:'DONE'})).status).toBe(503);expect(stored()).toEqual(before);expect(journal()).toBe(1);passed('unavailable storage before write, no false receipt');
});

it.each(['owner','provenance','actor'] as const)('rejects a forged %s in a direct privileged contract call',async forgery=>{
 const s=await snapshot(),c=command(s);if(forgery==='owner')c.p_attributed_action.owner='Forged owner';
 if(forgery==='provenance')delete c.p_attributed_action.humanAttribution!.retainedEvidence;
 if(forgery==='actor')c.p_actor.actorUserId=ids.viewer;
 const before=stored(),response=await rest('rpc/houseos_commit_event_action',c);expect(response.status>=400||response.body.ok===false).toBe(true);expect(stored()).toEqual(before);expect(journal()).toBe(1);passed('forgery rejected: '+forgery);
});

it('denies anonymous/authenticated RPC and direct-table access with existing RLS intact',async()=>{
 const s=await snapshot(),c=command(s);
 for(const token of ['',runtime.authenticatedTestToken])for(const resource of ['rpc/houseos_get_event_execution','rpc/houseos_commit_event_action','houseos_shared_documents?scope=eq.tools']){
  const response=await rest(resource,resource.startsWith('rpc/houseos_get')?{p_event_id:eventId,p_user_id:ids.owner}:resource.startsWith('rpc/')?c:undefined,token);expect([401,403]).toContain(response.status);
 }
 expect(stored().revision).toBe(10);passed('real PostgREST/RLS unauthorized RPC and table denials');
});

it('measures actual old/new routes against the same large synthetic document and overlapping independent saves',async()=>{
 const large=withApapachoLivePolicy(structuredClone(initial)) as ToolsState;let n=1729;
 const words=['synthetic','setup','confirmed','history','lighting','handoff','chairs','music','welcome','readiness','check','equipment','evidence','preserved','department','completion'];
 const text=(length:number)=>{let t='';while(t.length<length){n=(Math.imul(n,1664525)+1013904223)>>>0;t+=words[n%words.length]+' '+String(n%10000)+' ';}return t.slice(0,length)};
 for(let i=0;i<131;i++)large.eventPlans.push({...structuredClone(initial.eventPlans[0]),id:'synthetic-history-plan-'+i,eventId:'synthetic-history-event-'+i,notes:text(34000)});
 for(let i=0;i<162;i++)large.calendarEvents.push({...initial.calendarEvents[0],id:'synthetic-history-event-'+i,title:text(650)});
 (large as any).syntheticUntouched=text(800000);
 const proof:any[]=[];
 for(const [name,patchRoute,getRoute,resource] of [['released483',oldPATCH,oldGET,'houseos_save_shared_document'],['candidate',PATCH,GET,'houseos_commit_event_action']] as const){
  sql(`update public.houseos_shared_documents set state_json=${literal(large)},revision=10 where scope='tools';`);
  const counts={managedRequests:0,writeCalls:0,requestBytes:0,responseBytes:0};let aligned=0,release!:()=>void;const ready=new Promise<void>(resolve=>release=resolve);
  vi.stubGlobal('fetch',async(input:string,init?:RequestInit)=>{
   expect(String(input).startsWith('http://127.0.0.1:55533/')).toBe(true);counts.managedRequests++;counts.requestBytes+=Buffer.byteLength(String(init?.body||''));
   if(String(input).includes('/'+resource)){counts.writeCalls++;aligned++;if(aligned===2)release();if(aligned<=2)await ready;}
   const response=await realFetch(input,init),readText=response.text.bind(response);response.text=async()=>{const value=await readText();counts.responseBytes+=Buffer.byteLength(value);return value};return response;
  });
  const before=stored(),actions=before.state.eventPlans[1].departmentWork!,start=performance.now();
  const writes=await Promise.all(actions.map((a,index)=>patchRoute(new Request('http://isolated.invalid/',{method:'PATCH',body:JSON.stringify({actionId:a.id,expectedAction:a,patch:{status:'DONE',observation:'Synthetic completion '+index}})}),context())));
  expect(writes.map(r=>r.status)).toEqual([200,200]);const receipts=await Promise.all(writes.map(r=>r.json())),writeMs=performance.now()-start;
  const readStart=performance.now(),fresh=await Promise.all([getRoute(new Request('http://isolated.invalid/'),context()),getRoute(new Request('http://isolated.invalid/'),context())]);
  expect(fresh.map(r=>r.status)).toEqual([200,200]);const canonical=await Promise.all(fresh.map(r=>r.json()));const confirmedMs=performance.now()-start,readbacksMs=performance.now()-readStart;
  expect(canonical[0].plan).toEqual(canonical[1].plan);expect(canonical[0].plan.departmentWork.map((a:any)=>a.status)).toEqual(['DONE','DONE']);expect(stored().revision).toBe(12);
  expect(stored().state.eventPlans.filter(p=>p.id.startsWith('synthetic-history'))).toEqual(before.state.eventPlans.filter(p=>p.id.startsWith('synthetic-history')));
  proof.push({name,classification:'REAL LOCAL PG17.11/PostgREST14.5 and actual route; synthetic, not hosted/device acceptance',logicalDocumentBytes:Number(sql("select octet_length(state_json::text)from public.houseos_shared_documents where scope='tools'")),...counts,twoConfirmedWritesMs:writeMs,independentReadbacksMs:readbacksMs,confirmedMs,revisions:receipts.map(r=>r.revision),startAlignmentBarrier:'First two writes align only to reproduce overlapping snapshots; no artificial network delay'});
  vi.unstubAllGlobals();
 }
 expect(proof[0].writeCalls).toBe(3);expect(proof[1].writeCalls).toBe(2);expect(proof[1].requestBytes).toBeLessThan(proof[0].requestBytes/100);expect(proof[1].responseBytes).toBeLessThan(proof[0].responseBytes/10);
 writeFileSync('.isolated/postgres/performance-comparison.json',JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));passed('real HTTP/database overlap performance and byte comparison; no hosted claim');
});
