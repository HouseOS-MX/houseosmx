import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {gzipSync} from 'node:zlib';
import {writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,join,resolve,sep} from 'node:path';
import * as readback from '@/server/housekeeping-work-readback';
import {getSharedDocument,readSharedDocumentFields} from '@/server/house-store';
import {GET} from '@/app/api/housekeeping/work/route';
import {coverageSchedule} from '@/domain/house-coverage';
import {staffDate,staffInstant} from './helpers/staff-overview-fixture';
import {dailyReadFixture} from './helpers/daily-read-fixture';
import {housekeepingQueueView} from '@/domain/housekeeping-queue-view';

const f=vi.hoisted(()=>({allowed:true}));
vi.mock('@/server/data-access',()=>({authorizeDataAccess:async()=>f.allowed?{profile:{permissions:'ALL',properties:['8335835769864192']},user:{id:'synthetic'}}:{response:Response.json({error:'denied'},{status:403})}}));
vi.mock('@/server/housekeeping-read-access',()=>({canReadHousekeepingWork:async()=>f.allowed}));
const scope='housekeeping-'+staffDate;
const row=(n:number)=>({status:['OPEN','IN_PROGRESS','SUBMITTED','VERIFIED','REJECTED'][n%5],updatedAt:staffInstant,updatedBy:'Synthetic operator '+n,
 evidence:Array.from({length:3},(_,i)=>({id:`evidence-${n}-${i}`,name:`Synthetic inspection ${n}-${i}.webp`,path:`private/${scope}/${n}/${i}.webp`,contentType:'image/webp',size:10240+n,uploadedAt:staffInstant,uploadedBy:`Synthetic operator ${n}`})),rejectionReason:n%5===4?'Repeat the affected physical check':undefined});
type Raw={scope:string;revision:number;updated_at:string;updated_by:string;state_json:Record<string,unknown>};
let raw:Raw,calls:Array<{url:URL;bytes:number;method:string}>;
beforeEach(()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(staffInstant));f.allowed=true;calls=[];
 vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','synthetic-test-key');vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','');vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','');
 raw={scope,revision:17,updated_at:staffInstant,updated_by:'Synthetic inspector',state_json:Object.fromEntries(Array.from({length:80},(_,n)=>[`turnover-${staffDate}-unit-${n}`,row(n)]))};
 vi.stubGlobal('fetch',vi.fn(async(input:string,init?:RequestInit)=>{
  const url=new URL(input);expect(url.hostname).toBe('synthetic.invalid');expect(url.pathname).toBe('/rest/v1/houseos_shared_documents');expect(url.searchParams.get('scope')).toBe('eq.'+scope);expect(init?.method).toBeUndefined();expect(init?.cache).toBe('no-store');
  const select=url.searchParams.get('select')!;
  const result=select==='*'?raw:{scope:raw.scope,revision:raw.revision,updated_at:raw.updated_at,updated_by:raw.updated_by,...Object.fromEntries(select.split(',').filter(s=>s.startsWith('field')).map(s=>{const [alias,path]=s.split(':');return[alias,raw.state_json[path.slice('state_json->'.length)]??null]}))};
  const body=JSON.stringify([result]);calls.push({url,bytes:Buffer.byteLength(body),method:init?.method||'GET'});return new Response(body,{headers:{'content-type':'application/json'}});
 }));
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs();vi.useRealTimers()});
const request=(ids:string[],revision=17)=>new Request('https://house.synthetic/api/housekeeping/work?'+new URLSearchParams([['date',staffDate],['revision',String(revision)],...ids.map(id=>['id',id]) as [string,string][]]));

