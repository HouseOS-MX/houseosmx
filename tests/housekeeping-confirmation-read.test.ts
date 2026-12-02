import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {checkCleaningSave} from '@/lib/housekeeping-confirmation';
const date='2026-11-27',id='turnover-2026-11-27-synthetic',scope='housekeeping-'+date;
const state={status:'IN_PROGRESS' as const,evidence:[],updatedAt:'2026-11-27T17:00:00Z',updatedBy:'Original synthetic actor'};
const doc=(revision=7)=>({scope,revision,state:{[id]:state},removedIds:[],updatedAt:state.updatedAt,updatedBy:state.updatedBy});
beforeEach(()=>vi.stubGlobal('fetch',vi.fn(async()=>Response.json(doc()))));
afterEach(()=>vi.unstubAllGlobals());
it('confirms the exact original physical save with one read and preserves its actor/time',async()=>{
 const result=await checkCleaningSave(date,id,{revision:7,state});expect(result.receiptMatches).toBe(true);expect(result.state?.updatedAt).toBe(state.updatedAt);expect(result.state?.updatedBy).toBe(state.updatedBy);
 expect(fetch).toHaveBeenCalledOnce();const [url,init]=vi.mocked(fetch).mock.calls[0];expect(String(url)).toContain('/api/housekeeping/work?');expect(init).toEqual({cache:'no-store',signal:expect.any(AbortSignal)});
});
it('uses metadata then a bounded saved-record GET when the write response was lost, without claiming a matching receipt',async()=>{
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({scope,revision:7}));const result=await checkCleaningSave(date,id);expect(result.receiptMatches).toBe(false);expect(result.state?.status).toBe('IN_PROGRESS');
 expect(vi.mocked(fetch).mock.calls.map(([url])=>String(url))).toEqual([`/api/shared/${scope}?metadata=1`,`/api/housekeeping/work?date=${date}&id=${id}&revision=7`]);expect(vi.mocked(fetch).mock.calls.every(([,init])=>!init?.method)).toBe(true);
});
it('allows one revision reset read when another bed changed, with no replay of either action',async()=>{
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({revision:8,reset:true},{status:409})).mockResolvedValueOnce(Response.json(doc(8)));
 expect((await checkCleaningSave(date,id,{revision:7,state})).receiptMatches).toBe(true);expect(fetch).toHaveBeenCalledTimes(2);expect(String(vi.mocked(fetch).mock.calls[1][0])).toContain('revision=8');
});
it('stops when a second concurrent edit overtakes the bounded read instead of looping',async()=>{
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({revision:8,reset:true},{status:409})).mockResolvedValueOnce(Response.json({revision:9,reset:true},{status:409}));
 await expect(checkCleaningSave(date,id,{revision:7,state})).rejects.toThrow('changed again');expect(fetch).toHaveBeenCalledTimes(2);
});
it.each([401,403,503])('keeps HTTP %i unconfirmed and read-only',async status=>{
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({error:'Unavailable'},{status}));await expect(checkCleaningSave(date,id,{revision:7,state})).rejects.toThrow('unavailable');expect(fetch).toHaveBeenCalledOnce();expect(vi.mocked(fetch).mock.calls[0][1]?.method).toBeUndefined();
});
it.each([{...doc(),scope:'housekeeping-other'},{...doc(),revision:6},{...doc(),state:[]},{...doc(),removedIds:null}])('rejects a wrong-scope, stale or incomplete read',async value=>{
 vi.mocked(fetch).mockResolvedValueOnce(Response.json(value));await expect(checkCleaningSave(date,id,{revision:7,state})).rejects.toThrow('unavailable');
});
it('does not identify a different status/actor/version or a removed record as the original receipt',async()=>{
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({...doc(),state:{[id]:{...state,status:'SUBMITTED',updatedBy:'Other operator'}}}));expect((await checkCleaningSave(date,id,{revision:7,state})).receiptMatches).toBe(false);
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({...doc(),state:{},removedIds:[id]}));expect(await checkCleaningSave(date,id,{revision:7,state})).toMatchObject({state:null,receiptMatches:false});
});
