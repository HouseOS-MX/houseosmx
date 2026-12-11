import {beforeEach,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({focus:vi.fn(),writeCase:vi.fn(),closed:vi.fn(),read:vi.fn(),save:vi.fn(),reconcile:vi.fn(),queue:vi.fn(),audit:vi.fn()}));
vi.mock('@/server/house-store',()=>({readHouseForGuestCaseAction:mocks.focus,getSharedDocument:mocks.read,saveSharedDocument:mocks.save}));
vi.mock('@/server/requirement-engine',()=>({reconcileClosedGuestCaseRequirements:mocks.closed,reconcileRequirements:mocks.reconcile,getRequirementQueue:mocks.queue}));
vi.mock('@/server/binding-store',()=>({appendOperationalEventOnce:mocks.audit,appendOperationalEvent:mocks.audit}));
import {actOnGuestCase} from '@/server/guest-case-service';
const user={id:'synthetic',displayName:'Synthetic operator'} as never;
beforeEach(()=>{vi.resetAllMocks();mocks.read.mockResolvedValue({revision:1,state:{operatingDate:'2026-09-08',guestCases:[{id:'SYNTHETIC',guest:'Synthetic',category:'Service',status:'OPEN',followUpHistory:[]}]}});mocks.save.mockResolvedValue({ok:true});mocks.reconcile.mockResolvedValue([]);mocks.audit.mockResolvedValue(undefined)});
it('waits for required reconciliation and audit without unused queue projection',async()=>{const result=await actOnGuestCase('SYNTHETIC',{type:'START_CARE'},user);expect(result.status).toBe('RECOVERY_IN_PROGRESS');expect(mocks.reconcile).toHaveBeenCalledOnce();expect(mocks.queue).not.toHaveBeenCalled();expect(mocks.save.mock.invocationCallOrder[0]).toBeLessThan(mocks.reconcile.mock.invocationCallOrder[0]);expect(mocks.reconcile.mock.invocationCallOrder[0]).toBeLessThan(mocks.audit.mock.invocationCallOrder[0]);});
it('never returns success if reconciliation fails',async()=>{mocks.reconcile.mockRejectedValue(new Error('source unavailable'));await expect(actOnGuestCase('SYNTHETIC',{type:'START_CARE'},user)).rejects.toThrow('source unavailable');expect(mocks.audit).not.toHaveBeenCalled();});
it('never returns success if final audit fails',async()=>{mocks.audit.mockRejectedValue(new Error('audit unavailable'));await expect(actOnGuestCase('SYNTHETIC',{type:'START_CARE'},user)).rejects.toThrow('audit unavailable');});

const close=()=>actOnGuestCase('SYNTHETIC',{type:'CLOSE_GUEST_CASE',note:'Replacement supplied',outcome:'HANDLED_AT_DESK'},user,{expectedVersion:0,operationId:'7bf1b452-92f6-4ba7-97d9-fce62db3d6c3'});
const source=()=>({document:{revision:1,state:{
 operatingDate:'2026-09-08',guestCases:[{id:'SYNTHETIC',guest:'Synthetic',category:'Complaint',status:'WAITING_OPS',followUpStatus:'NOT_REQUIRED'}],
 publishedRoster:null,rooms:{},roomControls:{},exceptions:[],tasks:[],eventItems:[],eventPreflight:{},
 cashRequests:[],cashSources:{},payments:[],auditTrail:[],handovers:[],standardAudits:[],
}},save:mocks.writeCase});
it('retries a revision conflict with a fresh source and waits for case-specific work and the closure audit',async()=>{
 mocks.focus.mockImplementation(source);mocks.writeCase.mockResolvedValueOnce({ok:false}).mockResolvedValueOnce({ok:true});
 const saved=await close();
 expect(saved.status).toBe('RESOLVED');
 expect(mocks.focus).toHaveBeenCalledTimes(2);
 expect(mocks.focus).toHaveBeenCalledWith('SYNTHETIC');
 expect(mocks.read).not.toHaveBeenCalled();expect(mocks.save).not.toHaveBeenCalled();
 expect(mocks.reconcile).not.toHaveBeenCalled();expect(mocks.closed).toHaveBeenCalledExactlyOnceWith('SYNTHETIC');
 expect(mocks.writeCase.mock.invocationCallOrder[1]).toBeLessThan(mocks.closed.mock.invocationCallOrder[0]);
 expect(mocks.closed.mock.invocationCallOrder[0]).toBeLessThan(mocks.audit.mock.invocationCallOrder[0]);
 expect(mocks.audit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({eventType:'GUEST_CASE_CLOSED',sourceRef:'SYNTHETIC',personId:'synthetic'}));
});
it.each(['closed','audit'] as const)('does not confirm a closure on %s failure',async phase=>{
 mocks.focus.mockImplementation(source);mocks.writeCase.mockResolvedValue({ok:true});mocks[phase].mockRejectedValue(new Error('Unavailable'));
 await expect(close()).rejects.toThrow('Unavailable');
 if(phase==='closed')expect(mocks.audit).not.toHaveBeenCalled();
});
