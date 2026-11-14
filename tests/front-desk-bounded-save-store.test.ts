import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {saveFrontDeskHouseChanges} from '@/server/house-store';
import {house,actor,property,caseRow,auditRow} from './helpers/front-desk-bounded-save-fixture';
const requestId='31571b86-8b46-47b2-874c-5b2e0bc69560';
type Mode='success'|'headers'|'body'|'origin'|'denied'|'malformed'|'conflict';
let mode:Mode,readback:boolean,posts:string[];
const receipt=()=>({ok:true,requestId,propertyId:property,actor,expectedRevision:7,revision:8,fingerprint:'a'.repeat(64),committedAt:'2026-11-13T18:10:00Z',replayed:false,document:{scope:'house',revision:8}});
beforeEach(()=>{
 for(const k of ['VERCEL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'])vi.stubEnv(k,'');
 vi.stubEnv('SUPABASE_URL','https://bounded-save.synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_SYNTHETIC_ONLY');
 mode='success';readback=false;posts=[];vi.spyOn(console,'info').mockImplementation(()=>{});vi.spyOn(console,'error').mockImplementation(()=>{});
 vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit={})=>{
  if(!url.startsWith('https://bounded-save.synthetic.invalid/rest/v1/rpc/'))throw Error('Non-fixture network blocked');
  const path=new URL(url).pathname.split('/').at(-1)!;posts.push(path);
  expect(init.method).toBe('POST');expect(JSON.parse(String(init.body))).toMatchObject({p_property:property,p_actor:actor,p_request:requestId,p_revision:7});
  if(path==='houseos_read_front_desk_house_receipt')return Response.json(readback?{...receipt(),replayed:true}:{ok:false,unconfirmed:true});
  expect(path).toBe('houseos_commit_front_desk_house_delta');
  const untilAbort=()=>new Promise<never>((_,reject)=>init.signal?.addEventListener('abort',()=>reject(new DOMException('synthetic lost response','AbortError'))));
  if(mode==='headers')return untilAbort();
  if(mode==='body')return{status:200,ok:true,headers:new Headers(),text:()=>untilAbort()} as unknown as Response;
  if(mode==='origin')return Response.json({error:'Synthetic unavailable'},{status:503});
  if(mode==='denied')return Response.json({message:'Synthetic guard denial'},{status:400});
  if(mode==='malformed')return Response.json({ok:true,document:{scope:'house',revision:8}});
  if(mode==='conflict')return Response.json({ok:false,conflict:true,currentRevision:9});
  return Response.json(receipt());
 }));
});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs()});
const input=()=>{
 const before=house(),next={...before,guestCases:[{...before.guestCases[0],humanAttribution:undefined,noShow:{...before.guestCases[0].noShow,lastObservedAt:'2026-11-13T18:10:00Z'}}],auditTrail:[auditRow('NEW'),...before.auditTrail]};
 return{before:{scope:'house',revision:7,state:before,updatedAt:'2026-11-13T18:00:00Z',updatedBy:actor},next};
};
const save=()=>{const x=input();return saveFrontDeskHouseChanges(x.before,x.next,requestId)};
it('sends only changed records and preserves original human attribution before submission',async()=>{
 expect(await save()).toMatchObject({ok:true,receipt:{requestId,revision:8}});expect(posts).toEqual(['houseos_commit_front_desk_house_delta']);
 const body=JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
 expect(Object.keys(body.p_delta).sort()).toEqual(['auditAdditions','caseUpserts','taskUpserts']);expect(body.p_delta.caseUpserts[0].humanAttribution).toEqual(house().guestCases[0].humanAttribution);
 expect(body.p_delta).not.toHaveProperty('payments');expect(body.p_delta).not.toHaveProperty('developmentTaskArchive');
});
it('keeps the complete RPC request bounded with multi-megabyte retained audit evidence',async()=>{
 const x=input();x.before.state.auditTrail=Array.from({length:187},(_,i)=>({id:'ORIGINAL-'+i,before:{original:true,payload:i<36?'B'.repeat(95240):''},after:{retained:true,payload:i<36?'A'.repeat(111675):''}}));
 x.next.auditTrail=[auditRow('NEW'),...x.before.state.auditTrail];
 expect((await saveFrontDeskHouseChanges(x.before,x.next,requestId)).ok).toBe(true);
 const requestBytes=Buffer.byteLength(String(vi.mocked(fetch).mock.calls[0][1]?.body),'utf8');
 const {developmentTaskArchive:_,...operational}=x.next;
 const legacyBytes=Buffer.byteLength(JSON.stringify({p_scope:'house',p_state:operational,p_expected_revision:7,p_updated_by:actor}),'utf8');
 expect(legacyBytes).toBeGreaterThan(7_400_000);expect(requestBytes).toBeLessThan(2500);expect(posts).toHaveLength(1);
 console.log(JSON.stringify({evidence:'SYNTHETIC_COMPLETE_RPC_BODY_BYTES_NOT_PRODUCTION',legacyBytes,boundedBytes:requestBytes,priorAudits:187,payloadOrHistoricalRecordsLogged:false}));
});
it('returns a confirmed revision conflict without replay or receipt lookup',async()=>{mode='conflict';expect(await save()).toEqual({ok:false});expect(posts).toHaveLength(1)});
it.each(['headers','body'] as const)('recovers a %s lost response only through a matching read-only durable receipt',async failure=>{
 vi.useFakeTimers();mode=failure;readback=true;const pending=save();await vi.advanceTimersByTimeAsync(8000);
 expect(await pending).toMatchObject({ok:true,receipt:{replayed:true,revision:8}});expect(posts).toEqual(['houseos_commit_front_desk_house_delta','houseos_read_front_desk_house_receipt']);
 const traces=vi.mocked(console.info).mock.calls.map(([s])=>JSON.parse(String(s)));expect(traces[0].outcome).toBe('UNCONFIRMED');
});
it('unknown timeout stays unavailable with no write replay when no canonical receipt is available',async()=>{
 vi.useFakeTimers();mode='headers';const pending=save(),assertion=expect(pending).rejects.toMatchObject({code:'SUPABASE_TIMEOUT',durationMs:8000});
 await vi.advanceTimersByTimeAsync(8000);await assertion;expect(posts).toEqual(['houseos_commit_front_desk_house_delta','houseos_read_front_desk_house_receipt']);
});
it('provider outage never falls back to an unbounded House save or SQLite',async()=>{mode='origin';await expect(save()).rejects.toMatchObject({code:'SUPABASE_ORIGIN_UNAVAILABLE'});expect(posts).toHaveLength(2)});
it('a guard rejection propagates unchanged without replay or readback',async()=>{mode='denied';await expect(save()).rejects.toThrow('Synthetic guard denial');expect(posts).toHaveLength(1)});
it('HTTP 200 or a document revision alone is not a durable operation receipt',async()=>{mode='malformed';await expect(save()).rejects.toThrow(/unconfirmed/);expect(posts).toHaveLength(2)});
it('invalid operation identity is rejected before any network request',async()=>{const x=input();await expect(saveFrontDeskHouseChanges(x.before,x.next,'not-an-operation')).rejects.toThrow(/identity/);expect(posts).toHaveLength(0)});
