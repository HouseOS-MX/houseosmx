import {operatingDateFor} from '@/domain/operating-day';
import {applyCaseTransition} from '@/domain/guest-case-lifecycle';
import type {GuestCase} from '@/domain/types';
import {captureAuthenticatedActor,withHumanAttribution} from '@/server/human-attribution-context';
vi.mock('@/server/person-model',()=>({canonicalPersonForUser:async()=>({id:'person-synthetic-warning'})}));
import {beforeAll,beforeEach,afterAll,afterEach,it,expect,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import type {PGlite} from '@electric-sql/pglite';
import {database,house,seed,snapshot} from './helpers/front-desk-bounded-save-fixture';
import {getSharedDocumentRaw,saveSharedDocument,readHouseForVerbalWarning} from '@/server/house-store';
let db:PGlite,mode:'normal'|'lost'|'denied'|'malformed'|'conflict',writes:string[];let bodyBytes:number[];
beforeAll(async()=>{db=await database(false);await db.exec(readFileSync('database/proposals/house_retained_audit_save.sql','utf8'))},30000);
afterAll(()=>db?.close());
const fixture=()=>({...house(),auditTrail:Array.from({length:280},(_,i)=>({id:'OLD-'+i,record:'x'.repeat(1000)})),extraUnknown:{preserved:true}});
beforeEach(async()=>{
 await db.exec('truncate houseos_shared_documents,houseos_operational_events');await seed(db,fixture());mode='normal';writes=[];bodyBytes=[];
 for(const key of ['VERCEL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'])vi.stubEnv(key,'');
 vi.stubEnv('SUPABASE_URL','https://retained-audit.synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_SYNTHETIC_ONLY');
 vi.spyOn(console,'info').mockImplementation(()=>{});vi.spyOn(console,'error').mockImplementation(()=>{});
 vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit={})=>{
  if(!url.startsWith('https://retained-audit.synthetic.invalid/rest/v1/'))throw Error('Non-fixture network denied');
  const resource=url.split('/rest/v1/')[1];
  if(resource==='rpc/houseos_get_operational_house')return Response.json((await db.query<any>("select jsonb_build_object('scope',scope,'revision',revision,'state',state_json-'developmentTaskArchive','updatedAt',updated_at,'updatedBy',updated_by) doc from houseos_shared_documents where scope='house'")).rows[0].doc);
  if(init.method!=='POST')throw Error('Unexpected non-fixture read');
  writes.push(resource);bodyBytes.push(Buffer.byteLength(String(init.body)));const body=JSON.parse(String(init.body));
  if(mode==='denied')return Response.json({message:'Synthetic guard rejection'},{status:400});
  if(mode==='malformed')return Response.json({ok:true,retainedAudit:true,document:{scope:'house',revision:8,state:null}});
  if(mode==='conflict')await db.query("update houseos_shared_documents set revision=revision+1 where scope='house'");
  const result=resource==='rpc/houseos_save_house_retaining_audit'
   ?(await db.query<any>('select houseos_save_house_retaining_audit($1::jsonb,$2::jsonb,$3,$4) result',[JSON.stringify(body.p_state),JSON.stringify(body.p_audit_additions),body.p_expected_revision,body.p_updated_by])).rows[0].result
   :resource==='rpc/houseos_save_shared_document'?(await db.query<any>('select houseos_save_shared_document($1,$2::jsonb,$3,$4) result',[body.p_scope,JSON.stringify(body.p_state),body.p_expected_revision,body.p_updated_by])).rows[0].result:undefined;
  if(!result)throw Error('Unexpected write route');
  if(mode==='lost')throw new TypeError('Synthetic response lost after commit');
  return Response.json(result);
 }));
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs()});
const save=async()=>{const doc=(await getSharedDocumentRaw('house'))!,state=doc.state as ReturnType<typeof fixture>;return saveSharedDocument('house',{...state,rooms:{r1:'BLOCKED',r2:'UNKNOWN'}},doc.revision,'SYSTEM · Synthetic fixture')};
it('uses the real store attribution/read/CAS/SQL path once and restores the complete canonical receipt',async()=>{const saved=await save();expect(saved.ok).toBe(true);if(!saved.ok)throw Error('Expected save');expect(saved.document.state).toMatchObject({rooms:{r1:'BLOCKED',r2:'UNKNOWN'},auditTrail:fixture().auditTrail,extraUnknown:{preserved:true}});expect(writes).toEqual(['rpc/houseos_save_house_retaining_audit']);expect((await snapshot(db)).state_json.developmentTaskArchive).toEqual(house().developmentTaskArchive);expect((await getSharedDocumentRaw('house'))?.state).toEqual(saved.document.state)});
it('lost reply remains uncertain, never falls back or replays, and a separate authorized read finds the commit',async()=>{mode='lost';await expect(save()).rejects.toMatchObject({code:'SUPABASE_NETWORK_FAILURE'});expect(writes).toEqual(['rpc/houseos_save_house_retaining_audit']);mode='normal';const read=await getSharedDocumentRaw('house');expect(read?.revision).toBe(8);expect((read?.state as any).rooms.r2).toBe('UNKNOWN');expect(writes).toHaveLength(1)});
it.each(['denied','malformed'])('%s does not produce a confirmation or a second write',async kind=>{mode=kind as typeof mode;await expect(save()).rejects.toThrow();expect(writes).toEqual(['rpc/houseos_save_house_retaining_audit']);expect((await snapshot(db)).revision).toBe(7)});
it('a competing accepted revision returns the original conflict snapshot rather than applying stale edits',async()=>{mode='conflict';const result=await save();expect(result.ok).toBe(false);if(result.ok)throw Error('Expected conflict');expect(result.current?.revision).toBe(8);expect((result.current?.state as any).rooms).toEqual(house().rooms);expect(writes).toHaveLength(1)});
it('unsupported actual history edits select the original single CAS before dispatch',async()=>{const doc=(await getSharedDocumentRaw('house'))!,state=doc.state as ReturnType<typeof fixture>;const result=await saveSharedDocument('house',{...state,auditTrail:state.auditTrail.slice(1)},doc.revision,'SYSTEM · Synthetic fixture');expect(result.ok).toBe(true);expect(writes).toEqual(['rpc/houseos_save_shared_document'])});

