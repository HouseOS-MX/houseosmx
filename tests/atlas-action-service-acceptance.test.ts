import {beforeEach,describe,expect,it,vi} from 'vitest';

const mocks=vi.hoisted(()=>({acceptance:vi.fn(),profile:vi.fn(),transact:vi.fn(),environment:vi.fn()}));
vi.mock('@/server/acceptance-auth',()=>({isAcceptanceOwner:mocks.acceptance}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:mocks.profile}));
vi.mock('@/server/atlas-action-environment',()=>({assertAtlasActionEnvironment:mocks.environment}));
vi.mock('@/server/atlas-action-store',()=>({readAtlasActionState:vi.fn(),transactAtlasActionState:mocks.transact}));

import {alterAtlasAcceptanceFixture,decideAtlasAction} from '@/server/atlas-action-service';

const user={id:'ordinary-owner',userCode:'10',displayName:'Ordinary Owner',role:'Owner',active:true,createdAt:'2026-09-22T00:00:00.000Z'} as const;

describe('Phase 10 hosted acceptance fixture controls',()=>{
 beforeEach(()=>{mocks.acceptance.mockReset().mockReturnValue(false);mocks.profile.mockReset().mockResolvedValue({id:'owner',label:'Owner',mode:'USER',permissions:['PHYSICS_VIEW'],properties:'ALL'});mocks.transact.mockReset();mocks.environment.mockReset()});
 it('denies stale-target and expiry controls to every non-acceptance user before state access',async()=>{await expect(alterAtlasAcceptanceFixture(user,{id:'proposal-1',action:'EXPIRE'})).rejects.toThrow(/isolated acceptance Owner/);expect(mocks.transact).not.toHaveBeenCalled()});
 it('denies forced execution outcomes to every non-acceptance user before state access',async()=>{await expect(decideAtlasAction(user,{id:'proposal-1',action:'EXECUTE',executionMode:'FAIL'})).rejects.toThrow(/isolated acceptance Owner/);expect(mocks.transact).not.toHaveBeenCalled()});
});
