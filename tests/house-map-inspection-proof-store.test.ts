import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {readMapInspectionProofs} from '@/server/binding-store';
const property='8335835769864192',date='2026-12-03',work='turnover-'+date+'-synthetic-unit';
let db:DatabaseSync;
beforeEach(async()=>{
 vi.stubEnv('HOUSEOS_DB_PATH',path.join(mkdtempSync(path.join(tmpdir(),'house-map-proof-')),'fixture.sqlite'));
 for(const name of['SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SECRET_KEY','SUPABASE_SERVICE_ROLE_KEY','VERCEL','HOUSEOS_REQUIRE_MANAGED_DB'])vi.stubEnv(name,'');
 await readMapInspectionProofs(property,date,[work]);db=new DatabaseSync(process.env.HOUSEOS_DB_PATH!);
});
afterEach(()=>{db.close();const holder=globalThis as typeof globalThis&{__houseOsBindingDb?:DatabaseSync};holder.__houseOsBindingDb?.close();delete holder.__houseOsBindingDb;vi.unstubAllEnvs();vi.unstubAllGlobals()});
function insert(id:string,patch:Record<string,unknown>={},scope=property,eventType='TURNOVER_VERIFIED_READY'){
 const payload={workId:work,roomID:'synthetic-unit',reservationID:'synthetic-stay',requirementId:'synthetic-requirement',verifiedAt:date+'T16:00:00Z',roomMoveId:null,guestName:'PRIVATE NOT FOR MAP',verifier:'PRIVATE ACTOR',...patch};
 db.prepare('INSERT INTO houseos_operational_events(id,occurred_at,property_id,event_type,source,source_ref,entity_type,entity_id,actor,payload_json) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,date+'T16:00:01Z',scope,eventType,'HOUSE_OS',work,'ROOM','room-2','PRIVATE ACTOR',JSON.stringify(payload));
}
describe('bounded map inspection audit projection',()=>{
 it('reads the real SQLite projection with exact property/work selection and no actor/private payload',async()=>{insert('one');const rows=await readMapInspectionProofs(property,date,[work]);expect(rows).toEqual([{propertyId:property,sourceRef:work,workId:work,unitId:'synthetic-unit',reservationId:'synthetic-stay',requirementId:'synthetic-requirement',verifiedAt:date+'T16:00:00Z',roomMoveId:null}]);expect(JSON.stringify(rows)).not.toContain('PRIVATE');expect(db.prepare('select count(*) n from houseos_operational_events').get()).toEqual({n:1})});
 it('never borrows a different property, work or rejected inspection',async()=>{insert('foreign',{},'other-property');insert('other',{workId:work+'-other'});insert('rejected',{},property,'TURNOVER_VERIFICATION_REJECTED');expect(await readMapInspectionProofs(property,date,[work])).toEqual([])});
 it('missing original identity fields cannot supply a partial proof',async()=>{insert('missing',{reservationID:null});expect(await readMapInspectionProofs(property,date,[work])).toEqual([])});
 it('bounds selection before any read and accepts an empty selection as no proof',async()=>{await expect(readMapInspectionProofs('OTHER',date,[work])).rejects.toThrow();await expect(readMapInspectionProofs(property,'2026-02-31',[work])).rejects.toThrow();await expect(readMapInspectionProofs(property,date,[work+"' OR 1=1"])).rejects.toThrow();await expect(readMapInspectionProofs(property,date,Array.from({length:161},(_,i)=>work+'-'+i))).rejects.toThrow();expect(await readMapInspectionProofs(property,date,[])).toEqual([])});
 it('fails closed on truncated audit coverage rather than choosing an arbitrary match',async()=>{db.exec('BEGIN');for(let i=0;i<501;i++)insert('event-'+i);db.exec('COMMIT');await expect(readMapInspectionProofs(property,date,[work])).rejects.toThrow('coverage incomplete')});
 it('managed read requests only fixed fields and property/event/work guards; never whole payloads',async()=>{vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','synthetic-test-key');const fetcher=vi.fn(async(_url:string,_init?:RequestInit)=>Response.json([]));vi.stubGlobal('fetch',fetcher);expect(await readMapInspectionProofs(property,date,[work])).toEqual([]);expect(fetcher).toHaveBeenCalledTimes(1);const url=new URL(String(fetcher.mock.calls[0][0]));expect(url.searchParams.get('select')).not.toContain('*');expect(url.searchParams.get('select')).not.toMatch(/actor|guestName|verifier/);expect(url.searchParams.get('property_id')).toBe('eq.'+property);expect(url.searchParams.get('event_type')).toBe('eq.TURNOVER_VERIFIED_READY');expect(url.searchParams.get('payload_json->>workId')).toBe('in.('+work+')');expect(url.searchParams.get('limit')).toBe('501')});
});
