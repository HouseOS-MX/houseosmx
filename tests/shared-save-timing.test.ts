import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {saveSharedDocument,getSharedDocumentRaw} from '@/server/house-store';
import {createSharedSaveTrace} from '@/server/shared-save-timing';

const secret='PRIVATE_GUEST_ACTOR_CREDENTIAL_TOKEN',upstream='ab5792b0-443e-4b02-9051-51698f8f9100';
type Mode='success'|'conflict'|'headers'|'body'|'network'|'origin'|'malformed';
let mode:Mode,now:number,posts:Array<Record<string,unknown>>,canonical:number;
const logs=()=>vi.mocked(console.info).mock.calls.flatMap(([text])=>{try{const row=JSON.parse(String(text));return row.event==='shared_save_timing'?[row]:[]}catch{return[]}});
beforeEach(()=>{
 for(const key of ['VERCEL','NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'])vi.stubEnv(key,'');
 vi.stubEnv('SUPABASE_URL','https://save.synthetic.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_'+secret);
 mode='success';now=0;posts=[];canonical=7;
 vi.spyOn(performance,'now').mockImplementation(()=>now);
 vi.spyOn(console,'info').mockImplementation(()=>{});vi.spyOn(console,'error').mockImplementation(()=>{});
 vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit={})=>{
  if(!url.startsWith('https://save.synthetic.invalid/rest/v1/'))throw Error('Non-fixture network blocked');
  if(url.includes('houseos_get_operational_house'))return Response.json({scope:'house',revision:canonical,state:{tasks:[],guestCases:[]}});
  if(!url.endsWith('/rpc/houseos_save_shared_document'))throw Error('Unexpected fixture route');
  const input=JSON.parse(String(init.body));posts.push(input);
  const untilAbort=()=>new Promise<never>((_,reject)=>init.signal?.addEventListener('abort',()=>reject(new DOMException(secret,'AbortError')),{once:true}));
  if(mode==='headers')return untilAbort();
  if(mode==='network')throw new TypeError(secret);
  now+=11;
  if(mode==='origin')return Response.json({message:secret},{status:503});
  canonical=mode==='conflict'?9:input.p_expected_revision+1;
  const data=mode==='malformed'?{ok:true,document:{scope:secret,revision:canonical}}:mode==='conflict'?{ok:false,current:{scope:input.p_scope,revision:canonical,state:{tasks:[]}}}:{ok:true,document:{scope:input.p_scope,revision:canonical,state:input.p_state}};
  const text=JSON.stringify(data);
  return {status:200,ok:true,headers:new Headers({'sb-request-id':upstream}),text:async()=>{if(mode==='body')return untilAbort();now+=17;return text}} as Response;
 }));
});
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs()});
const save=(scope='house',revision=7)=>saveSharedDocument(scope,{tasks:[],guestCases:[],note:secret+'é'},revision,'SYSTEM · '+secret);

