import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {readFrontDeskSource,FRONT_DESK_QUEUE_SOURCE} from '@/lib/front-desk-source-read';
import {clearClientSecurity,establishClientSecurity} from '@/lib/client-security-context';
const url='/api/integrations/cloudbeds/operations' as const;
const profile={id:'synthetic',mode:'USER',label:'Synthetic Owner',permissions:'ALL',properties:['8335835769864192']} as any;
it('keeps map, inspection and exception consumers on one in-flight queue read, not another polling stream',async()=>{
 let finish!:(r:Response)=>void;const fetcher=vi.fn((_url:string,_init?:RequestInit)=>new Promise<Response>(r=>finish=r));vi.stubGlobal('fetch',fetcher);
 const reads=[readFrontDeskSource(FRONT_DESK_QUEUE_SOURCE),readFrontDeskSource(FRONT_DESK_QUEUE_SOURCE),readFrontDeskSource(FRONT_DESK_QUEUE_SOURCE)];
 expect(fetcher).toHaveBeenCalledOnce();expect(fetcher.mock.calls[0][0]).toBe('/api/integrations/cloudbeds/operations?view=inventory-map');
 const body={ok:true,asOf:'2026-12-03T18:00:00Z',inventoryMap:{current:false},turnover:[]};finish(Response.json(body));expect((await Promise.all(reads)).map(r=>r.body)).toEqual([body,body,body]);
});
beforeEach(()=>{clearClientSecurity();establishClientSecurity({id:'synthetic-owner',role:'Owner'},profile);});
afterEach(()=>{clearClientSecurity();vi.useRealTimers();vi.unstubAllGlobals();});
it('coalesces three simultaneous current reads, preserving the original body/clock, and never caches a completed read',async()=>{
 let finish!:(r:Response)=>void;const fetcher=vi.fn(()=>new Promise<Response>(r=>finish=r));vi.stubGlobal('fetch',fetcher);
 const reads=[readFrontDeskSource(url),readFrontDeskSource(url),readFrontDeskSource(url)];expect(fetcher).toHaveBeenCalledOnce();
 const body={ok:true,asOf:'2026-12-01T20:00:00Z',turnover:[{id:'one'}]};finish(Response.json(body));expect((await Promise.all(reads)).map(r=>r.body)).toEqual([body,body,body]);
 const next=readFrontDeskSource(url);expect(fetcher).toHaveBeenCalledTimes(2);finish(Response.json({...body,asOf:'2026-12-01T20:01:00Z'}));expect((await next).body).toMatchObject({asOf:'2026-12-01T20:01:00Z'});
});
it('cancels only the departing consumer and starts a distinct explicit control reread',async()=>{
 const resolvers:Array<(r:Response)=>void>=[];const fetcher=vi.fn(()=>new Promise<Response>(r=>resolvers.push(r)));vi.stubGlobal('fetch',fetcher);
 const first=new AbortController(),a=readFrontDeskSource(url,first.signal).catch(e=>e),b=readFrontDeskSource(url);first.abort();
 expect(fetcher.mock.calls).toHaveLength(1);const c=readFrontDeskSource(url,undefined,true);expect(fetcher).toHaveBeenCalledTimes(2);
 resolvers[0](Response.json({ok:true,source:'original'}));resolvers[1](Response.json({ok:true,source:'fresh'}));expect((await b).body).toMatchObject({source:'original'});expect((await c).body).toMatchObject({source:'fresh'});expect(await a).toBeInstanceOf(Error);
});
it('does not deliver the previous account response after an authority change',async()=>{
 let finish!:(r:Response)=>void;vi.stubGlobal('fetch',vi.fn(()=>new Promise<Response>(r=>finish=r)));
 const read=readFrontDeskSource(url).catch(e=>e);establishClientSecurity({id:'another-owner',role:'Owner'},profile);finish(Response.json({ok:true,private:'old account'}));expect(await read).toBeInstanceOf(Error);
});
it('preserves non-success status and body for the existing caller guards',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>Response.json({error:'Unavailable'},{status:503})));expect(await readFrontDeskSource(url)).toEqual({ok:false,status:503,body:{error:'Unavailable'}});
});

it.each(['2026-12-02T05:59:59Z','2026-12-02T12:59:59Z'])('does not coalesce an old pending source across midnight or 07:00 at %s',async start=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(start));const resolvers:Array<(r:Response)=>void>=[];const fetcher=vi.fn(()=>new Promise<Response>(r=>resolvers.push(r)));vi.stubGlobal('fetch',fetcher);const old=readFrontDeskSource(url);vi.setSystemTime(new Date(Date.now()+2000));const fresh=readFrontDeskSource(url);expect(fetcher).toHaveBeenCalledTimes(2);resolvers[1](Response.json({ok:true,date:'new'}));resolvers[0](Response.json({ok:true,date:'old'}));expect((await fresh).body).toMatchObject({date:'new'});expect((await old).body).toMatchObject({date:'old'});
});

it('delivers the governed queue before the map and shares a single read with both consumers',async()=>{
 let sender!:ReadableStreamDefaultController<Uint8Array>;
 const stream=new ReadableStream<Uint8Array>({start(controller){sender=controller}});
 const fetcher=vi.fn(async()=>new Response(stream,{headers:{'content-type':'application/x-ndjson'}}));
 vi.stubGlobal('fetch',fetcher);
 let seen!:()=>void;
 const received=new Promise<void>(resolve=>{seen=resolve});
 const progress=vi.fn(seen);
 const first=readFrontDeskSource(FRONT_DESK_QUEUE_SOURCE,undefined,false,progress);
 const second=readFrontDeskSource(FRONT_DESK_QUEUE_SOURCE);
 const send=(data:unknown)=>sender.enqueue(new TextEncoder().encode(JSON.stringify(data)+'\n'));
 send({type:'queue',queue:{ok:true,physicalBlocks:{status:'CURRENT',unitIds:[]}}});
 await received;
 expect(progress.mock.calls[0]).toMatchObject([{body:{ok:true,inventoryMapPending:true,physicalBlocks:{status:'CURRENT'}}}]);
 send({type:'map',inventoryMap:{rooms:[]}});sender.close();
 const final=await first;expect(final.body).toMatchObject({inventoryMap:{rooms:[]}});
 expect(await second).toEqual(final);expect(fetcher).toHaveBeenCalledTimes(1);
});
