import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {beforeEach,afterEach,expect,it,vi} from 'vitest';
import {useFrontDeskInspectionAction} from '@/lib/use-front-desk-inspection-action';
import {TURNOVER_ACCEPTANCE_CRITERIA,createTurnoverAcceptanceRecord} from '@/domain/turnover-acceptance';
import type {CloudbedsWorkState} from '@/domain/cloudbeds-work';
const security=vi.hoisted(()=>({generation:1,deny:vi.fn()}));
vi.mock('@/lib/client-security-context',()=>({getClientSecuritySnapshot:()=>({generation:security.generation,phase:'VERIFIED'}),isClientSecurityCurrent:(s:{generation:number})=>s.generation===security.generation,rejectCurrentAuthorization:security.deny,ClientSecurityChangedError:class extends Error{},SourceAuthorizationError:class extends Error{}}));
const date='2026-12-01',stamp=date+'T19:31:00Z',criteria=TURNOVER_ACCEPTANCE_CRITERIA.map(x=>x.id);
const saved:CloudbedsWorkState={status:'VERIFIED',evidence:[],verifier:'Synthetic inspector',updatedBy:'Synthetic inspector',updatedAt:stamp,acceptance:createTurnoverAcceptanceRecord(criteria,'Synthetic inspector',stamp)};
let result:ReturnType<typeof useFrontDeskInspectionAction>,root:ReactTestRenderer;
function Probe({scope='A'}:{scope?:string}){result=useFrontDeskInspectionAction(date,scope);return null;}
const read=(state:CloudbedsWorkState=saved)=>Response.json({scope:'housekeeping-'+date,revision:4,state:{A:state},removedIds:[]});
beforeEach(async()=>{security.generation=1;security.deny.mockClear();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',vi.fn(async(_url:unknown,init?:RequestInit)=>init?.method==='POST'?Response.json({ok:true,committed:true,workRevision:4,workState:saved}):read()));await act(async()=>{root=create(<Probe/>)});});
afterEach(async()=>{await act(async()=>root.unmount());vi.unstubAllGlobals();});
it('shows immediate pending feedback and confirms only an exact canonical record, with one POST and one narrow GET',async()=>{
 let finish!:(r:Response)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise(r=>{finish=r;}));let done!:Promise<boolean>;
 await act(async()=>{done=result.save('A','Room 04 Bed 3','VERIFY',undefined,criteria);});expect(result.feedback?.phase).toBe('SAVING');expect(result.blocked('A')).toBe(true);
 await act(async()=>{finish(Response.json({ok:true,committed:true,workRevision:4,workState:saved}));expect(await done).toBe(true);});
 expect(result.feedback?.phase).toBe('CONFIRMED');expect(result.confirmed.A).toEqual(saved);expect(fetch).toHaveBeenCalledTimes(2);
 expect(String(vi.mocked(fetch).mock.calls[1][0])).toBe('/api/housekeeping/work?date=2026-12-01&id=A&revision=4');
});
it('double tap cannot issue a second inspection before React renders',async()=>{
 let finish!:(r:Response)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise(r=>{finish=r;}));let done!:Promise<boolean>;
 await act(async()=>{done=result.save('A','Bed A','VERIFY',undefined,criteria);expect(await result.save('A','Bed A','VERIFY',undefined,criteria)).toBe(false);});
 expect(fetch).toHaveBeenCalledTimes(1);await act(async()=>{finish(Response.json({ok:true,committed:true,workRevision:4,workState:saved}));await done;});
});
it('does not send the same successfully completed intent again, but permits a deliberate new work baseline',async()=>{
 await act(async()=>{expect(await result.save('A','Bed A','VERIFY',undefined,criteria,'OPEN:original')).toBe(true);});
 await act(async()=>{expect(await result.save('A','Bed A','VERIFY',undefined,criteria,'OPEN:original')).toBe(false);});
 expect(vi.mocked(fetch).mock.calls.filter(x=>x[1]?.method==='POST')).toHaveLength(1);
 await act(async()=>{expect(await result.save('A','Bed A','VERIFY',undefined,criteria,'REJECTED:later')).toBe(true);});
 expect(vi.mocked(fetch).mock.calls.filter(x=>x[1]?.method==='POST')).toHaveLength(2);
});
it('retains an unknown lost response, permits saved-only checking, and never claims the original attempt without a receipt',async()=>{
 vi.mocked(fetch).mockRejectedValueOnce(new Error('Connection lost'));
 await act(async()=>{await result.save('A','Bed A','VERIFY',undefined,criteria);});expect(result.feedback?.phase).toBe('UNCONFIRMED');
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({scope:'housekeeping-'+date,revision:4})).mockResolvedValueOnce(read());
 await act(async()=>{await result.check();});expect(result.confirmed.A.status).toBe('VERIFIED');expect(result.feedback?.phase).toBe('UNCONFIRMED');expect(result.feedback?.message).toContain('No receipt');
 await act(async()=>{await result.save('A','Bed A','VERIFY',undefined,criteria);});expect(vi.mocked(fetch).mock.calls.filter(x=>x[1]?.method==='POST')).toHaveLength(1);
});
it('does not label a differing actor/state/criteria as the original saved inspection',async()=>{
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:true,committed:true,workRevision:4,workState:saved})).mockResolvedValueOnce(read({...saved,verifier:'Another inspector'}));
 await act(async()=>{await result.save('A','Bed A','VERIFY',undefined,criteria);});expect(result.feedback?.phase).toBe('UNCONFIRMED');expect(result.confirmed).toEqual({});
});
it('a matched saved receipt after a failed GET can be confirmed by explicit read-only checking',async()=>{
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:true,committed:true,workRevision:4,workState:saved})).mockRejectedValueOnce(Error('read unavailable'));
 await act(async()=>{await result.save('A','Bed A','VERIFY',undefined,criteria);});await act(async()=>{await result.check();});expect(result.feedback?.phase).toBe('CONFIRMED');expect(vi.mocked(fetch).mock.calls.filter(x=>x[1]?.method==='POST')).toHaveLength(1);
});
it('a durable inspection with unconfirmed Requirement projection is not advertised as fully confirmed',async()=>{
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:false,committed:true,workRevision:4,workState:saved},{status:503}));
 await act(async()=>{await result.save('A','Bed A','VERIFY',undefined,criteria);});await act(async()=>{await result.check();});expect(result.confirmed.A.status).toBe('VERIFIED');expect(result.feedback?.phase).toBe('UNCONFIRMED');expect(result.feedback?.message).toContain('Requirement');
});
it('preserves real rejection reason and a deliberate corrected save after a definite refusal',async()=>{
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({error:'Occupied unit'},{status:409}));await act(async()=>{await result.save('A','Bed A','VERIFY',undefined,criteria);});expect(result.feedback?.phase).toBe('FAILED');expect(result.blocked('A')).toBe(false);
 const rejected:CloudbedsWorkState={status:'REJECTED',evidence:[],rejectionReason:'Still dirty',updatedBy:'Synthetic inspector',updatedAt:stamp};
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({ok:true,committed:true,workRevision:4,workState:rejected})).mockResolvedValueOnce(read(rejected));await act(async()=>{await result.save('A','Bed A','REJECT','Still dirty');});expect(result.feedback?.phase).toBe('CONFIRMED');expect(result.confirmed.A.rejectionReason).toBe('Still dirty');
});
it('does not discard another unresolved bed when proceeding to the next bed',async()=>{
 vi.mocked(fetch).mockRejectedValueOnce(Error('Lost reply'));await act(async()=>{await result.save('A','Bed A','VERIFY',undefined,criteria);});
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({error:'Occupied unit'},{status:409}));await act(async()=>{await result.save('B','Bed B','VERIFY',undefined,criteria);});expect(result.feedbacks.A.phase).toBe('UNCONFIRMED');expect(result.feedbacks.B.phase).toBe('FAILED');expect(result.blocked('A')).toBe(true);
});
it('ignores a late result after account/property change',async()=>{
 let finish!:(r:Response)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise(r=>{finish=r;}));let done!:Promise<boolean>;await act(async()=>{done=result.save('A','Bed A','VERIFY',undefined,criteria);});await act(async()=>root.update(<Probe scope="B"/>));await act(async()=>{finish(Response.json({ok:true,committed:true,workRevision:4,workState:saved}));await done;});expect(result.confirmed).toEqual({});expect(result.feedback).toBeNull();expect(fetch).toHaveBeenCalledTimes(1);
});
it('retains uncertainty without a stuck busy lock when same-account verification changes mid-save',async()=>{
 let finish!:(r:Response)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise(r=>{finish=r;}));let done!:Promise<boolean>;
 await act(async()=>{done=result.save('A','Bed A','VERIFY',undefined,criteria);});security.generation++;
 await act(async()=>{finish(Response.json({ok:true,committed:true,workRevision:4,workState:saved}));await done;});
 expect(result.confirmed).toEqual({});expect(result.feedback?.phase).toBe('UNCONFIRMED');expect(result.blocked('A')).toBe(true);expect(result.blocked('B')).toBe(false);
 await act(async()=>{await result.save('A','Bed A','VERIFY',undefined,criteria);});expect(fetch).toHaveBeenCalledTimes(1);
});

