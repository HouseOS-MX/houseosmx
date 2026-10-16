import {afterEach,expect,it,vi} from 'vitest';
import {operationalHouseState,preserveDevelopmentArchive} from '@/domain/house-transport';
import {masterAccessProfile} from '@/config/access/permissions';
import {mergeAuthorizedHouseState,prepareHouseStateForWrite,projectHouseState} from '@/server/shared-state-policy';
import {getSharedDocumentRaw,getSharedDocumentsRaw,saveSharedDocument,getDevelopmentArchivePage} from '@/server/house-store';

afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()});
const archive=[{operatingDate:'2026-10-13',archivedAt:'original timestamp',tasks:[{id:'repeated'}]},{operatingDate:'2026-10-12',tasks:[{id:'repeated'}]}];
it('Owner transport omits archive on read/write; old Owner submissions cannot replace history',()=>{
 const canonical={tasks:[],developmentTaskArchive:archive};
 expect(projectHouseState(canonical,masterAccessProfile)).toEqual({tasks:[]});
 expect(prepareHouseStateForWrite(canonical,masterAccessProfile)).toEqual({tasks:[]});
 for(const submitted of [{tasks:[]},{tasks:[],developmentTaskArchive:[]},{tasks:[],developmentTaskArchive:[{fake:true}]}]){
  const merged=mergeAuthorizedHouseState(canonical,submitted,masterAccessProfile);
  expect(merged.state.developmentTaskArchive).toBe(archive);expect(merged.changedKeys).not.toContain('developmentTaskArchive');
 }
});
it('canonical archive content/order and repeated snapshots survive ordinary replacement attempts',()=>{
 const before={operatingDate:'2026-10-14',tasks:[{id:'current'}],developmentTaskArchive:archive,payments:[{id:'retained'}]};
 for(const value of [undefined,[],[{fake:true}]])expect((preserveDevelopmentArchive(before,{...before,developmentTaskArchive:value},'DEVELOPMENT') as any).developmentTaskArchive).toBe(archive);
});
it('DEVELOPMENT rollover appends canonical tasks once; PILOT/LIVE preserve history',()=>{
 const before={operatingDate:'2026-10-13',tasks:[{id:'source'}],developmentTaskArchive:archive};
 const submitted={operatingDate:'2026-10-14',tasks:[],developmentTaskArchive:[{fake:true}]};
 const next=preserveDevelopmentArchive(before,submitted,'DEVELOPMENT',new Date('2026-10-14T13:00:00Z')) as any;
 expect(next.developmentTaskArchive).toEqual([{operatingDate:before.operatingDate,archivedAt:'2026-10-14T13:00:00.000Z',tasks:before.tasks},...archive]);
 expect((preserveDevelopmentArchive(next,next,'DEVELOPMENT') as any).developmentTaskArchive).toBe(next.developmentTaskArchive);
 for(const mode of ['PILOT','LIVE'])expect((preserveDevelopmentArchive(before,submitted,mode) as any).developmentTaskArchive).toBe(archive);
 expect(()=>preserveDevelopmentArchive(before,{...submitted,tasks:[{id:'replacement'}]},'DEVELOPMENT')).toThrow('canonical tasks');
});
it('managed single and batched House reads use compact DB projection rather than select=*',async()=>{
 vi.stubEnv('SUPABASE_URL','https://h1b.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_SYNTHETIC');
 const fetcher=vi.fn(async(url:unknown)=>Response.json(String(url).includes('houseos_get_operational_house')?{scope:'house',revision:5,state:{tasks:[]}}:[{scope:'tools',revision:1,state_json:{safe:true},updated_at:'now',updated_by:'SYSTEM'}]));vi.stubGlobal('fetch',fetcher);
 expect((await getSharedDocumentRaw('house'))?.revision).toBe(5);expect((await getSharedDocumentsRaw(['house','tools'])).size).toBe(2);
 expect(fetcher.mock.calls.every(([url])=>!String(url).includes('scope=eq.house'))).toBe(true);
 expect(fetcher.mock.calls.some(([url])=>String(url).includes('houseos_get_operational_house'))).toBe(true);
 expect(operationalHouseState((await getSharedDocumentRaw('house'))?.state)).not.toHaveProperty('developmentTaskArchive');
});
it('managed CAS sends no client archive and sanitizes success and conflict responses',async()=>{
 vi.stubEnv('SUPABASE_URL','https://h1b.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_SYNTHETIC');
 let conflict=false;const calls:Record<string,unknown>[]=[];
 vi.stubGlobal('fetch',async(url:string,init?:RequestInit)=>{
  if(url.includes('houseos_get_operational_house'))return Response.json({scope:'house',revision:5,state:{tasks:[]}});
  calls.push(JSON.parse(String(init?.body)));return Response.json(conflict?{ok:false,current:{scope:'house',revision:6,state:{tasks:[],developmentTaskArchive:archive}}}:{ok:true,document:{scope:'house',revision:6,state:{tasks:[],developmentTaskArchive:archive}}});
 });
 const result=await saveSharedDocument('house',{tasks:[],developmentTaskArchive:archive},5,'SYSTEM');expect(result.ok&&result.document.state).not.toHaveProperty('developmentTaskArchive');
 conflict=true;const stale=await saveSharedDocument('house',{tasks:[],developmentTaskArchive:[]},5,'SYSTEM');expect(!stale.ok&&stale.current?.state).not.toHaveProperty('developmentTaskArchive');
 for(const call of calls)expect(call.p_state).not.toHaveProperty('developmentTaskArchive');
});
it('bounded history is read-only, parameter bounded and does not load the operational document',async()=>{
 vi.stubEnv('SUPABASE_URL','https://h1b.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_SYNTHETIC');
 const fetcher=vi.fn(async(_url:string,_init?:RequestInit)=>Response.json({revision:3,entryCount:37,tasks:archive[0].tasks}));vi.stubGlobal('fetch',fetcher);
 expect((await getDevelopmentArchivePage(0,0,25)).entryCount).toBe(37);expect(fetcher).toHaveBeenCalledTimes(1);expect(String(fetcher.mock.calls[0]?.[0])).toContain('houseos_get_development_archive');
 await expect(getDevelopmentArchivePage(0,0,26)).rejects.toThrow('Invalid archive page');await expect(getDevelopmentArchivePage(-1,0,1)).rejects.toThrow();
});
it.each([503,520,521])('provider %i fails closed without fallback or a destructive retry',async(status)=>{
 vi.stubEnv('SUPABASE_URL','https://h1b.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_SYNTHETIC');
 const fetcher=vi.fn(async()=>Response.json({error:'Synthetic provider unavailable'},{status}));vi.stubGlobal('fetch',fetcher);
 await expect(getSharedDocumentRaw('house')).rejects.toMatchObject({status});expect(fetcher).toHaveBeenCalledTimes(1);
});
