import {afterEach,describe,expect,it,vi} from 'vitest';
import {readWorldBarEventRows} from '@/server/house-store';
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()});
describe('numeric bounded managed history query',()=>{
 it('scopes property/entity and uses numeric JSON revisions, not lexicographic text',async()=>{
  vi.stubEnv('SUPABASE_URL','https://synthetic-db.invalid');vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','synthetic-not-a-credential');vi.stubEnv('SUPABASE_SECRET_KEY','');
  const fetch=vi.fn(async(_url:string,_init?:RequestInit)=>Response.json([]));vi.stubGlobal('fetch',fetch);
  await readWorldBarEventRows('8335835769864192',{throughRevision:12003,afterRevision:12000,occurredFrom:'2026-10-26T06:00:00.000Z',revisionOrder:'asc',limit:1000});
  const url=new URL(fetch.mock.calls[0][0]);expect(url.searchParams.get('property_id')).toBe('eq.8335835769864192');expect(url.searchParams.get('entity_type')).toBe('eq.WORLD_AT_BAR');expect(url.searchParams.getAll('payload_json->revision')).toEqual(['lte.12003','gt.12000']);expect(url.searchParams.has('payload_json->>revision')).toBe(false);expect(url.searchParams.get('order')).toBe('payload_json->revision.asc,id.asc');expect(url.searchParams.get('occurred_at')).toBe('gte.2026-10-26T06:00:00.000Z');expect(url.searchParams.get('limit')).toBe('1000');expect(fetch.mock.calls[0][1]?.method).toBeUndefined();
 });
 it('rejects invalid limits and revisions before any storage request',async()=>{const fetch=vi.fn();vi.stubGlobal('fetch',fetch);for(const q of [{limit:1001},{limit:1,afterRevision:-1},{limit:1,throughRevision:NaN}])await expect(readWorldBarEventRows('8335835769864192',q)).rejects.toThrow('Invalid game history');expect(fetch).not.toHaveBeenCalled()});
});