describe('bounded shared-save diagnostics',()=>{
 it.each(['house','frontdesk-assignment-history'])('records %s sizes, separate timings and a matching receipt without private fields',async scope=>{
  expect((await save(scope)).ok).toBe(true);expect(posts).toHaveLength(1);
  const log=logs()[0];expect(log).toMatchObject({scopeClass:scope==='house'?'HOUSE':'FRONT_DESK_ASSIGNMENTS',expectedRevision:7,returnedRevision:8,status:200,upstreamRequestId:upstream,headersMs:11,bodyMs:17,elapsedMs:28,outcome:'RECEIPT_CONFIRMED'});
  expect(log.requestBytes).toBe(Buffer.byteLength(JSON.stringify(posts[0]),'utf8'));expect(log.responseBytes).toBeGreaterThan(0);
  expect(log.requestId).toMatch(/^[a-f0-9-]{36}$/);expect(JSON.stringify(log)).not.toMatch(/PRIVATE|sb_secret|p_state|p_updated_by|https|frontdesk-assignment-history|note|tasks/);
  expect(Object.keys(log).sort()).toEqual(['event','scopeClass','requestId','upstreamRequestId','expectedRevision','returnedRevision','requestBytes','responseBytes','status','headersMs','bodyMs','elapsedMs','outcome'].sort());
 });
 it('preserves CAS conflicts without confirming a save or retrying',async()=>{
  mode='conflict';const result=await save();expect(result.ok).toBe(false);expect(!result.ok&&result.current?.revision).toBe(9);expect(posts).toHaveLength(1);
  expect(logs()[0]).toMatchObject({outcome:'CONFLICT_CONFIRMED',expectedRevision:7,returnedRevision:9});
 });
 it.each(['headers','body'] as const)('keeps %s timeout uncertain at the original eight-second deadline with no replay',async phase=>{
  vi.useFakeTimers();mode=phase;
  const pending=save(),assertion=expect(pending).rejects.toMatchObject({code:'SUPABASE_TIMEOUT',durationMs:8000});
  await vi.advanceTimersByTimeAsync(7999);expect(logs()).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(1);await assertion;
  expect(posts).toHaveLength(1);expect(logs()).toHaveLength(1);
  expect(logs()[0]).toMatchObject({outcome:'UNCONFIRMED',returnedRevision:null,responseBytes:null,status:phase==='headers'?null:200});
  expect(logs()[0].bodyMs===null).toBe(phase==='headers');
  // A committed write with a lost response remains unknown until a separate canonical read.
  if(phase==='body'){expect(canonical).toBe(8);mode='success';expect((await getSharedDocumentRaw('house'))?.revision).toBe(8);expect(posts).toHaveLength(1);expect(logs()[0].outcome).toBe('UNCONFIRMED');}
 });
 it.each(['origin','network'] as const)('keeps %s failure unconfirmed and propagates the original provider classification',async failure=>{
  mode=failure;await expect(save()).rejects.toMatchObject({code:failure==='origin'?'SUPABASE_ORIGIN_UNAVAILABLE':'SUPABASE_NETWORK_FAILURE'});
  expect(posts).toHaveLength(1);expect(logs()[0].outcome).toBe('UNCONFIRMED');expect(JSON.stringify(logs())).not.toContain(secret);
 });
 it('does not label a malformed or mismatched reply as a confirmed receipt',async()=>{mode='malformed';await save();expect(logs()[0]).toMatchObject({outcome:'UNCONFIRMED',returnedRevision:null,status:200})});
 it('does not log other shared scopes, including identifying scope keys',async()=>{expect((await save('private:'+secret)).ok).toBe(true);expect(posts).toHaveLength(1);expect(logs()).toEqual([])});
 it('keeps overlapping save traces independent and does not add requests',async()=>{
  const results=await Promise.all([save('frontdesk-assignment-history',7),save('frontdesk-assignment-history',19)]);
  expect(results.every(x=>x.ok)).toBe(true);expect(posts).toHaveLength(2);expect(logs().map(x=>[x.expectedRevision,x.returnedRevision])).toEqual([[7,8],[19,20]]);
  expect(new Set(logs().map(x=>x.requestId)).size).toBe(2);
 });
 it('clock and logger failures cannot alter a successful save or replay it',async()=>{
  vi.mocked(performance.now).mockImplementation(()=>{throw Error(secret)});vi.mocked(console.info).mockImplementation(()=>{throw Error(secret)});
  expect((await save()).ok).toBe(true);expect(posts).toHaveLength(1);
 });
 it('clock and logger failures cannot replace an original storage error',async()=>{
  mode='origin';vi.mocked(performance.now).mockImplementation(()=>{throw Error(secret)});vi.mocked(console.info).mockImplementation(()=>{throw Error(secret)});
  await expect(save()).rejects.toMatchObject({code:'SUPABASE_ORIGIN_UNAVAILABLE'});expect(posts).toHaveLength(1);
 });
 it('allows only fixed scope classes, numeric revisions and UUID correlations',()=>{
  expect(createSharedSaveTrace({scopeClass:secret,expectedRevision:7} as never,'{}',upstream)).toBeUndefined();
  expect(createSharedSaveTrace({scopeClass:'HOUSE',expectedRevision:NaN},'{}',upstream)).toBeUndefined();
  expect(createSharedSaveTrace({scopeClass:'HOUSE',expectedRevision:7},'{}',secret)).toBeUndefined();
  const trace=createSharedSaveTrace({scopeClass:'HOUSE',expectedRevision:7},'{}',upstream)!;
  trace.response(200,secret);trace.receipt({ok:true,document:{scope:'house',revision:300}});trace.finish();trace.finish();
  expect(logs()).toHaveLength(1);expect(logs()[0]).not.toHaveProperty('upstreamRequestId');expect(logs()[0].outcome).toBe('UNCONFIRMED');expect(JSON.stringify(logs())).not.toContain(secret);
 });
});
