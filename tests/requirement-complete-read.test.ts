import {afterEach,describe,expect,it,vi} from "vitest";
import type {Requirement} from '@/domain/requirement';
import type {DatabaseSync} from 'node:sqlite';
import {listAllRequirements,RequirementPopulationIncompleteError,upsertRequirement} from "@/server/binding-store";

const row=(n:number)=>({id:`00000000-0000-4000-8000-${String(n).padStart(12,"0")}`,requirement_key:`K-${n}`,property_id:"P",source:"CLOUDBEDS",source_ref:`turnover-2026-09-01-${n}`,subject_type:"ROOM",subject_id:`R-${n}`,observation:"Synthetic",required_outcome:"Resolve",priority:"NORMAL",status:"OPEN",owner_function:"Cleaning",assigned_person_id:null,deadline:null,room_id:null,guest_case_id:null,event_id:null,maintenance_id:null,related_requirement_ids:[],policy_json:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"SOURCE",independentVerification:false,deadlinePolicy:"SOURCE",escalationPolicy:[]},evidence_ids:[],verification_json:null,created_at:"2026-09-01T00:00:00Z",updated_at:"2026-09-01T00:00:00Z",satisfied_at:null});

function remoteRows(count:number,options:{failPage?:number;delay?:boolean}={}){
 const rows=Array.from({length:count},(_,index)=>row(index));let page=0;
 const fetch=vi.fn(async(input:string|URL)=>{
  page+=1;if(options.delay)await new Promise(resolve=>setTimeout(resolve,5));
  const url=new URL(String(input)),cursor=(url.searchParams.get("id")||"").replace(/^gt\./,"");
  if(options.failPage===2&&cursor)return new Response("failure",{status:503});
  const limit=Number(url.searchParams.get("limit")||500),start=cursor?rows.findIndex(item=>item.id>cursor):0;
  return Response.json(start<0?[]:rows.slice(start,start+limit));
 });
 vi.stubGlobal("fetch",fetch);return{rows,fetch};
}

afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()});
it('keeps the Front Desk active source allowlist on every page and separate from unrestricted reads',async()=>{
 vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic');
 const {fetch}=remoteRows(501,{delay:true});
 const base={propertyId:'P',activeOnly:true};
 const [desk,all]=await Promise.all([listAllRequirements({...base,operationalOnly:true}),listAllRequirements(base)]);
 expect(desk).toHaveLength(501);expect(all).toHaveLength(501);
 const requests=fetch.mock.calls.map(([url])=>new URL(String(url)).searchParams);
 expect(requests).toHaveLength(4);
 expect(requests.filter(q=>q.get('source')==='in.(CLOUDBEDS,HOUSEKEEPING,MAINTENANCE,EVENT,GUEST)')).toHaveLength(2);
 expect(requests.filter(q=>!q.has('source'))).toHaveLength(2);
 expect(requests.every(q=>q.get('property_id')==='eq.P'&&q.get('status')==='not.in.(VERIFIED,CANCELLED,SUPERSEDED)')).toBe(true);
});