it('reads complete selected records with the same metadata and one atomic source request',async()=>{
 const id=`turnover-${staffDate}-unit-3`,response=await GET(request([id])),body=await response.json();
 expect(body).toMatchObject({scope,revision:17,updatedAt:staffInstant,updatedBy:'Synthetic inspector',removedIds:[]});
 expect(Object.keys(body.state)).toEqual([id]);expect(body.state[id].evidence).toHaveLength(3);expect(body.state[id].updatedAt).toBe(staffInstant);
 expect(calls).toHaveLength(1);expect(calls[0].url.searchParams.get('select')).toBe(`scope,revision,updated_at,updated_by,field0:state_json->${id}`);
 expect(JSON.stringify(body)).not.toContain('private/'+scope+'/4/');
});
it.each([1,4,16,32])('preserves the exact legacy HTTP result for %i changed records while reducing database transfer',async count=>{
 const ids=Array.from({length:count},(_,n)=>`turnover-${staffDate}-unit-${n}`);
 vi.spyOn(readback,'readHousekeepingWorkRecords').mockImplementationOnce(()=>getSharedDocument(scope));
 const before=await GET(request(ids)),beforeText=await before.text(),beforeBytes=calls.at(-1)!.bytes;
 const after=await GET(request(ids)),afterText=await after.text(),afterBytes=calls.at(-1)!.bytes;
 expect(after.status).toBe(before.status);expect([...after.headers]).toEqual([...before.headers]);expect(afterText).toBe(beforeText);expect(afterBytes).toBeLessThan(beforeBytes);
 console.info('HOUSEKEEPING_READ_TRANSFER '+JSON.stringify({changed:count,total:80,beforeBytes,afterBytes,responseBytes:Buffer.byteLength(afterText),reductionPct:Number((100*(1-afterBytes/beforeBytes)).toFixed(2))}));
});
it.each(['missing','explicit-null','empty-object','legacy-id','numeric-key'])('preserves %s semantics instead of manufacturing a present or removed record',async kind=>{
 const id=kind==='legacy-id'?'legacy:id.with.dots':kind==='numeric-key'?'123':`turnover-${staffDate}-unit-0`;
 if(kind==='missing')delete raw.state_json[id];if(kind==='explicit-null')raw.state_json[id]=null;if(kind==='empty-object')raw.state_json[id]={};if(['legacy-id','numeric-key'].includes(kind))raw.state_json[id]=row(0);
 vi.spyOn(readback,'readHousekeepingWorkRecords').mockImplementationOnce(()=>getSharedDocument(scope));
 const before=await GET(request([id])),beforeText=await before.text();calls=[];
 const after=await GET(request([id]));expect(await after.text()).toBe(beforeText);
 expect(calls).toHaveLength(['missing','explicit-null'].includes(kind)?2:1);
 expect(calls.at(-1)!.url.searchParams.get('select')).toBe(kind==='empty-object'?`scope,revision,updated_at,updated_by,field0:state_json->${id}`:'*');
});
it('keeps revision mismatch as a reset and never substitutes a newer record as a complete delta',async()=>{
 raw.revision=18;const response=await GET(request([`turnover-${staffDate}-unit-0`]));expect(response.status).toBe(409);expect(await response.json()).toEqual({revision:18,reset:true});expect(calls).toHaveLength(1);
});
it('performs a new read on reopen and retains new actors and original observation clocks',async()=>{
 const id=`turnover-${staffDate}-unit-0`;expect((await (await GET(request([id]))).json()).revision).toBe(17);
 raw.revision=18;raw.updated_by='Second synthetic operator';raw.state_json[id]={...row(2),updatedAt:staffInstant};
 const body=await (await GET(request([id],18))).json();expect(body.revision).toBe(18);expect(body.updatedBy).toBe('Second synthetic operator');expect(body.state[id].status).toBe('SUBMITTED');expect(body.state[id].updatedAt).toBe(staffInstant);expect(calls).toHaveLength(2);
});
it('does not read when access is denied and never retries an unavailable projection with a full read',async()=>{
 f.allowed=false;expect((await GET(request(['A']))).status).toBe(403);expect(fetch).not.toHaveBeenCalled();f.allowed=true;
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({message:'Isolated storage unavailable'},{status:503}));
 await expect(readback.readHousekeepingWorkRecords(staffDate,['A'])).rejects.toThrow('unavailable');expect(fetch).toHaveBeenCalledOnce();
});
it.each(['A),state_json','A->other','A:other','A"','A&scope=other'])('rejects selector injection before source I/O: %s',async key=>{
 await expect(readSharedDocumentFields(scope,[key])).rejects.toThrow('projection');expect(fetch).not.toHaveBeenCalled();
});
it('SQLite reads the same literal hyphenated work key and metadata, retaining null/missing fallback semantics',async()=>{
 vi.stubEnv('SUPABASE_URL','');vi.stubEnv('SUPABASE_SECRET_KEY','');vi.stubEnv('HOUSEOS_REQUIRE_MANAGED_DB','false');vi.stubEnv('VERCEL','');
 const dir=mkdtempSync(join(tmpdir(),'daily-work-read-'));vi.stubEnv('HOUSEOS_DB_PATH',join(dir,'fixture.sqlite'));
 const cache=globalThis as typeof globalThis&{__houseOsDb?:{close():void}};expect(cache.__houseOsDb).toBeUndefined();
 try{
  const sqlite=await import('@/server/house-db'),id=`turnover-${staffDate}-unit-0`;
  const saved=sqlite.saveSharedDocument(scope,{[id]:row(3),nullRecord:null},0,'Synthetic author');expect(saved.ok).toBe(true);
  const doc=await readback.readHousekeepingWorkRecords(staffDate,[id]);expect(doc?.revision).toBe(1);expect(doc?.updatedBy).toBe('Synthetic author');expect(doc?.state).toEqual({[id]:row(3)});
  expect((await readback.readHousekeepingWorkRecords(staffDate,['missing']))?.state).toEqual({[id]:row(3),nullRecord:null});
  expect((await readback.readHousekeepingWorkRecords(staffDate,['nullRecord']))?.state).toEqual({[id]:row(3),nullRecord:null});expect(fetch).not.toHaveBeenCalled();
 }finally{
  cache.__houseOsDb?.close();delete cache.__houseOsDb;
  if(!resolve(dir).startsWith(resolve(tmpdir())+sep)||!basename(dir).startsWith('daily-work-read-'))throw Error('Unexpected fixture cleanup target');rmSync(dir,{recursive:true,force:true});
 }
});
it('ranks representative saved reads and records the bounded transfer opportunity without a live latency claim',async()=>{
 const {fixture,queue}=dailyReadFixture();
 const candidates=[['Housekeeping full dated work read',raw],['Housekeeping operations queue',queue],['Published daily/week coverage',coverageSchedule(fixture.tools,staffDate)]].map(([name,value])=>({name,bytes:Buffer.byteLength(JSON.stringify(value)),gzipBytes:gzipSync(JSON.stringify(value)).length})).sort((a,b)=>b.bytes-a.bytes);
 const ids=[`turnover-${staffDate}-unit-0`],afterDelta=await (await GET(request(ids))).text(),afterDatabaseBytes=calls[0].bytes;
 vi.spyOn(readback,'readHousekeepingWorkRecords').mockImplementationOnce(()=>getSharedDocument(scope));
 const beforeDelta=await (await GET(request(ids))).text(),beforeDatabaseBytes=calls.at(-1)!.bytes;expect(afterDelta).toBe(beforeDelta);
 const initial=housekeepingQueueView(queue);
 expect(initial.arrivalReadiness.length).toBeLessThan(queue.arrivalReadiness.length);expect(initial.turnover).toEqual(queue.turnover);expect(initial.arrivalReadiness).toEqual(queue.arrivalReadiness.filter(r=>r.kind==='RECONCILE'));
 const proof={basis:'ISOLATED representative busy-day data, not Production timings: 80 work records with three private-image references each, 80 departures/40 arrivals, and 80 published schedule assignments. Existing production code builds queue and coverage projections.',candidates,initial:{browserBeforeBytes:Buffer.byteLength(JSON.stringify(queue)),browserAfterBytes:Buffer.byteLength(JSON.stringify(initial)),databaseBeforeBytes:null,databaseAfterBytes:null,databaseBasis:'Unchanged loader/read call graph; actual database bytes not measured. Browser-transfer reduction only.',removedOrdinaryArrivalCards:queue.arrivalReadiness.length-initial.arrivalReadiness.length,turnoversBefore:queue.turnover.length,turnoversAfter:initial.turnover.length},confirmation:{databaseBeforeBytes:beforeDatabaseBytes,databaseAfterBytes:afterDatabaseBytes,browserBeforeBytes:Buffer.byteLength(beforeDelta),browserAfterBytes:Buffer.byteLength(afterDelta),changedRecords:1,totalRecords:80},choice:'Cleaning omits only normal ARRIVAL_READY rows which its actual workbench never renders. Every turnover and reconciliation record stays intact. The bounded delta GET additionally avoids reading other beds evidence. Daily coverage is already a dated/week projection.',unchanged:'Auth, revision/reset rules, original actors/timestamps, full selected evidence, default Front Desk queue, history/gap recovery and writes',limitation:'No claim of database CPU/detoast reduction, staff Wi-Fi latency or genuine device/operator acceptance.'};
 if(process.env.DAILY_READ_EVIDENCE)writeFileSync(process.env.DAILY_READ_EVIDENCE,JSON.stringify(proof,null,2));console.info('DAILY_READ_RANK '+JSON.stringify(proof));
});
