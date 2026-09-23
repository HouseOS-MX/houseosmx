import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({acceptance:vi.fn(),environment:vi.fn(),readActions:vi.fn(),transact:vi.fn()}));
vi.mock('@/server/acceptance-auth',()=>({isAcceptanceOwner:mocks.acceptance}));
vi.mock('@/server/atlas-action-environment',()=>({assertAtlasActionEnvironment:mocks.environment}));
vi.mock('@/server/atlas-action-store',()=>({readAtlasActionState:mocks.readActions}));
vi.mock('@/server/atlas-verification-store',()=>({readAtlasVerificationState:vi.fn(),transactAtlasVerificationState:mocks.transact}));
import {runAtlasVerification} from '@/server/atlas-verification-service';

const user={id:'ordinary-owner',userCode:'10',displayName:'Ordinary Owner',role:'Owner',active:true,createdAt:'2026-09-22T00:00:00.000Z'} as const;

describe('Phase 11 isolated fixture controls',()=>{
 beforeEach(()=>{mocks.acceptance.mockReset().mockReturnValue(false);mocks.environment.mockReset();mocks.readActions.mockReset();mocks.transact.mockReset()});
 it('denies synthetic evidence to non-acceptance users before state access',async()=>{await expect(runAtlasVerification(user,{id:'verification-1',action:'VERIFY_SYNTHETIC',fixture:'EXPECTED'})).rejects.toThrow(/isolated acceptance Owner/);expect(mocks.readActions).not.toHaveBeenCalled();expect(mocks.transact).not.toHaveBeenCalled()});
 it('denies synthetic time advancement to non-acceptance users before state access',async()=>{await expect(runAtlasVerification(user,{id:'verification-1',action:'REFRESH',at:'2099-01-01T00:00:00.000Z'})).rejects.toThrow(/isolated acceptance Owner/);expect(mocks.readActions).not.toHaveBeenCalled();expect(mocks.transact).not.toHaveBeenCalled()});
});