describe("complete canonical Requirement reads",()=>{ it("bounds exact current-source lookups and includes retained terminal rows",async()=>{
  vi.stubEnv("SUPABASE_URL","https://synthetic.invalid");vi.stubEnv("SUPABASE_SECRET_KEY","sb_secret_synthetic");
  const ref='turnover-2026-10-01-U:move:M:from>to';const stored={...row(1),status:'VERIFIED',source_ref:ref};
  const fetch=vi.fn(async(_input:string|URL)=>Response.json([stored]));vi.stubGlobal('fetch',fetch);
  const result=await listAllRequirements({propertyId:'P',source:'CLOUDBEDS',sourceRefs:[ref,ref]});
  const url=new URL(String(fetch.mock.calls[0][0]));
  expect(result[0].status).toBe('VERIFIED');expect(url.searchParams.get('source')).toBe('eq.CLOUDBEDS');
  expect(url.searchParams.get('source_ref')).toBe('in.("'+ref+'")');expect(url.searchParams.has('status')).toBe(false);
  await expect(listAllRequirements({propertyId:'P',sourceRefs:Array.from({length:81},(_,i)=>'ref-'+i)})).rejects.toThrow();
  expect(await listAllRequirements({propertyId:'P',sourceRefs:[]})).toEqual([]);expect(fetch).toHaveBeenCalledTimes(1);
 });

 it('scopes both linked case keys and keeps different simultaneous case reads isolated',async()=>{
  vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic');
  const {fetch}=remoteRows(0,{delay:true}), ids=['reference(a), "one"','other'];
  await Promise.all(ids.map(linkedGuestCaseId=>listAllRequirements({propertyId:'P',linkedGuestCaseId})));
  const filters=fetch.mock.calls.map(([url])=>new URL(String(url)).searchParams);
  expect(filters.map(filter=>filter.get('or')).sort()).toEqual(ids.map(id=>'(source_ref.eq.'+JSON.stringify(id)+',guest_case_id.eq.'+JSON.stringify(id)+')').sort());
  expect(filters.every(filter=>filter.get('property_id')==='eq.P'&&!filter.has('status')&&!filter.has('source'))).toBe(true);
 });
 it('includes exact linked old and current SQLite siblings and excludes other properties',async()=>{
  for(const name of ['SUPABASE_URL','SUPABASE_SECRET_KEY','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','VERCEL','HOUSEOS_REQUIRE_MANAGED_DB'])vi.stubEnv(name,'');
  vi.stubEnv('HOUSEOS_DB_PATH',':memory:');
  const connection=globalThis as typeof globalThis&{__houseOsBindingDb?:DatabaseSync};
  expect(connection.__houseOsBindingDb).toBeUndefined();
  const base:Requirement={id:'r1',key:'key1',propertyId:'P',source:'GUEST',sourceRef:'a',subjectType:'GUEST_CASE',subjectId:'a',observation:'Fixture',requiredOutcome:'Review',priority:'NORMAL',status:'OPEN',ownerFunction:'Reception',policy:{source:'SOURCE_TRUTH',deadlinePolicy:'SOURCE',evidencePolicy:[],verificationPolicy:'SOURCE',independentVerification:false,escalationPolicy:[]},evidenceIds:[],createdAt:'2026-11-25T10:00:00Z',updatedAt:'2026-11-25T10:00:00Z'};
  try{
   for(const r of [base,{...base,id:'r2',key:'key2',sourceRef:'other',guestCaseId:'b',status:'VERIFIED' as const},{...base,id:'r3',key:'key3',propertyId:'OTHER'},{...base,id:'r4',key:'key4',sourceRef:'unrelated'}])await upsertRequirement(r);
   const scoped=await listAllRequirements({propertyId:'P',linkedGuestCaseIds:['a','b']});
   expect(scoped.map(r=>[r.id,r.status])).toEqual([['r1','OPEN'],['r2','VERIFIED']]);
  }finally{connection.__houseOsBindingDb?.close();delete connection.__houseOsBindingDb;}
 });
 it('groups known case links across both canonical columns within one property, including terminal history',async()=>{
  vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic');
  const ids=['a,quoted"case','z'],saved={...row(4),source_ref:'another-source',guest_case_id:ids[1],status:'VERIFIED'};
  const fetch=vi.fn(async(_input:string|URL)=>{await new Promise(r=>setTimeout(r,5));return Response.json([saved]);});vi.stubGlobal('fetch',fetch);
  const [a,b]=await Promise.all([ids,[ids[1],ids[0],ids[1]]].map(linkedGuestCaseIds=>listAllRequirements({propertyId:'P',linkedGuestCaseIds})));
  expect(a).toEqual(b);expect(a[0]).toMatchObject({status:'VERIFIED',guestCaseId:'z'});expect(fetch).toHaveBeenCalledTimes(1);
  const params=new URL(String(fetch.mock.calls[0][0])).searchParams,set=ids.map(i=>JSON.stringify(i)).join(',');
  expect(params.get('or')).toBe('(source_ref.in.('+set+'),guest_case_id.in.('+set+'))');expect(params.get('property_id')).toBe('eq.P');expect(params.has('status')).toBe(false);
  await expect(listAllRequirements({propertyId:'P',linkedGuestCaseIds:[]})).resolves.toEqual([]);
  await expect(listAllRequirements({propertyId:'P',linkedGuestCaseIds:Array.from({length:31},(_,i)=>'id'+i)})).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(1);
 });
 it.each([[999,2],[1000,3],[1001,3],[1648,4]])("reads all %i rows in deterministic pages",async(count,requests)=>{
  vi.stubEnv("SUPABASE_URL","https://synthetic.invalid");vi.stubEnv("SUPABASE_SECRET_KEY","sb_secret_synthetic");
  const {rows,fetch}=remoteRows(count);const result=await listAllRequirements({propertyId:"P",activeOnly:true});
  expect(result.map(item=>item.id)).toEqual(rows.map(item=>item.id));
  expect(new Set(result.map(item=>item.id)).size).toBe(count);
  expect(fetch).toHaveBeenCalledTimes(requests);
  expect(String(fetch.mock.calls[0][0])).toContain("order=id.asc");
  if(count>500)expect(String(fetch.mock.calls[1][0])).toContain(`id=gt.${encodeURIComponent(rows[499].id)}`);
 });

 it("coalesces identical pending reads without caching completed responses",async()=>{
  vi.stubEnv("SUPABASE_URL","https://synthetic.invalid");vi.stubEnv("SUPABASE_SECRET_KEY","sb_secret_synthetic");
  const {fetch}=remoteRows(10,{delay:true});const [first,second]=await Promise.all([listAllRequirements({propertyId:"P"}),listAllRequirements({propertyId:"P"})]);
  expect(first).toEqual(second);expect(fetch).toHaveBeenCalledTimes(1);
  await listAllRequirements({propertyId:"P"});expect(fetch).toHaveBeenCalledTimes(2);
 });

 it("fails closed when a later page cannot be read",async()=>{
  vi.stubEnv("SUPABASE_URL","https://synthetic.invalid");vi.stubEnv("SUPABASE_SECRET_KEY","sb_secret_synthetic");
  remoteRows(1001,{failPage:2});
  await expect(listAllRequirements({propertyId:"P"})).rejects.toMatchObject({name:"RequirementPopulationIncompleteError",loadedCount:500,failedPage:2} satisfies Partial<RequirementPopulationIncompleteError>);
 });
});
