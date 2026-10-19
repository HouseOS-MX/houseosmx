import {afterEach,describe,expect,it,vi} from 'vitest';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRequirementIfAbsent,listAllRequirements,listRequirementsBySourceRefs,upsertRequirement} from '@/server/binding-store';
import type {Requirement} from '@/domain/requirement';
const candidate:Requirement={id:'00000000-0000-4000-8000-000000000001',key:'synthetic-turnover',propertyId:'P',source:'CLOUDBEDS',sourceRef:'turnover-synthetic',subjectType:'ROOM',subjectId:'synthetic-room',observation:'Synthetic',requiredOutcome:'Ready',priority:'NORMAL',status:'OPEN',ownerFunction:'Cleaning',policy:{source:'PUBLISHED_STANDARD',standardId:'std-cloudbeds-turnover',standardVersion:1,evidencePolicy:['INSPECTION'],verificationPolicy:'INDEPENDENT',independentVerification:true,deadlinePolicy:'SOURCE',escalationPolicy:[]},evidenceIds:[],createdAt:'2026-10-19T06:00:00Z',updatedAt:'2026-10-19T06:00:00Z'};
afterEach(()=>{const g=globalThis as any;g.__houseOsBindingDb?.close();delete g.__houseOsBindingDb;vi.unstubAllGlobals();vi.unstubAllEnvs()});
describe('create-only Requirement backing',()=>{
 it('uses the real SQLite unique constraint and retains a concurrently completed canonical row',async()=>{
  for(const key of ['SUPABASE_URL','SUPABASE_SECRET_KEY','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','VERCEL','HOUSEOS_REQUIRE_MANAGED_DB'])vi.stubEnv(key,'');
  vi.stubEnv('HOUSEOS_DB_PATH',path.join(mkdtempSync(path.join(tmpdir(),'c503-')),'isolated.sqlite'));
  const [a,b]=await Promise.all([createRequirementIfAbsent(candidate),createRequirementIfAbsent({...candidate,id:'00000000-0000-4000-8000-000000000002'})]);
  expect(Number(a.created)+Number(b.created)).toBe(1);expect(a.requirement.id).toBe(b.requirement.id);
  const verified={...a.requirement,status:'VERIFIED' as const,assignedPersonId:'synthetic-person',evidenceIds:['inspection'],verification:{result:'VERIFIED' as const,verifiedBy:'Synthetic verifier',verifiedAt:'2026-10-19T06:01:00Z'}};
  await upsertRequirement(verified);const retained=await createRequirementIfAbsent({...candidate,id:'00000000-0000-4000-8000-000000000003'});
  expect(retained.created).toBe(false);expect(retained.requirement).toEqual({...verified,relatedRequirementIds:[]});
  expect(await listAllRequirements({propertyId:'P'})).toHaveLength(1);
 });
 it('a fresh read does not reuse a pre-insert in-flight snapshot',async()=>{
  vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic');
  let release!:(r:Response)=>void;let first=true;const stored:any[]=[];
  const fetch=vi.fn(async(_url:string,init:RequestInit={})=>{
   if(init.method==='POST'){stored.push(JSON.parse(String(init.body)));return Response.json(stored);}
   if(first){first=false;return new Promise<Response>(resolve=>release=resolve)}
   return Response.json(stored);
  });vi.stubGlobal('fetch',fetch);
  const old=listAllRequirements({propertyId:'P'});await createRequirementIfAbsent(candidate);
  const fresh=await listAllRequirements({propertyId:'P',fresh:true});expect(fresh[0].id).toBe(candidate.id);
  release(Response.json([]));expect(await old).toEqual([]);
 });
 it('rejects duplicate canonical identities across separate source-reference batches',async()=>{
  vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic');
  const row={id:candidate.id,requirement_key:candidate.key,property_id:'P',source:'CLOUDBEDS',source_ref:'synthetic',policy_json:candidate.policy,evidence_ids:[]};
  const fetch=vi.fn(async()=>Response.json([row]));vi.stubGlobal('fetch',fetch);
  await expect(listRequirementsBySourceRefs({propertyId:'P',source:'CLOUDBEDS',sourceRefs:Array.from({length:81},(_,i)=>'ref-'+i),fresh:true})).rejects.toThrow('duplicate identity');
  expect(fetch).toHaveBeenCalledTimes(2);
 });
});
