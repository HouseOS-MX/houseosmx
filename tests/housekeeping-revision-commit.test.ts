import {beforeEach,expect,it,vi} from 'vitest';
const f=vi.hoisted(()=>({docs:new Map<string,any>(),publish:vi.fn(),writes:0,reads:0}));
vi.mock('@/server/house-db',()=>({getSharedDocument:(scope:string)=>{f.reads++;return f.docs.get(scope)??null;},saveSharedDocument:(scope:string,state:unknown,revision:number)=>{f.writes++;if((f.docs.get(scope)?.revision??0)!==revision)return{ok:false,current:f.docs.get(scope)};const document={scope,state,revision:revision+1};f.docs.set(scope,document);return{ok:true,document};}}));
vi.mock('@/server/backend-revision-bus',()=>({publishBackendRevision:f.publish}));
vi.mock('@/server/evidence-attribution',()=>({hydrateEvidenceUploaders:async(_scope:string,state:unknown)=>state}));
import {saveSharedDocument} from '@/server/house-store';
beforeEach(()=>{for(const key of ['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL','HOUSEOS_REQUIRE_MANAGED_DB'])vi.stubEnv(key,'');f.docs.clear();f.reads=0;f.writes=0;f.publish.mockReset().mockImplementation(async()=>{expect(f.docs.get('housekeeping-2026-11-03')?.revision).toBe(2);return true;});});
it('publishes changed keys only after durable CAS, reusing the attribution read',async()=>{
 const scope='housekeeping-2026-11-03';f.docs.set(scope,{scope,revision:1,state:{A:{status:'OPEN'},B:{status:'VERIFIED',verifier:'retained'}}});
 const result=await saveSharedDocument(scope,{A:{status:'SUBMITTED'},B:{status:'VERIFIED',verifier:'retained'}},1,'SYSTEM · synthetic');
 expect(result.ok).toBe(true);expect(f.reads).toBe(1);expect(f.writes).toBe(1);expect(f.publish).toHaveBeenCalledWith({scope,fromRevision:1,revision:2,keys:['A']});
 expect(f.docs.get(scope).state.B).toEqual({status:'VERIFIED',verifier:'retained'});
});
it('does not publish a rejected revision or an unrelated scope',async()=>{
 f.docs.set('housekeeping-2026-11-03',{revision:2,state:{}});expect((await saveSharedDocument('housekeeping-2026-11-03',{},1,'SYSTEM · synthetic')).ok).toBe(false);
 await saveSharedDocument('synthetic-source-cache',{},0,'SYSTEM · synthetic');expect(f.publish).not.toHaveBeenCalled();
});
it('a failed notification leaves the committed revision successful, without replaying the mutation',async()=>{
 const scope='housekeeping-2026-11-03';f.docs.set(scope,{revision:1,state:{}});f.publish.mockResolvedValue(false);
 const result=await saveSharedDocument(scope,{A:{status:'SUBMITTED'}},1,'SYSTEM · synthetic');expect(result.ok).toBe(true);expect(f.writes).toBe(1);expect(f.docs.get(scope).revision).toBe(2);
});
