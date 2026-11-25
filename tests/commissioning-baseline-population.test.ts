import {beforeEach,expect,it,vi} from 'vitest';
import {planCurrentRequirementDemand} from '@/domain/requirement-current-demand';
import {baselineResetCommand,resetCommand} from '@/domain/commissioning-reset';
import {row,context} from './helpers/current-demand-fixture';
const mocks=vi.hoisted(()=>({document:vi.fn(),proof:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:mocks.document,storageMode:()=> 'sqlite'}));
vi.mock('@/server/binding-store',()=>({readCommissioningBaselineProof:mocks.proof}));
import {baselineReadStamp,commissioningBaselineRetiredIds} from '@/server/commissioning-baseline';
import {createOwnerReadDiagnostic,withOwnerReadDiagnostic,ownerReadPhase,ownerReadAttempt} from '@/server/owner-attention-read-diagnostic';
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

it('keeps shared frozen baseline errors unchanged and diagnostic attempts local to concurrent Owner readers',async()=>{
 const error=Object.freeze(Error('Shared canonical proof unavailable')),before=Object.getOwnPropertyDescriptors(error);
 let reject!:(error:unknown)=>void;const shared=new Promise((_,r)=>{reject=r;});mocks.proof.mockReturnValue(shared);
 const first=createOwnerReadDiagnostic(),second=createOwnerReadDiagnostic();
 const run=(d:typeof first,attempt:1|2)=>withOwnerReadDiagnostic(d,async()=>{ownerReadAttempt(attempt);ownerReadPhase('POPULATION_OTHER');try{await commissioningBaselineRetiredIds([],{});}catch(caught){return caught;}});
 const one=run(first,1),two=run(second,2),outside=commissioningBaselineRetiredIds([],{}).catch(caught=>caught);
 reject(error);expect(await one).toBe(error);expect(await two).toBe(error);expect(await outside).toBe(error);
 expect(first).toEqual({phase:'BASELINE_RPC',attempt:1});expect(second).toEqual({phase:'BASELINE_RPC',attempt:2});
 expect(Object.getOwnPropertyDescriptors(error)).toEqual(before);expect(ownerReadPhase('SAVED_INPUTS')).toBeUndefined();expect(mocks.proof).toHaveBeenCalledTimes(3);
});

it('preserves primitive proof failures and distinguishes shape/stamp guards without message matching',async()=>{
 const r=row('known',{updatedAt:'2026-11-11T12:00:00.123+00:00'});
 for(const [proof,error,phase] of [[undefined,'primitive failure','BASELINE_RPC'],[null,undefined,'BASELINE_SHAPE'],[{schemaVersion:1,propertyId:'8335835769864192',proofs:[{id:r.id,updatedAt:'2026-11-11T12:00:01.123000Z',controlUpdatedAt:null}]},undefined,'BASELINE_VERSION']] as const){
  const d=createOwnerReadDiagnostic();if(error)mocks.proof.mockRejectedValue(error);else mocks.proof.mockResolvedValue(proof);
  const caught=await withOwnerReadDiagnostic(d,async()=>{try{await commissioningBaselineRetiredIds([r],{});}catch(c){return c;}});
  if(error)expect(caught).toBe(error);else expect(caught).toBeInstanceOf(Error);expect(d.phase).toBe(phase);
 }
});

it('restores the caller phase only after successful baseline classification or preinstall absence',async()=>{
 const d=createOwnerReadDiagnostic();mocks.proof.mockResolvedValue({schemaVersion:1,propertyId:'8335835769864192',proofs:[]});
 await withOwnerReadDiagnostic(d,async()=>{ownerReadPhase('POPULATION_OTHER');expect(await commissioningBaselineRetiredIds([],{})).toEqual(new Set());expect(d.phase).toBe('POPULATION_OTHER');
  mocks.document.mockResolvedValue({state:{}});expect(await commissioningBaselineRetiredIds([],{})).toEqual(new Set());expect(d.phase).toBe('POPULATION_OTHER');});
 expect(mocks.proof).toHaveBeenCalledOnce();
});

it('does not attribute a failed preliminary storage read to an RPC that never ran',async()=>{
 const d=createOwnerReadDiagnostic(),error=Object.freeze(Error('Preinstall storage unavailable'));mocks.document.mockRejectedValue(error);
 const caught=await withOwnerReadDiagnostic(d,async()=>{ownerReadPhase('POPULATION_OTHER');try{await commissioningBaselineRetiredIds([],{});}catch(e){return e;}});
 expect(caught).toBe(error);expect(d).toEqual({phase:'POPULATION_OTHER',attempt:1});expect(mocks.proof).not.toHaveBeenCalled();
});
