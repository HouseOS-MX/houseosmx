import {afterEach,expect,it,vi} from "vitest";
import {listAllRequirements} from "@/server/binding-store";

const row=(n:number)=>({id:`00000000-0000-4000-8000-${String(n).padStart(12,"0")}`,requirement_key:`K-${n}`,property_id:"P",source:"CLOUDBEDS",source_ref:`turnover-2026-09-01-${n}`,subject_type:"ROOM",subject_id:`R-${n}`,observation:"Synthetic",required_outcome:"Resolve",priority:"NORMAL",status:"OPEN",owner_function:"Cleaning",assigned_person_id:null,deadline:null,room_id:null,guest_case_id:null,event_id:null,maintenance_id:null,related_requirement_ids:[],policy_json:{source:"SOURCE_TRUTH",evidencePolicy:[],verificationPolicy:"SOURCE",independentVerification:false,deadlinePolicy:"SOURCE",escalationPolicy:[]},evidence_ids:[],verification_json:null,created_at:"2026-09-01T00:00:00Z",updated_at:"2026-09-01T00:00:00Z",satisfied_at:null});

afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()});
it("reads the complete canonical population beyond 1,000 rows",async()=>{
 vi.stubEnv("SUPABASE_URL","https://synthetic.invalid");vi.stubEnv("SUPABASE_SECRET_KEY","sb_secret_synthetic");
 const rows=Array.from({length:1648},(_,index)=>row(index));const fetch=vi.fn(async(input:string|URL)=>{const url=new URL(String(input));const offset=Number(url.searchParams.get("offset")||0),limit=Number(url.searchParams.get("limit")||1000);return Response.json(rows.slice(offset,offset+limit))});vi.stubGlobal("fetch",fetch);
 const result=await listAllRequirements({propertyId:"P",activeOnly:true});expect(result).toHaveLength(1648);expect(fetch).toHaveBeenCalledTimes(2);expect(String(fetch.mock.calls[1][0])).toContain("offset=1000");
});