it('permits local staging on a different bed while retaining the global one-request fence through readback',async()=>{
 let finish!:(r:Response)=>void;vi.mocked(fetch).mockImplementationOnce(()=>new Promise(r=>finish=r));let done!:Promise<boolean>;
 await act(async()=>{done=result.save('A','Bed A','VERIFY',undefined,criteria)});expect(result.blocked('A')).toBe(true);expect(result.blocked('B')).toBe(false);
 await act(async()=>{expect(await result.save('B','Bed B','VERIFY',undefined,criteria)).toBe(false)});expect(fetch).toHaveBeenCalledTimes(1);
 await act(async()=>{finish(Response.json({ok:true,committed:true,workRevision:4,workState:saved}));await done});expect(result.blocked('A')).toBe(false);expect(result.confirmed.A).toEqual(saved);expect(fetch).toHaveBeenCalledTimes(2);
});
it('loads an existing verified bed immediately after another inspector saved it, without attributing a second verification',async()=>{
 const refresh=vi.fn();
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({alreadyInspected:true,refreshInspection:true,error:'Already saved'},{status:409}))
   .mockResolvedValueOnce(Response.json({scope:'housekeeping-'+date,revision:4})).mockResolvedValueOnce(read());
 await act(async()=>{expect(await result.save('A','Bed A','VERIFY',undefined,criteria,undefined,'A',refresh)).toBe(false);});
 expect(refresh).toHaveBeenCalledOnce();
 expect(result.confirmed.A).toEqual(saved);expect(result.revisions.A).toBe(4);
 expect(result.feedback?.phase).toBe('RECORDED');
 expect(vi.mocked(fetch).mock.calls.filter(x=>x[1]?.method==='POST')).toHaveLength(1);
});
it('keeps an unavailable existing inspection blocked until a saved-only check succeeds',async()=>{
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({alreadyInspected:true,refreshInspection:true,error:'Already saved'},{status:409}))
   .mockRejectedValueOnce(Error('Read unavailable'));
 await act(async()=>{await result.save('A','Bed A','VERIFY',undefined,criteria)});
 expect(result.feedback?.phase).toBe('UNCONFIRMED');expect(result.blocked('A')).toBe(true);
 vi.mocked(fetch).mockResolvedValueOnce(Response.json({scope:'housekeeping-'+date,revision:4})).mockResolvedValueOnce(read());
 await act(async()=>{await result.check('A')});
 expect(result.feedback?.phase).toBe('RECORDED');expect(result.confirmed.A).toEqual(saved);
 expect(vi.mocked(fetch).mock.calls.filter(x=>x[1]?.method==='POST')).toHaveLength(1);
});
