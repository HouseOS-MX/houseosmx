import {afterEach,describe,expect,it,vi} from 'vitest';
import {fetchJson,requireJson} from '@/lib/http-json';

describe('HTTP JSON boundary',()=>{
 afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()});
 it('returns valid successful JSON',async()=>expect(await requireJson<{ok:boolean}>(Response.json({ok:true}),'Unavailable.')).toEqual({ok:true}));
 it('preserves an explicit JSON API error',async()=>await expect(requireJson(new Response(JSON.stringify({ok:false,error:'Denied.'}),{status:403,headers:{'content-type':'application/json'}}),'Unavailable.')).rejects.toThrow('Denied.'));
 it('fails gracefully for an empty response',async()=>await expect(requireJson(new Response('',{status:503}),'House Physics temporarily unavailable.')).rejects.toThrow('House Physics temporarily unavailable.'));
 it('fails gracefully for a non-JSON response',async()=>await expect(requireJson(new Response('<html>failure</html>',{status:500}),'House Physics temporarily unavailable.')).rejects.toThrow('House Physics temporarily unavailable.'));
 it('fails gracefully when a request never completes',async()=>{vi.useFakeTimers();vi.stubGlobal('fetch',vi.fn((_input:RequestInfo|URL,init?:RequestInit)=>new Promise<Response>((_,reject)=>init?.signal?.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError'))))));const pending=fetchJson('/api/physics/registry',{cache:'no-store'},'House Physics temporarily unavailable.',1000),assertion=expect(pending).rejects.toThrow('House Physics temporarily unavailable.');await vi.advanceTimersByTimeAsync(1000);await assertion});
});
