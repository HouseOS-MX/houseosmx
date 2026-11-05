import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';
import {join,resolve,sep,basename} from 'node:path';
import {tmpdir} from 'node:os';
import {readSharedDocumentFields} from '@/server/house-store';
import {readStaffOverviewDocument,readStaffCategoryOccupancy} from '@/server/staff-overview-sources';
const PRIVATE='PRIVATE_FINANCIAL_99771';
beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-11-04T19:00:00Z'));vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','synthetic-test-key');vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','');vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','')});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.unstubAllGlobals()});
describe('Staff source-level financial exclusion',()=>{
 it.each(['house','tools'] as const)('%s selects only operational JSON fields at the storage boundary',async scope=>{
  vi.stubGlobal('fetch',vi.fn(async(input:string)=>{const fields=new URL(input).searchParams.get('select')!.split(',').filter(s=>s.includes(':'));return Response.json([{scope,revision:3,updated_at:'2026-11-04T19:00:00Z',updated_by:'Synthetic',...Object.fromEntries(fields.map(f=>[f.split(':')[0],f.endsWith('->operatingDate')?'2026-11-04':[]])),payments:[{amount:PRIVATE}],cashRequests:PRIVATE,eventResults:PRIVATE,revenueStrategy:PRIVATE}])}));
  const result=await readStaffOverviewDocument(scope),url=new URL(String(vi.mocked(fetch).mock.calls[0][0]));expect(url.searchParams.get('scope')).toBe('eq.'+scope);expect(url.searchParams.get('select')).not.toMatch(/\*|payments|cashRequests|cashSources|eventResults|eventPlans|revenueStrategy|auditTrail/);expect(JSON.stringify(result)).not.toContain(PRIVATE);expect(fetch).toHaveBeenCalledOnce();expect(vi.mocked(fetch).mock.calls[0][1]?.method).toBeUndefined();
 });
 it('fails closed while canonical House rollover is pending, without executing a write barrier',async()=>{vi.stubGlobal('fetch',vi.fn(async()=>Response.json([{scope:'house',revision:1,field0:'2026-11-03'}])));await expect(readStaffOverviewDocument('house')).rejects.toThrow('operating date');expect(fetch).toHaveBeenCalledOnce();expect(vi.mocked(fetch).mock.calls[0][1]?.method).toBeUndefined()});
 it('occupancy source selects percentages and quality only, never revenue, prices or financial issue text',async()=>{
  vi.stubGlobal('fetch',vi.fn(async(input:string)=>{const fields=new URL(input).searchParams.get('select')!.split(',').filter(s=>s.includes(':'));return Response.json([{revision:1,...Object.fromEntries(fields.map(f=>[f.split(':')[0],f.endsWith('->schemaVersion')?Number(f.includes('->data->')?2:1):f.endsWith('->occupancyPct')?88:/->(?:startDate|endDate)$/.test(f)?'2026-11-04':null])),revenue:PRIVATE}])}));
  const model=await readStaffCategoryOccupancy('2026-11-04'),url=new URL(String(vi.mocked(fetch).mock.calls[0][0]));expect(model?.dorm.occupancyPct).toBe(88);expect(model?.dorm.revenue).toBeNull();expect(JSON.stringify(model)).not.toContain(PRIVATE);expect(url.searchParams.get('select')).not.toMatch(/->revenue,|->abr|->adr|->sourceCapacity|->message|\*/);expect(url.searchParams.get('scope')).toContain('canonical:8335835769864192:accommodation-report-v2-2026-11-04-2026-11-04');
 });
 it('rejects a field selector injection before any source request',async()=>{vi.stubGlobal('fetch',vi.fn());await expect(readSharedDocumentFields('house',['x),payments'])).rejects.toThrow('projection');expect(fetch).not.toHaveBeenCalled()});
 it('SQLite also selects operational JSON fields before decoding, leaving finance collections unread',async()=>{
  vi.stubEnv('SUPABASE_URL','');vi.stubEnv('SUPABASE_SECRET_KEY','');vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','false');vi.stubEnv('VERCEL','');const dir=mkdtempSync(join(tmpdir(),'staff-operational-fields-'));vi.stubEnv('HOUSEOS_DB_PATH',join(dir,'test.sqlite'));
  const cache=globalThis as typeof globalThis&{__houseOsDb?:{close():void}};expect(cache.__houseOsDb).toBeUndefined();
  try{const local=await import('@/server/house-db');local.saveSharedDocument('tools',{scheduleStatus:'PUBLISHED',calendarEvents:[{id:'operational-event'}],eventResults:{revenue:PRIVATE},payments:[{amount:PRIVATE}],data:{dorm:{occupancyPct:88,revenue:PRIVATE},issues:[{code:'QUALITY',message:PRIVATE}]}},0,'Synthetic');const result=await readSharedDocumentFields('tools',['scheduleStatus','calendarEvents','data.dorm.occupancyPct','data.issues.0.code']);expect(result?.state).toEqual({scheduleStatus:'PUBLISHED',calendarEvents:[{id:'operational-event'}],'data.dorm.occupancyPct':88,'data.issues.0.code':'QUALITY'});expect(JSON.stringify(result)).not.toContain(PRIVATE)}finally{cache.__houseOsDb?.close();delete cache.__houseOsDb;if(!resolve(dir).startsWith(resolve(tmpdir())+sep)||!basename(dir).startsWith('staff-operational-fields-'))throw Error('Unexpected fixture cleanup target');rmSync(dir,{recursive:true,force:true})}
 });
});
