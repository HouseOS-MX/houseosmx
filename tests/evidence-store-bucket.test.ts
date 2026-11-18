import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {storeEvidence,readEvidence} from '@/server/evidence-store';

const f=vi.hoisted(()=>({retain:vi.fn(),actor:{actorUserId:'synthetic-reporter',actorName:'Synthetic Reporter'}}));
vi.mock('@/server/human-attribution-context',()=>({currentHumanAttribution:async()=>f.actor,isSystemAuthor:()=>false}));
vi.mock('@/server/evidence-attribution',()=>({retainEvidenceUploader:(path:string)=>f.retain(path)}));
const origin='https://synthetic-storage.invalid';
const bytes=new Uint8Array([137,80,78,71,13,10,26,10,1,2,3,4]);
const upload=()=>storeEvidence({date:'2026-11-17',workId:'bathroom-synthetic-report',name:'synthetic.png',contentType:'image/png',bytes:bytes.buffer as ArrayBuffer,uploadedBy:'Synthetic Reporter'});
const missing={statusCode:'404',code:'NoSuchBucket',error:'NoSuchBucket',message:'Bucket not found'};
let requests:{url:string;init?:RequestInit}[];
let bucketStatus:number,bucketBody:string,createStatus:number,uploadStatus:number;
let saved:Uint8Array|undefined;

beforeEach(()=>{
 vi.stubEnv('SUPABASE_URL',origin);vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_synthetic_not_a_credential');vi.stubEnv('HOUSEOS_EVIDENCE_BUCKET','synthetic-private-evidence');
 vi.clearAllMocks();f.retain.mockResolvedValue(undefined);requests=[];saved=undefined;bucketStatus=400;bucketBody=JSON.stringify(missing);createStatus=200;uploadStatus=200;
 vi.stubGlobal('fetch',vi.fn(async(input:string|URL|Request,init?:RequestInit)=>{
  const url=String(input);if(!url.startsWith(origin+'/'))throw Error('Non-synthetic request forbidden');requests.push({url,init});
  if(url===origin+'/storage/v1/bucket/synthetic-private-evidence')return new Response(bucketBody,{status:bucketStatus});
  if(url===origin+'/storage/v1/bucket')return Response.json({},{status:createStatus});
  if(url.includes('/object/authenticated/'))return new Response(saved?saved.slice().buffer as ArrayBuffer:null,{headers:{'content-type':'image/png'}});
  if(url.includes('/object/')){if(uploadStatus===200)saved=new Uint8Array(init?.body as Uint8Array);return Response.json({},{status:uploadStatus});}
  throw Error('Unexpected synthetic request');
 }));
});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});

it('accepts the observed legacy HTTP 400 NoSuchBucket response, retains attribution and reads the saved private bytes',async()=>{
 const evidence=await upload();
 expect(requests.map(r=>r.init?.method||'GET')).toEqual(['GET','POST','POST']);
 expect(JSON.parse(String(requests[1].init?.body))).toEqual({id:'synthetic-private-evidence',name:'synthetic-private-evidence',public:false,file_size_limit:15*1024*1024});
 expect(requests[2].init?.headers).toMatchObject({'content-type':'image/png','x-upsert':'false'});
 expect(f.retain).toHaveBeenCalledExactlyOnceWith(evidence.path);
 expect(evidence).toMatchObject({uploadedBy:'Synthetic Reporter',uploadedByUserId:'synthetic-reporter',size:bytes.length});
 expect((await readEvidence(evidence.path!)).bytes).toEqual(bytes);
 expect(requests.at(-1)?.url).toContain('/object/authenticated/synthetic-private-evidence/');
});

it.each(['code','error'])('recognizes the explicit structured %s discriminator without relying on message text',async key=>{
 bucketBody=JSON.stringify({[key]:'NoSuchBucket'});expect((await upload()).path).toBeTruthy();expect(requests).toHaveLength(3);
});
it.each([404,200])('preserves existing missing/existing bucket behavior for HTTP %s',async status=>{
 bucketStatus=status;await upload();expect(requests).toHaveLength(status===404?3:2);
});
it('preserves the existing concurrent bucket-creation conflict handling',async()=>{createStatus=409;expect((await upload()).path).toBeTruthy();});
it.each([
 [400,{code:'AccessDenied',message:'Bucket not found'}],
 [400,{code:'NoSuchKey'}],
 [400,{statusCode:'404',message:'Bucket not found'}],
 [400,{error:{code:'NoSuchBucket'}}],
 [400,null],[400,[]],[400,'NoSuchBucket'],
 [401,missing],[403,missing],[429,missing],[500,missing]
])('does not create or upload for unrelated HTTP %s response %j',async(status,body)=>{
 bucketStatus=status as number;bucketBody=JSON.stringify(body);
 await expect(upload()).rejects.toThrow('Evidence bucket check failed');
 expect(requests).toHaveLength(1);expect(saved).toBeUndefined();expect(f.retain).not.toHaveBeenCalled();
});
it('fails closed for malformed/non-JSON HTTP 400',async()=>{
 bucketBody='Bucket not found';await expect(upload()).rejects.toThrow('Evidence bucket check failed (400)');expect(requests).toHaveLength(1);
});
it('does not claim success or upload when private bucket creation fails',async()=>{
 createStatus=403;await expect(upload()).rejects.toThrow('Evidence bucket creation failed');expect(requests).toHaveLength(2);expect(saved).toBeUndefined();expect(f.retain).not.toHaveBeenCalled();
});
it('does not claim success when object upload fails',async()=>{
 uploadStatus=503;await expect(upload()).rejects.toThrow('Evidence upload failed');expect(saved).toBeUndefined();expect(f.retain).not.toHaveBeenCalled();
});
it('does not claim success when uploader attribution cannot persist',async()=>{
 f.retain.mockRejectedValue(Error('Synthetic attribution unavailable'));await expect(upload()).rejects.toThrow('Synthetic attribution unavailable');expect(f.retain).toHaveBeenCalledOnce();
});
