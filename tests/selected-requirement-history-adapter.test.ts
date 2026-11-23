import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {previewSelectedAttention,recordSelectedAttention,readSelectedAttentionReceipt} from '@/server/binding-store';
import type {AttentionSelection,AttentionHistoryCommand} from '@/domain/requirement-attention-history';
const owner='11111111-1111-4111-8111-111111111111',property='8335835769864192',id='22222222-2222-4222-8222-222222222222';
const selection={schemaVersion:1,propertyId:property,reviewedAt:'2026-11-23T14:04:38.283000Z',keepMaintenance:{id,updatedAt:'2026-11-17T23:45:51.623000Z',rowHash:'b'.repeat(32)},versions:[]} as AttentionSelection;
const command:AttentionHistoryCommand={operation:'SELECTED_ATTENTION_HISTORY',requestId:id,expectedActorId:owner,previewToken:'selected:'+'a'.repeat(32),reason:'Synthetic adapter contract only',selection};
beforeEach(()=>{vi.stubEnv('SUPABASE_URL','https://selected-history.invalid');vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_fixture');vi.stubGlobal('fetch',vi.fn(async()=>Response.json({receipt:null})));});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
it('uses only the existing managed project boundary and exact bounded manifest/actor/request fields',async()=>{
 await previewSelectedAttention(owner,property,selection);await recordSelectedAttention(owner,property,command);await readSelectedAttentionReceipt(owner,property,id);
 const calls=vi.mocked(fetch).mock.calls;expect(calls).toHaveLength(3);expect(String(calls[0][0])).toBe('https://selected-history.invalid/rest/v1/rpc/houseos_preview_selected_attention');expect(JSON.parse(String(calls[0][1]?.body))).toEqual({p_actor:owner,p_property:property,p_selection:selection});
 expect(JSON.parse(String(calls[1][1]?.body))).toEqual({p_actor:owner,p_property:property,p_selection:selection,p_request:id,p_token:command.previewToken,p_reason:command.reason});
 const read=new URL(String(calls[2][0]));expect(read.pathname).toBe('/rest/v1/rpc/houseos_read_selected_attention_receipt');expect(Object.fromEntries(read.searchParams)).toEqual({p_actor:owner,p_property:property,p_request:id});
 for(const [_url,init]of calls){expect(init?.cache).toBe('no-store');expect(init?.signal).toBeInstanceOf(AbortSignal);}
});
it('never automatically replays the mutation after an ambiguous network result',async()=>{
 vi.stubGlobal('fetch',vi.fn(async()=>{throw Error('Synthetic lost response');}));await expect(recordSelectedAttention(owner,property,command)).rejects.toThrow(/lost response/);expect(fetch).toHaveBeenCalledTimes(1);
});
it('uses the existing administrative 15-second limit for all three calls',async()=>{
 const timeout=vi.spyOn(AbortSignal,'timeout');try{await previewSelectedAttention(owner,property,selection);await recordSelectedAttention(owner,property,command);await readSelectedAttentionReceipt(owner,property,id);expect(timeout.mock.calls).toEqual([[15000],[15000],[15000]]);}finally{timeout.mockRestore();}
});
