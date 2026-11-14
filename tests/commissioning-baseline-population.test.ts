import {beforeEach,expect,it,vi} from 'vitest';
import {planCurrentRequirementDemand} from '@/domain/requirement-current-demand';
import {baselineResetCommand,resetCommand} from '@/domain/commissioning-reset';
import {row,context} from './helpers/current-demand-fixture';
const mocks=vi.hoisted(()=>({document:vi.fn(),proof:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:mocks.document,storageMode:()=> 'sqlite'}));
vi.mock('@/server/binding-store',()=>({readCommissioningBaselineProof:mocks.proof}));
import {baselineReadStamp,commissioningBaselineRetiredIds} from '@/server/commissioning-baseline';
beforeEach(()=>{vi.clearAllMocks();mocks.document.mockResolvedValue({state:{baseline:{schemaVersion:1}}});});
it('applies confirmed baseline history before unavailable PMS without changing work or physical blocks',()=>{
 const r=row('FD-AUTO-MOVE-OLD',{source:'GUEST',subjectType:'GUEST_CASE',guestCaseId:'FD-AUTO-MOVE-OLD',status:'WAITING_VERIFICATION'}),ctx=context({source:null,commissioningBaselineRetiredIds:new Set([r.id]),rooms:{'room-1':'BLOCKED'}}),before=JSON.stringify({r,ctx});
 const p=planCurrentRequirementDemand([r],ctx);expect(p.current).toHaveLength(0);expect(p.historical[0].reasonCode).toBe('COMMISSIONING_BASELINE');expect(p.historical[0].requirement.status).toBe('WAITING_VERIFICATION');expect(JSON.stringify({r,ctx})).toBe(before);
});
it('new C blocked-work and D turnover occurrences are not hidden merely because other rows were baselined',()=>{
 const old=row('turnover-2026-10-01-old'),fresh=row('turnover-2026-10-01-new',{status:'BLOCKED'}),p=planCurrentRequirementDemand([old,fresh],context({source:null,commissioningBaselineRetiredIds:new Set([old.id])}));
 expect(p.current.map(r=>r.id)).toEqual([fresh.id]);expect(p.current[0].status).toBe('BLOCKED');
});
it('version-tags expanded commands and refuses legacy commands/tokens instead of widening old clients silently',()=>{
 const command={requestId:'11111111-1111-4111-8111-111111111111',expectedActorId:'owner',reason:'Synthetic reset',previewToken:'baseline:'+'a'.repeat(32),operation:'BASELINE_RETIREMENT'};
 expect(baselineResetCommand(command,'owner').operation).toBe('BASELINE_RETIREMENT');expect(()=>resetCommand(command,'owner')).toThrow();expect(()=>baselineResetCommand({...command,operation:undefined},'owner')).toThrow();expect(()=>baselineResetCommand({...command,previewToken:'a'.repeat(32)},'owner')).toThrow();
});
it('normalizes read-proof microseconds without using them as the retirement identity',()=>{
 expect(baselineReadStamp('2026-11-11T12:00:00.123+00:00')).toBe('2026-11-11T12:00:00.123000Z');expect(baselineReadStamp('2026-11-11 12:00:00.123001+00')).toBe('2026-11-11T12:00:00.123001Z');expect(baselineReadStamp('invalid')).toBeUndefined();
});
it('does not query the new RPC before a full baseline exists',async()=>{
 mocks.document.mockResolvedValue({state:{schemaVersion:1}});expect((await commissioningBaselineRetiredIds([],{})).size).toBe(0);expect(mocks.proof).not.toHaveBeenCalled();
});
it('does not mistake malformed saved baseline evidence for an absent baseline',async()=>{
 mocks.document.mockResolvedValue({state:{baseline:null}});mocks.proof.mockRejectedValue(Error('Baseline evidence unavailable'));
 await expect(commissioningBaselineRetiredIds([],{})).rejects.toThrow('Baseline evidence unavailable');expect(mocks.proof).toHaveBeenCalledOnce();
});
it('accepts only proofs bound to the same saved Requirement/control read; concurrent writes become unavailable, never false zero',async()=>{
 const r=row('known',{updatedAt:'2026-11-11T12:00:00.123+00:00'});mocks.proof.mockResolvedValue({schemaVersion:1,propertyId:'8335835769864192',proofs:[{id:r.id,updatedAt:'2026-11-11T12:00:00.123000Z',controlUpdatedAt:null}]});
 expect(await commissioningBaselineRetiredIds([r],{})).toEqual(new Set([r.id]));
 await expect(commissioningBaselineRetiredIds([{...r,updatedAt:'2026-11-11T12:00:00.123001Z'}],{})).rejects.toThrow(/changed during read/);
 mocks.proof.mockRejectedValue(Error('Storage unavailable'));await expect(commissioningBaselineRetiredIds([r],{})).rejects.toThrow(/Storage unavailable/);
});
