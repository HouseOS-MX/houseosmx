import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {randomUUID} from 'node:crypto';
import {bathroomRequirement} from '@/domain/w35-condition';
import type {AccessProfile} from '@/config/access/permissions';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),requirements:new Map<string,any>(),events:[] as any[],files:new Map<string,Uint8Array>(),user:{id:'synthetic-reporter',displayName:'Synthetic Reporter'} as any,profile:null as any,save:vi.fn(),store:vi.fn(),read:vi.fn(),provider:vi.fn(),managed:false,appendFails:false,failPayments:false}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'synthetic-only'})})}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>f.profile}));
vi.mock('@/server/data-access',()=>({authorizeDataAccess:async()=>!f.user?{response:Response.json({error:'Sign in'},{status:401})}:!f.profile?.permissions.includes('HOUSEKEEPING_VIEW')?{response:Response.json({error:'Denied'},{status:403})}:{user:f.user,profile:f.profile}}));
vi.mock('@/server/house-store',()=>({sessionUser:async()=>f.user,getSharedDocument:async(s:string)=>structuredClone(f.docs.get(s)??null),readSharedDocumentFields:async(s:string,fields:string[])=>{if(s==='house'&&f.failPayments)throw Error('Synthetic unavailable');const d=f.docs.get(s);return d?{...d,state:Object.fromEntries(fields.map(k=>[k,structuredClone(d.state[k])]))}:null},saveSharedDocument:async(s:string,state:any,revision:number)=>{f.save(s,state);if((f.docs.get(s)?.revision??0)!==revision)return{ok:false};const document={state:structuredClone(state),revision:revision+1};f.docs.set(s,document);return{ok:true,document}}}));
vi.mock('@/server/binding-store',()=>({getRequirementById:async(id:string)=>structuredClone(f.requirements.get(id)??null),getRequirementByKey:async(key:string)=>structuredClone([...f.requirements.values()].find(r=>r.key===key)??null),listAllRequirements:async(o:any={})=>structuredClone([...f.requirements.values()].filter(r=>(!o.source||r.source===o.source)&&(!o.propertyId||r.propertyId===o.propertyId)&&(!o.activeOnly||!['VERIFIED','CANCELLED','SUPERSEDED'].includes(r.status)))),upsertRequirement:async(r:any)=>{f.requirements.set(r.id,structuredClone(r));return r},listOperationalEvents:async(o:any)=>structuredClone(f.events.filter(e=>(!o.requirementId||e.requirementId===o.requirementId)&&(!o.entityType||e.entityType===o.entityType)&&(!o.entityId||e.entityId===o.entityId)).slice(0,o.limit||250)),appendOperationalEvent:async(e:any)=>{const row={...e,id:e.id||randomUUID(),occurredAt:new Date().toISOString()};f.events.unshift(structuredClone(row));return row},appendOperationalEventOnce:async(e:any)=>{if(f.appendFails)throw Error('Synthetic receipt unavailable');const prior=f.events.find(x=>x.propertyId===e.propertyId&&x.eventType===e.eventType&&x.entityType===e.entityType&&x.entityId===e.entityId);if(prior)return structuredClone(prior);const row={...e,occurredAt:new Date().toISOString()};f.events.unshift(structuredClone(row));return row}}));
vi.mock('@/server/current-requirement-demand',()=>({getCurrentRequirementPopulation:async()=>{f.provider();throw Error('Forbidden provider path')}}));
vi.mock('@/server/cloudbeds-sync',()=>({getCanonicalCloudbedsToday:async()=>{f.provider();throw Error('Forbidden provider path')}}));
vi.mock('@/server/requirement-engine',()=>({getRequirementDetail:async(id:string)=>structuredClone(f.requirements.get(id)??null),getRequirementQueue:async()=>[...f.requirements.values()],housekeepingGovernanceMigrationPending:()=>false,stayoverRequirementCandidates:()=>[]}));
vi.mock('@/server/requirement-lifecycle-service',()=>({applyRequirementLifecycleAction:vi.fn()}));
vi.mock('@/server/evidence-store',async(importOriginal)=>{const actual=await importOriginal<typeof import('@/server/evidence-store')>();return{validEvidencePath:(p:string)=>!p.includes('..')&&!p.startsWith('/')&&/^[a-zA-Z0-9._/-]+$/.test(p),storeEvidence:async(i:any)=>{if(f.managed)return actual.storeEvidence(i);f.store(i);const path=`${i.date}/${i.workId}/${randomUUID()}-synthetic.png`;f.files.set(path,new Uint8Array(i.bytes));return{id:randomUUID(),name:i.name,path,contentType:i.contentType,size:i.bytes.byteLength,uploadedAt:new Date().toISOString(),uploadedBy:i.uploadedBy}},readEvidence:async(p:string)=>{if(f.managed)return actual.readEvidence(p);f.read(p);if(!f.files.has(p))throw Error('Missing photo');return{bytes:f.files.get(p)!,contentType:'image/png'}}};});
import {readBathroomConditions,addBathroomPhoto,linkBathroomRequest} from '@/server/bathroom-condition-followup';
import {GET,POST} from '@/app/api/housekeeping/condition/route';
import {GET as photoGET,POST as photoPOST} from '@/app/api/housekeeping/condition/photos/route';
const propertyId='8335835769864192',reportId='synthetic-bathroom-report',repairId='synthetic-repair';
const reader=(permissions:string[]=['HOUSEKEEPING_VIEW','CLEANING_UPDATE','CLEANING_SUBMIT','MAINTENANCE_VIEW','OPERATIONS_VIEW','MONEY_CONTROL'])=>({id:'synthetic-profile',mode:'USER',properties:[propertyId],permissions}) as AccessProfile;
const png=()=>new File([new Uint8Array([137,80,78,71,13,10,26,10,1,2,3,4])],'synthetic.png',{type:'image/png'});
const photoRequest=(uploadId=randomUUID(),id=reportId,file=png())=>{const form=new FormData();form.set('requirementId',id);form.set('uploadId',uploadId);form.set('file',file);return new Request('https://synthetic.invalid/api/housekeeping/condition/photos',{method:'POST',body:form})};
const command=(body:any)=>POST(new Request('https://synthetic.invalid/api/housekeeping/condition',{method:'POST',body:JSON.stringify(body)}));
const read=(id?:string)=>GET(new Request(`https://synthetic.invalid/api/housekeeping/condition${id?'?report='+id:''}`));
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-16T20:00:00Z'));vi.clearAllMocks();f.docs.clear();f.requirements.clear();f.events=[];f.files.clear();f.managed=false;f.appendFails=false;f.failPayments=false;f.user={id:'synthetic-reporter',displayName:'Synthetic Reporter'};f.profile=reader();
 f.requirements.set(reportId,bathroomRequirement({id:reportId,propertyId,observationId:'synthetic-observation',location:'Synthetic bathroom',problemClass:'DRAINAGE',detail:'Synthetic drain fails its functional test',createdAt:'2026-11-16T18:00:00Z'}));
 f.docs.set('tools',{revision:1,state:{standards:[],checklists:[],people:[{id:'synthetic-person',name:'Synthetic Cleaner'}],maintenanceTickets:[{id:repairId,title:'Synthetic drainage repair',sourceRequirementId:reportId,owner:'Maintenance',status:'OPEN',defectImpact:'BLOCKING',reportedAt:'2026-11-16T18:00:00Z',due:'',evidence:[],detail:'Synthetic drain',area:'Synthetic bathroom',problemClass:'DRAINAGE',severity:'URGENT'}]}});
 f.docs.set('requirement-lifecycle-v1',{revision:1,state:{controls:{[reportId]:{requirementId:reportId,dependencyIds:[],updatedAt:'2026-11-16T19:00:00Z',transfer:{previousPersonId:undefined,nextPersonId:'synthetic-person',acceptedAt:'2026-11-16T19:00:00Z'}}}}});
 f.docs.set('house',{revision:7,state:{payments:[{id:'PR-synthetic',propertyId,status:'APPROVED',vendor:'Private synthetic vendor',amount:500,requester:{id:f.user.id,name:f.user.displayName}}],cashRequests:[{id:'CR-synthetic',status:'REQUESTED',amountRequested:50}],otherPreserved:{value:1}}});
 f.events.push({id:'synthetic-report-event',occurredAt:'2026-11-16T18:00:00Z',propertyId,eventType:'BATHROOM_CONDITION_FAILED',entityType:'OTHER',entityId:'synthetic-bathroom',requirementId:reportId,actor:'Synthetic Reporter',payload:{}});
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.unstubAllEnvs();});
it('saves through the real managed storage boundary and canonical receipt, then finds the same photo after reopening as another authorized reader',async()=>{
 f.managed=true;
 vi.stubEnv('SUPABASE_URL','https://synthetic-storage.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic_not_a_credential');vi.stubEnv('HOUSEOS_EVIDENCE_BUCKET','synthetic-private-evidence');
 const objects=new Map<string,Uint8Array>(),calls:{url:string;method:string}[]=[];
 vi.stubGlobal('fetch',vi.fn(async(input:string|URL|Request,init?:RequestInit)=>{
  const url=String(input),method=init?.method||'GET';if(!url.startsWith('https://synthetic-storage.invalid/'))throw Error('Non-synthetic request forbidden');calls.push({url,method});
  if(url.endsWith('/bucket/synthetic-private-evidence'))return Response.json({statusCode:'404',code:'NoSuchBucket',error:'NoSuchBucket',message:'Bucket not found'},{status:400});
  if(url.endsWith('/bucket')){expect(JSON.parse(String(init?.body)).public).toBe(false);return Response.json({});}
  if(method==='POST'){expect(init?.headers).toMatchObject({'x-upsert':'false'});objects.set(url.split('/object/')[1],new Uint8Array(init?.body as Uint8Array));return Response.json({});}
  const bytes=objects.get(url.split('/object/authenticated/')[1]);if(!bytes)return new Response(null,{status:404});return new Response(bytes.slice().buffer as ArrayBuffer,{headers:{'content-type':'image/png'}});
 }));
 const before=structuredClone(f.requirements.get(reportId)),tools=structuredClone(f.docs.get('tools')),id=randomUUID();
 expect((await photoPOST(photoRequest(id))).status).toBe(201);
 const first=await(await read(reportId)).json();expect(first.followups[0].photos).toHaveLength(1);expect(first.followups[0].photos[0].uploadId).toBe(id);
 f.user={id:'synthetic-second-reader',displayName:'Synthetic Second Reader'};f.profile=reader(['HOUSEKEEPING_VIEW']);
 const reopened=await(await read(reportId)).json();expect(reopened.followups[0].photos).toEqual(first.followups[0].photos);
 const binary=await photoGET(new Request(`https://synthetic.invalid/api/housekeeping/condition/photos?requirementId=${reportId}&uploadId=${id}`));
 expect(binary.status).toBe(200);expect(binary.headers.get('cache-control')).toBe('private, no-store');expect(new Uint8Array(await binary.arrayBuffer())).toEqual(new Uint8Array(await png().arrayBuffer()));
 expect((await photoPOST(photoRequest())).status).toBe(403);expect(calls).toHaveLength(4);
 f.user={id:'synthetic-reporter',displayName:'Synthetic Reporter'};f.profile=reader();
 expect((await photoPOST(photoRequest(id))).status).toBe(201);expect(calls).toHaveLength(4);
 expect(f.events.filter(e=>e.eventType==='BATHROOM_CONDITION_PHOTO_ADDED')).toHaveLength(1);expect(f.requirements.get(reportId)).toEqual(before);expect(f.docs.get('tools')).toEqual(tools);expect(f.provider).not.toHaveBeenCalled();
});
it('GET reads saved ownership/repair/blockers without Standard writes, synchronization or provider calls',async()=>{
 const response=await read(),data=await response.json();expect(response.status).toBe(200);expect(data.followups[0]).toMatchObject({owner:{name:'Synthetic Cleaner',function:'Cleaning'},blockingRepairs:1,canVerify:false,repairs:[{id:repairId,status:'OPEN',assignedTo:null,due:null}],requests:{state:'AVAILABLE',items:[]}});expect(f.save).not.toHaveBeenCalled();expect(f.provider).not.toHaveBeenCalled();
});
it.each([null,reader(['BAR_VIEW']),{...reader(),properties:['other']}])('denies missing/unrelated access before photo storage or data disclosure',async profile=>{
 f.profile=profile;if(!profile)f.user=null;expect((await read()).status).toBe(profile?403:401);expect((await photoPOST(photoRequest())).status).toBe(profile?403:401);expect(f.store).not.toHaveBeenCalled();
});
it('view-only readers can read authorized photos but cannot upload or link a request',async()=>{
 const id=randomUUID();expect((await photoPOST(photoRequest(id))).status).toBe(201);f.profile=reader(['HOUSEKEEPING_VIEW']);
 expect((await photoGET(new Request(`https://synthetic.invalid/api/housekeeping/condition/photos?requirementId=${reportId}&uploadId=${id}`))).status).toBe(200);
 expect((await photoPOST(photoRequest())).status).toBe(403);expect((await command({action:'LINK_REQUEST',requirementId:reportId,requestId:'PR-synthetic'})).status).toBe(403);
});
it('retains photo bytes/receipt through repeat reads and second authorized user, without changing repair or condition state',async()=>{
 const original=structuredClone(f.requirements.get(reportId)),tools=structuredClone(f.docs.get('tools')),id=randomUUID();const response=await photoPOST(photoRequest(id));expect(response.status).toBe(201);const saved=await response.json();expect(saved.photo.uploadId).toBe(id);
 expect((await read()).status).toBe(200);expect((await(await read()).json()).followups[0].photos).toHaveLength(1);f.user={id:'synthetic-second',displayName:'Synthetic Second'};const reloaded=await(await read()).json();expect(reloaded.followups[0].photos[0].uploadId).toBe(id);
 expect((await photoGET(new Request(`https://synthetic.invalid/api/housekeeping/condition/photos?requirementId=${reportId}&uploadId=${id}`))).status).toBe(200);expect(f.requirements.get(reportId)).toEqual(original);expect(f.docs.get('tools')).toEqual(tools);expect(reloaded.followups[0].canVerify).toBe(false);
});
it('same-intent retry reuses the saved photo and rejects changed file/person/target identifiers',async()=>{
 const id=randomUUID();await photoPOST(photoRequest(id));expect((await photoPOST(photoRequest(id))).status).toBe(201);expect(f.store).toHaveBeenCalledTimes(1);expect(f.events.filter(e=>e.eventType==='BATHROOM_CONDITION_PHOTO_ADDED')).toHaveLength(1);
 expect((await photoPOST(photoRequest(id,reportId,new File([new Uint8Array([137,80,78,71,13,10,26,10,9])],'other.png',{type:'image/png'})))).status).toBe(409);f.user={id:'synthetic-other',displayName:'Synthetic Other'};expect((await photoPOST(photoRequest(id))).status).toBe(409);expect(f.store).toHaveBeenCalledTimes(1);
});
it('a known photo identifier/path cannot authorize another report, property or arbitrary evidence',async()=>{
 const id=randomUUID();await photoPOST(photoRequest(id));const another={...f.requirements.get(reportId),id:'other-report',key:'other-key',sourceRef:'bathroom-condition:other'};f.requirements.set(another.id,another);
 expect((await photoGET(new Request(`https://synthetic.invalid/api/housekeeping/condition/photos?requirementId=${another.id}&uploadId=${id}`))).status).toBe(409);expect(f.read).not.toHaveBeenCalled();
 f.requirements.set(reportId,{...f.requirements.get(reportId),propertyId:'other'});expect((await photoGET(new Request(`https://synthetic.invalid/api/housekeeping/condition/photos?requirementId=${reportId}&uploadId=${id}`))).status).toBe(404);
});
it.each([new File(['<svg/>'],'unsafe.svg',{type:'image/svg+xml'}),new File(['not a PNG'],'false.png',{type:'image/png'}),new File([new Uint8Array(3*1024*1024+1)],'large.png',{type:'image/png'})])('rejects unsupported, mislabeled or oversized photo before persistence',async file=>{expect((await photoPOST(photoRequest(randomUUID(),reportId,file))).status).toBe(400);expect(f.store).not.toHaveBeenCalled();});
it('does not claim photo success if the canonical attachment receipt cannot be saved',async()=>{f.appendFails=true;expect((await photoPOST(photoRequest())).status).toBe(503);expect(f.events.filter(e=>e.eventType==='BATHROOM_CONDITION_PHOTO_ADDED')).toHaveLength(0);expect((await(await read()).json()).followups[0].photos).toEqual([]);});
it('links an existing payment/cash request idempotently, reads live saved status and never edits financial records',async()=>{
 const house=structuredClone(f.docs.get('house'));for(const id of ['PR-synthetic','CR-synthetic']){expect((await command({action:'LINK_REQUEST',requirementId:reportId,requestId:id})).status).toBe(200);expect((await command({action:'LINK_REQUEST',requirementId:reportId,requestId:id})).status).toBe(200);}
 expect(f.docs.get('house')).toEqual(house);expect(f.save).not.toHaveBeenCalled();expect(f.events.filter(e=>e.eventType==='BATHROOM_REQUEST_LINKED')).toHaveLength(2);
 expect((await(await read()).json()).followups[0].requests.items).toEqual([{id:'PR-synthetic',kind:'PAYMENT',status:'APPROVED'},{id:'CR-synthetic',kind:'CASH',status:'REQUESTED'}]);f.docs.get('house').state.payments[0].status='SCHEDULED';expect((await(await read()).json()).followups[0].requests.items[0].status).toBe('SCHEDULED');
});
it('respects existing requester-only payment access and never infers relationships from text',async()=>{
 f.profile=reader(['HOUSEKEEPING_VIEW','CLEANING_UPDATE','PAYMENT_REQUEST_CREATE']);f.docs.get('house').state.payments.push({...f.docs.get('house').state.payments[0],id:'PR-private',requester:{id:'synthetic-other'},purpose:reportId});
 expect((await command({action:'LINK_REQUEST',requirementId:reportId,requestId:'PR-private'})).status).toBe(404);expect((await command({action:'LINK_REQUEST',requirementId:reportId,requestId:'CR-synthetic'})).status).toBe(404);
 expect((await(await read()).json()).followups[0].requests.items).toEqual([]);f.docs.get('house').state.payments[0].related=repairId;expect((await(await read()).json()).followups[0].requests.items).toEqual([{id:'PR-synthetic',kind:'PAYMENT',status:'APPROVED'}]);
});
it('does not expose financial or detailed Maintenance records to a Cleaning reader',async()=>{
 await linkBathroomRequest({requirementId:reportId,requestId:'PR-synthetic',profile:f.profile,actor:{id:f.user.id,name:f.user.displayName}});f.profile=reader(['HOUSEKEEPING_VIEW','CLEANING_UPDATE','CLEANING_SUBMIT']);const data=await(await read()).json();expect(data.followups[0].requests).toEqual({state:'RESTRICTED',items:[]});expect(data.followups[0].repairs).toEqual([]);expect(data.followups[0].blockingRepairs).toBe(1);expect(JSON.stringify(data)).not.toMatch(/Private synthetic vendor|PR-synthetic|500|Synthetic drainage repair/);
});
it('keeps unavailable request/ownership evidence explicit rather than inventing empty or clear state',async()=>{
 f.failPayments=true;expect((await(await read()).json()).followups[0].requests.state).toBe('UNAVAILABLE');expect((await command({action:'LINK_REQUEST',requirementId:reportId,requestId:'PR-synthetic'})).status).toBe(503);
 f.docs.get('tools').state.maintenanceTickets=undefined;expect((await read()).status).toBe(503);
});
it('repair submission does not allow acceptance; an authorized original reporter can verify after repair verification and reload its result',async()=>{
 const repair=f.docs.get('tools').state.maintenanceTickets[0];repair.status='SUBMITTED';expect((await command({action:'VERIFY',requirementId:reportId,note:'Synthetic physical functional re-check'})).status).toBe(409);
 f.docs.get('tools').state.maintenanceTickets[0].status='VERIFIED';expect((await(await read()).json()).followups[0].canVerify).toBe(true);expect((await command({action:'VERIFY',requirementId:reportId,note:'Synthetic physical functional re-check'})).status).toBe(200);
 expect(f.requirements.get(reportId)).toMatchObject({status:'VERIFIED',verification:{verifiedBy:'Synthetic Reporter',verifiedByUserId:'synthetic-reporter'}});expect((await(await read(reportId)).json()).requirements[0].status).toBe('VERIFIED');
});
