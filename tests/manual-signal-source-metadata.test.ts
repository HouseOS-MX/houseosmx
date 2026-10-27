import {createHash} from 'node:crypto';
import {afterAll,beforeAll,beforeEach,expect,it,vi} from 'vitest';
import type {PGlite} from '@electric-sql/pglite';
import {fixtureDatabase,reset,registration,OWNER,MANAGER} from './manual-signals-fixture';
import {fixtureRest} from './manual-signals-rest';
import {rolePermissions,type AccessProfile,type Position} from '@/config/access/permissions';
import {expandPermissionCompatibility} from '@/config/access/permission-compat';
import {APPROVED_SOURCE_CORRECTION_ID,SOURCE_METADATA_CORRECTION,projectSourceMetadata,type CorrectionEvent} from '@/server/manual-signal-source-metadata';
const context=vi.hoisted(()=>({user:null as any,profile:null as AccessProfile|null}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'isolated-correction-session'})})}));
vi.mock('@/server/house-store',()=>({sessionUser:async()=>context.user}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:async()=>context.profile}));
vi.mock('@/server/identity-audit',()=>({identityAuditFields:async(user:any)=>({actorUserId:user.id,actorName:user.displayName,actorUserCode:user.userCode,actorRole:user.role})}));
import {GET,POST} from '@/app/api/operations/manual-signals/route';
let db:PGlite,record:any,receipt:CorrectionEvent;
const command='A-GUEST-SIGNALS-02-CORRECT-RELEASE';
function role(name:Position){context.user={id:name==='Owner'?OWNER:MANAGER,displayName:'Synthetic '+name,userCode:'01',role:name,active:true,createdAt:''};context.profile={id:'fixture',label:name,mode:'ROLE',properties:['8335835769864192'],permissions:expandPermissionCompatibility(rolePermissions[name])};}
const get=(id?:string)=>GET(new Request('http://localhost/api/operations/manual-signals'+(id?'?id='+id:'')));
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
async function insertReceipt(event:CorrectionEvent=receipt){await db.query('insert into houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,signal_id,standard_id,payload_json) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)',[event.id,event.occurred_at,event.property_id,event.event_type,event.source,event.source_ref,event.entity_type,event.entity_id,event.actor,event.signal_id,event.standard_id,JSON.stringify(event.payload_json)]);}
beforeAll(async()=>{db=await fixtureDatabase();},30000);
afterAll(async()=>{await db.close();vi.unstubAllGlobals();vi.unstubAllEnvs();});
beforeEach(async()=>{
 await reset(db);role('Owner');vi.stubEnv('SUPABASE_URL','http://manual-signals.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_isolated_fixture');vi.stubGlobal('fetch',(u:any,i:any)=>fixtureRest(db,u,i));
 const registrationCommand=registration();registrationCommand.source={...registrationCommand.source,stayMonth:null};registrationCommand.issues=registrationCommand.issues.slice(0,1);
 const response=await POST(new Request('http://localhost/api/operations/manual-signals',{method:'POST',headers:{origin:'http://localhost',host:'localhost'},body:JSON.stringify({...registrationCommand,expectedActorId:OWNER})}));expect(response.status).toBe(200);record=(await response.json()).records[0];
 receipt={id:APPROVED_SOURCE_CORRECTION_ID,occurred_at:'2026-10-27T23:40:12.237Z',event_type:SOURCE_METADATA_CORRECTION,property_id:'8335835769864192',entity_type:'MANUAL_SIGNAL_SOURCE',entity_id:record.source.id,source_ref:record.source.id,source:'HOUSE_OS_CONTROL',actor:'Codex via authenticated Supabase administration MCP / database role postgres',signal_id:record.signal.id,standard_id:record.signal.standard_id,payload_json:{schemaVersion:1,sourceId:record.source.id,signalId:record.signal.id,standardId:record.signal.standard_id,field:'stayMonth',originalValue:null,correctedValue:'2026-10',reason:'Verified omission during initial manual registration.',sourceTextSha256:hash(record.source.payload_json.source.text),sourceEventSha256:'a'.repeat(64),command,executedAt:'2026-10-27T23:40:12.237Z',authorization:{authorizedBy:'HOUSE OS CONTROL',reference:command},executor:{kind:'AUTOMATED_AGENT',name:'Codex',connection:'authenticated Supabase administration MCP',databaseRole:'postgres',sessionRole:'postgres'},evidenceReference:{kind:'RETAINED_REVIEW_SOURCE',sourceId:record.source.id,artifact:'A-GUEST-SIGNALS-02R/review-source-verification.json',verifiedStayMonth:'2026-10'}}};
});
it('projects a separate effective month in workspace and fresh detail while preserving every original source, Signal, excerpt and registration receipt',async()=>{
 const beforeSource=(await db.query('select to_jsonb(e) row from houseos_operational_events e where id=$1',[record.source.id])).rows[0];
 await insertReceipt();
 for(let refresh=0;refresh<2;refresh++){
  const response=await get(record.signal.id);expect(response.status).toBe(200);const detail=(await response.json()).detail;
  expect(detail.source.effectiveMetadata.stayMonth).toBe('2026-10');expect(detail.source.effectiveMetadata.correction.id).toBe(APPROVED_SOURCE_CORRECTION_ID);
  expect(detail.source.payload_json).toEqual(record.source.payload_json);expect(detail.source.payload_json.source.stayMonth).toBeNull();expect(detail.signal).toEqual(record.signal);expect(detail.evidenceExcerpt).toBe(record.evidenceExcerpt);expect(detail.history).toEqual(record.history);
 }
 const workspace=(await(await get()).json()).workspace;expect(workspace.sources[0].effectiveMetadata.stayMonth).toBe('2026-10');
 expect((await db.query('select to_jsonb(e) row from houseos_operational_events e where id=$1',[record.source.id])).rows[0]).toEqual(beforeSource);
 expect((await db.query('select id from houseos_operational_events where event_type=$1',[SOURCE_METADATA_CORRECTION])).rows).toHaveLength(1);
});
it.each(['General Manager','Operations Manager'] as Position[])('independently reads the same audited metadata through an authorized %s account',async name=>{await insertReceipt();role(name);const response=await get(record.signal.id);expect(response.status).toBe(200);const result=await response.json();expect(result.actorUserId).toBe(MANAGER);expect(result.detail.source.effectiveMetadata.correction.authorizedBy).toBe('HOUSE OS CONTROL');});
it.each(['Reception','Front Desk Lead','Bar','Bar Manager','Volunteer','Cleaning Lead'] as Position[])('does not read correction provenance or private evidence for %s',async name=>{await insertReceipt();role(name);const fetch=vi.fn((u:any,i:any)=>fixtureRest(db,u,i));vi.stubGlobal('fetch',fetch);for(const id of [undefined,record.signal.id]){const response=await get(id);expect(response.status).toBe(403);expect(await response.text()).not.toContain(APPROVED_SOURCE_CORRECTION_ID);}expect(fetch).not.toHaveBeenCalled();});
it('denies unauthenticated, wrong-property and permission-stripped reads before touching the ledger',async()=>{await insertReceipt();context.user=null;expect((await get()).status).toBe(401);role('Owner');context.profile!.properties=['other'];expect((await get(record.signal.id)).status).toBe(403);role('Owner');context.profile!.permissions=['OPERATIONS_VIEW'];expect((await get(record.signal.id)).status).toBe(403);});
it('never accepts a client correction command or turns additional client values into a ledger mutation',async()=>{const response=await POST(new Request('http://localhost/api/operations/manual-signals',{method:'POST',headers:{origin:'http://localhost',host:'localhost'},body:JSON.stringify({operationId:crypto.randomUUID(),expectedActorId:OWNER,action:'CORRECT_SOURCE_METADATA',sourceId:record.source.id,correctedValue:'2026-10'})}));expect(response.status).toBe(400);expect((await db.query('select id from houseos_operational_events where event_type=$1',[SOURCE_METADATA_CORRECTION])).rows).toHaveLength(0);});
it('keeps a source with no correction exactly unchanged and does not invent an effective month',async()=>{const result=(await(await get(record.signal.id)).json()).detail;expect(result.source).toEqual(record.source);expect(result.source.effectiveMetadata).toBeUndefined();});
it('fails closed on duplicate receipts instead of choosing a newest event',async()=>{await insertReceipt();await insertReceipt({...receipt,id:'99999999-9999-4999-8999-999999999999'});for(const id of [undefined,record.signal.id]){const response=await get(id);expect(response.status).toBe(503);expect(await response.text()).toContain('could not be verified');}});
it.each([
 ['receipt identity',{id:'99999999-9999-4999-8999-999999999999'}],['entity type',{entity_type:'MANUAL_SIGNAL'}],['source reference',{source_ref:'unrelated'}],['untrusted source',{source:'CLIENT'}],['unverified executor',{actor:'Mario'}],['Signal relation',{signal_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}],
] as const)('rejects conflicting %s in the canonical correction envelope',async(_label,change)=>{await insertReceipt({...receipt,...change});expect((await get(record.signal.id)).status).toBe(503);});
it.each([
 ['schema',{schemaVersion:2}],['source',{sourceId:'unrelated'}],['field',{field:'text'}],['original value',{originalValue:'2026-09'}],['effective value',{correctedValue:'2026-11'}],['source hash',{sourceTextSha256:'f'.repeat(64)}],['provenance',{command:'UNKNOWN'}],['authorization',{authorization:{authorizedBy:'unverified',reference:command}}],['executor',{executor:{kind:'CLIENT'}}],['evidence',{evidenceReference:{kind:'INFERRED'}}],['timestamp',{executedAt:'2026-10-01T00:00:00Z'}],
] as const)('rejects inconsistent %s without returning invented effective metadata',async(_label,change)=>{await insertReceipt({...receipt,payload_json:{...receipt.payload_json,...change}});expect((await get(record.signal.id)).status).toBe(503);});
it('rejects wrong-property receipts and modified original evidence in the projection',()=>{const original={...record.source,event_type:'MANUAL_SIGNAL_SOURCE_RECORDED',property_id:'8335835769864192',entity_type:'MANUAL_SIGNAL_SOURCE',entity_id:record.source.id};expect(()=>projectSourceMetadata(original,[{...receipt,property_id:'other'}],[record.signal])).toThrow('could not be verified');expect(()=>projectSourceMetadata({...original,payload_json:{...original.payload_json,source:{...original.payload_json.source,text:'Changed evidence'}}},[receipt],[record.signal])).toThrow('could not be verified');expect(()=>projectSourceMetadata({...original,payload_json:{...original.payload_json,source:{...original.payload_json.source,stayMonth:'2026-09'}}},[receipt],[record.signal])).toThrow('could not be verified');});
