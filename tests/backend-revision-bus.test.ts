import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {PrivateRevisionBus,revisionNotice} from '@/server/backend-revision-bus';
class Socket extends EventTarget{
 sent:any[]=[];closed=false;send(value:string){this.sent.push(JSON.parse(value));}close(){this.closed=true;}
 receive(value:unknown){this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(value)}));}
 join(){this.dispatchEvent(new Event('open'));const frame=this.sent[0];this.receive({topic:frame.topic,event:'phx_reply',ref:frame.ref,payload:{status:'ok'}});}
}
const notice={scope:'housekeeping-2026-11-03',fromRevision:1,revision:2,keys:['synthetic-unit']};
let buses:PrivateRevisionBus[]=[];
beforeEach(()=>{vi.useFakeTimers()});afterEach(()=>{buses.forEach(b=>b.close());buses=[];vi.useRealTimers()});
function fixture(key='sb_secret_SYNTHETIC'){const sockets:Socket[]=[],post=vi.fn(async()=>new Response(null,{status:202}));const bus=new PrivateRevisionBus({url:'https://synthetic.invalid',key,property:'8335835769864192'},()=>{const socket=new Socket();sockets.push(socket);return socket as unknown as WebSocket;},post as typeof fetch);buses.push(bus);return{bus,sockets,post};}
it.each(['sb_secret_SYNTHETIC','synthetic.legacy.jwt'])('keeps %s in backend private transport and allowlists metadata only',async key=>{
 const {bus,sockets,post}=fixture(key),change=vi.fn();bus.subscribe({change,status:vi.fn()});sockets[0].join();
 expect(sockets[0].sent[0].payload.config).toEqual({private:true,broadcast:{self:false,ack:false},presence:{enabled:false},postgres_changes:[]});
 expect(sockets[0].sent[0].payload.access_token).toBe(key.startsWith('sb_secret_')?undefined:key);
 await bus.publish({...notice,actor:'MUST NOT LEAK',state:{private:'MUST NOT LEAK'}} as any);
 const [url,request]=post.mock.calls[0] as unknown as [string,RequestInit];expect(url).toBe('https://synthetic.invalid/realtime/v1/api/broadcast');
 expect(JSON.parse(request.body as string).messages[0]).toEqual({topic:'houseos:housekeeping:8335835769864192',event:'revision',private:true,payload:notice});expect(request.body).not.toContain('MUST NOT LEAK');
 sockets[0].receive({topic:sockets[0].sent[0].topic,event:'broadcast',payload:{event:'revision',payload:{...notice,actor:'private'}}});expect(change).toHaveBeenCalledWith(notice);
});
it('multiplexes subscribers, reuses warm connection across SSE reconnects and detects dead heartbeats',async()=>{
 const {bus,sockets}=fixture(),status=vi.fn();const a=bus.subscribe({change:vi.fn(),status}),b=bus.subscribe({change:vi.fn(),status});expect(sockets).toHaveLength(1);sockets[0].join();a();b();
 await vi.advanceTimersByTimeAsync(3000);bus.subscribe({change:vi.fn(),status});expect(sockets).toHaveLength(1);
 await vi.advanceTimersByTimeAsync(47000);expect(sockets[0].closed).toBe(true);await vi.advanceTimersByTimeAsync(1000);expect(sockets).toHaveLength(2);sockets[1].join();expect(status).toHaveBeenLastCalledWith(true);
});
it('rejects wrong scope, invalid revisions and oversized keys without raw record delivery',()=>{
 expect(revisionNotice({...notice,scope:'tools'})).toBeNull();expect(revisionNotice({...notice,fromRevision:2})).toBeNull();expect(revisionNotice({...notice,keys:Array(33).fill('x')})).toBeNull();
 const {bus,sockets}=fixture(),change=vi.fn();bus.subscribe({change,status:vi.fn()});sockets[0].join();sockets[0].receive({topic:'realtime:houseos:housekeeping:other',event:'broadcast',payload:{event:'revision',payload:notice}});expect(change).not.toHaveBeenCalled();
});
it('reports failed publication without throwing or retrying a committed action',async()=>{
 const {bus,post}=fixture();post.mockResolvedValue(new Response(null,{status:503}));expect(await bus.publish(notice)).toBe(false);expect(post).toHaveBeenCalledOnce();
});
