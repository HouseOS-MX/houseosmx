import {withApapachoLivePolicy} from '@/config/properties/apapacho-live-policy';
import {projectSharedRead} from './helpers/project-shared-read';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({docs:{} as Record<string,any>,rows:[] as any[],events:[] as any[],calls:[] as string[],delay:0,queue:{} as any,today:{} as any,failAudit:false,conflicts:0}));
const io=async(name:string)=>{f.calls.push(name);if(f.delay)await new Promise(r=>setTimeout(r,f.delay));};
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic'})})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>{await io('access');return{permissions:'ALL',properties:['8335835769864192']}},permissionDenied:()=>Response.json({error:'denied'},{status:403})}));
vi.mock('@/server/house-store',()=>({
 readSharedDocumentFields:async(scope:string,fields:readonly string[])=>{await io('fields:'+scope);return projectSharedRead({scope,revision:f.docs[scope]?.revision||0,state:structuredClone(f.docs[scope]?.state||{})},fields)},
 storageMode:()=> 'sqlite',
 sessionUser:async()=>{await io('session');return{id:'synthetic',displayName:'Synthetic Cleaner',userCode:'98'}},
 getSharedDocument:async(scope:string)=>{await io('read:'+scope);return structuredClone(f.docs[scope]||null)},
 getSharedDocumentsRaw:async(scopes:string[])=>{await io('read:tools+work+lifecycle');return new Map(scopes.filter(scope=>f.docs[scope]).map(scope=>[scope,structuredClone(f.docs[scope])]))},
 saveSharedDocument:async(scope:string,state:any,revision:number)=>{await io('cas:'+scope);if((f.docs[scope]?.revision||0)!==revision){f.conflicts++;return{ok:false,document:structuredClone(f.docs[scope])}}const doc={scope,state:structuredClone(state),revision:revision+1};f.docs[scope]=doc;return{ok:true,document:structuredClone(doc)}},
}));
vi.mock('@/server/cloudbeds-operations',()=>({getCloudbedsOperationsQueue:async()=>{await io('operations');return f.queue},getCloudbedsOperationsContext:async()=>{await io('operations');return{queue:f.queue,today:f.today}}}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:async()=>{await io('today');return f.today}}));
vi.mock('@/server/binding-store',()=>({
 listAllRequirements:async(input:any)=>{await io('requirements');return structuredClone(f.rows.filter(r=>!input.sourceRefs||input.sourceRefs.includes(r.sourceRef)))},
 getRequirementById:async(id:string)=>{await io('requirement:id');return structuredClone(f.rows.find(r=>r.id===id)||null)},
 getRequirementByKey:async(key:string)=>{await io('requirement:key');return structuredClone(f.rows.find(r=>r.key===key)||null)},
 upsertRequirement:async(row:any)=>{await io('requirement:save');f.rows=f.rows.map(r=>r.id===row.id?structuredClone(row):r);return structuredClone(row)},
 appendOperationalEvent:async(event:any)=>{await io('audit:'+event.eventType);if(f.failAudit)throw Error('Synthetic durable audit unavailable');f.events.push(structuredClone(event))},
}));
import {POST} from '@/app/api/housekeeping/work/route';
import {cloudbedsCandidates} from '@/server/requirement-engine';
import {applyRequirementLifecycleAction} from '@/server/requirement-lifecycle-service';
const date='2026-10-01',asOf='2026-10-01T18:00:00Z';
const post=(action:string,id='A')=>POST(new Request('https://synthetic.invalid/api/housekeeping/work',{method:'POST',body:JSON.stringify({date,workId:id,action})}));
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(asOf));
 f.delay=0;f.calls=[];f.rows=[];f.events=[];f.failAudit=false;f.conflicts=0;
 f.docs={house:{revision:1,state:{operatingDate:date,rooms:{},guestCases:[]}},tools:{revision:1,state:{people:[],standards:[],scheduleAssignments:[]}},['housekeeping-'+date]:{revision:1,state:{}},'requirement-lifecycle-v1':{revision:1,state:{controls:{}}}};
 f.queue={date,asOf,sourceFreshness:'LIVE',housekeepingAvailable:true,turnover:['A','B'].map(id=>({id,kind:'TURNOVER',ownerFunction:'Cleaning',roomID:'UNIT-'+id,houseRoomId:'room-1',mappingConfidence:'EXACT_ID',workReleased:true,roomOccupied:false,sourceObservedAt:asOf,reservationID:'synthetic-'+id,roomName:'Synthetic bed '+id,outcome:'Physically clean the bed',priority:'NORMAL'})),arrivalReadiness:[]};
 f.today={data:{date,asOf,property:{id:'8335835769864192'},counts:{housekeepingAvailable:true},housekeeping:[],inHouse:[]},sync:{freshness:'LIVE',syncedAt:asOf}};
 f.docs.tools.state=withApapachoLivePolicy(f.docs.tools.state);
 f.rows=f.queue.turnover.map((item:any)=>({...cloudbedsCandidates(item,{status:'OPEN',evidence:[]},f.docs.tools.state,false)[0],id:'REQ-'+item.id}));
});
afterEach(()=>vi.useRealTimers());
it.each(['START','SUBMIT','START','SUBMIT','START','SUBMIT'])('profiles the real route, B2 classifier, lifecycle CAS and selected engine for %s',async action=>{
 if(action==='SUBMIT')f.docs['housekeeping-'+date].state.A={status:'IN_PROGRESS',evidence:[],updatedBy:'Synthetic Cleaner'};
 f.delay=Number(process.env.C3F_IO_DELAY_MS||0);const started=performance.now(),response=await post(action),total=performance.now()-started;
 expect(response.status).toBe(200);expect((await response.json()).committed).toBe(true);
 expect(f.docs['housekeeping-'+date].state.A.status).toBe(action==='START'?'IN_PROGRESS':'SUBMITTED');
 if(action==='SUBMIT')expect(f.rows[0].status).toBe('WAITING_VERIFICATION');
 console.info('C3F_PROFILE '+JSON.stringify({action,totalMs:Math.round(total),ioDelayMs:f.delay,calls:f.calls,timing:response.headers.get('Server-Timing')}));
},15000);
it('actual lifecycle and work CAS preserve overlapping independent STARTs and awaited audit',async()=>{
 f.delay=1;expect((await Promise.all([post('START','A'),post('START','B')])).map(r=>r.status)).toEqual([200,200]);
 expect(f.conflicts).toBeGreaterThan(0);expect(f.docs['housekeeping-'+date].state).toMatchObject({A:{status:'IN_PROGRESS'},B:{status:'IN_PROGRESS'}});
 expect(Object.keys(f.docs['requirement-lifecycle-v1'].state.controls)).toHaveLength(2);
 expect(f.events.filter(e=>e.eventType==='REQUIREMENT_ACKNOWLEDGE')).toHaveLength(2);expect(f.events.filter(e=>e.eventType==='REQUIREMENT_START_ACTION')).toHaveLength(2);
});
it('audit failure prevents work success',async()=>{f.failAudit=true;expect((await post('START')).status).toBe(503);expect(f.docs['housekeeping-'+date].state.A).toBeUndefined()});
it('ordinary lifecycle responses never expose the shared controls document',async()=>{
 const result=await applyRequirementLifecycleAction('REQ-A',{type:'ACKNOWLEDGE'},{id:'synthetic',name:'Synthetic Cleaner'});
 expect(Object.keys(result).sort()).toEqual(['control','requirement']);
});
it('request-local reuse preserves original lifecycle clocks, actor, provenance and evidence',async()=>{
 const control={requirementId:'REQ-A',dependencyIds:[],firstAcknowledgedAt:asOf,firstAcknowledgedBy:'Original actor',firstActionAt:asOf,firstActionBy:'Original actor',updatedAt:asOf};
 f.docs['requirement-lifecycle-v1'].state.controls['REQ-A']=control;f.rows[0].evidenceIds=['retained-evidence'];const created=f.rows[0].createdAt;
 expect((await post('START')).status).toBe(200);expect(f.docs['requirement-lifecycle-v1'].state.controls['REQ-A']).toEqual(control);
 expect(f.rows[0].createdAt).toBe(created);expect(f.events.some(e=>e.eventType==='REQUIREMENT_ACKNOWLEDGE')).toBe(false);
});
it('actual START and SUBMIT overlap preserves evidence and independent verification demand',async()=>{
 f.delay=1;f.docs['housekeeping-'+date].state.B={status:'IN_PROGRESS',evidence:[],updatedBy:'Synthetic Cleaner'};
 expect((await Promise.all([post('START','A'),post('SUBMIT','B')])).map(r=>r.status)).toEqual([200,200]);
 expect(f.docs['housekeeping-'+date].state).toMatchObject({A:{status:'IN_PROGRESS'},B:{status:'SUBMITTED'}});expect(f.rows.find(r=>r.id==='REQ-B').status).toBe('WAITING_VERIFICATION');
});
