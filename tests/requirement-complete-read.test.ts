import {afterEach,describe,expect,it,vi} from "vitest";
import {listAllRequirements,RequirementPopulationIncompleteError} from "@/server/binding-store";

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

describe("complete canonical Requirement reads",()=>{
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
  await expect(listAllRequirements({propertyId:"P"})).rejects.toMatchObject<Partial<RequirementPopulationIncompleteError>>({name:"RequirementPopulationIncompleteError",loadedCount:500,failedPage:2});
 });
});
