import {afterEach,expect,it,vi} from 'vitest';
import {houseConflictDiagnostic} from '@/server/house-shared-conflict';
afterEach(()=>vi.restoreAllMocks());
it('records fixed reason/protocol/shape categories without contents, actor or row identifiers',()=>{
 const log=vi.spyOn(console,'info').mockImplementation(()=>{});
 const body={expectedRevision:0,houseDelta:{fields:{publishedRoster:{person:'PRIVATE_NAME',id:'PRIVATE_ROW'}},collections:{auditTrail:{upsert:[{actor:'PRIVATE_ACTOR',record:'PRIVATE_CONTENT'}]}}}};
 houseConflictDiagnostic(new Request('https://isolated.invalid',{headers:{'x-houseos-house-stale-save':'metadata-v1'}}),body,'REVISION_PRECHECK','METADATA_ONLY');
 expect(JSON.parse(log.mock.calls[0][0])).toEqual({event:'house_shared_conflict',reason:'REVISION_PRECHECK',protocol:'METADATA_V1',intent:'ROSTER_DELTA',expectedZero:true,readSource:'METADATA_ONLY'});
 expect(log.mock.calls[0][0]).not.toContain('PRIVATE');
});
it('does not mistake snapshots or other changes for the precise roster-only delta',()=>{
 const log=vi.spyOn(console,'info').mockImplementation(()=>{}),request=new Request('https://isolated.invalid');
 for(const body of [{expectedRevision:9,state:{publishedRoster:{}}},{expectedRevision:9,houseDelta:{fields:{publishedRoster:{},rooms:{}},collections:{}}},null])houseConflictDiagnostic(request,body,'READ_RACE','CANONICAL');
 expect(log.mock.calls.map(x=>JSON.parse(x[0]).intent)).toEqual(['SNAPSHOT','OTHER_DELTA','SNAPSHOT']);
 expect(log.mock.calls.every(x=>JSON.parse(x[0]).protocol==='LEGACY')).toBe(true);
});