const user={id:'synthetic-operator',userCode:'23',displayName:'Synthetic Reception',role:'Reception',active:true,createdAt:'2026-09-07T12:00:00Z'};
const original:GuestCase={id:'first',time:user.createdAt,guest:'Synthetic',reservationID:'synthetic-stay',category:'Guest Conduct & Safety',severity:'low',detail:'Synthetic conduct case',immediateAction:'Review the incident',guestOwner:'Front Desk',opsOwner:'Front Desk',status:'OPEN',
 conduct:{propertyId:'8335835769864192',reservationID:'synthetic-stay',offense:'NOISE_AFTER_QUIET_HOURS',offenseLabel:'Noise',qualifiers:{},policyLevel:1,classificationState:'POLICY_ASSIGNED',description:'Original observation',reportingActor:{id:user.id,displayName:user.displayName},occurredAt:user.createdAt,createdAt:user.createdAt,managementNotification:'FRONT_DESK',requiredActions:['Record warning'],evidenceReferences:[],witnessReferences:[],actionsTaken:[],outcome:'OPEN',previousIncidentIds:[],blacklistReview:'NOT_REQUIRED'}};

it.each(['accepted','conflicting'] as const)('the actual current warning writer uses one bounded retained-audit CAS and preserves every prior record (%s)',async outcome=>{
 const source={...fixture(),operatingDate:operatingDateFor(),guestCases:[structuredClone(original),{...structuredClone(original),id:'sibling'}]};await db.exec('truncate houseos_shared_documents,houseos_operational_events');await seed(db,source);
 const result=await withHumanAttribution(async()=>{captureAuthenticatedActor(user);const bound=await readHouseForVerbalWarning(original.id);const next=applyCaseTransition(original,{type:'RECORD_VERBAL_WARNING',note:'Spoke directly with the guest.'},{operationId:'bounded-warning',expectedVersion:0},user,'2026-12-02T18:00:00Z');if(outcome==='conflicting')mode='conflict';return bound.save(next,user.displayName)})();
 expect(writes).toEqual(['rpc/houseos_save_house_retaining_audit']);expect(bodyBytes[0]).toBeLessThan(20000);expect(result.ok).toBe(outcome==='accepted');
 const after=await snapshot(db);expect(after.state_json.auditTrail).toEqual(source.auditTrail);expect(after.state_json.payments).toEqual(source.payments);expect(after.state_json.developmentTaskArchive).toEqual(source.developmentTaskArchive);expect(after.state_json.extraUnknown).toEqual(source.extraUnknown);expect(after.state_json.guestCases[1]).toEqual(source.guestCases[1]);
 if(result.ok){expect(after.revision).toBe(8);expect(after.state_json.guestCases[0].lifecycleHistory.at(-1)).toMatchObject({operationId:'bounded-warning',actorId:user.id,actorName:user.displayName});const reread=await getSharedDocumentRaw('house');expect(reread?.revision).toBe(8);expect((reread?.state as any).guestCases[0]).toEqual(after.state_json.guestCases[0]);}
 else{expect(result.current?.revision).toBe(8);expect(after.state_json.guestCases[0]).toEqual(source.guestCases[0]);}
 expect(writes).toHaveLength(1);
});
