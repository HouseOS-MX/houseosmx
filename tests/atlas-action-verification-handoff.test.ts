import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({execute:vi.fn(),transact:vi.fn(),ensure:vi.fn(),profile:vi.fn(),environment:vi.fn()}));
vi.mock('@/domain/atlas-action',()=>({addSyntheticAtlasTarget:vi.fn(),approveAtlasAction:vi.fn(),atlasActionFingerprint:vi.fn(),createAtlasActionProposal:vi.fn(),createSyntheticAtlasTarget:vi.fn(),declineAtlasAction:vi.fn(),verifyAtlasAction:vi.fn(),executeAtlasAction:mocks.execute}));
vi.mock('@/server/access-control',()=>({resolvedAccessProfileForUser:mocks.profile}));
vi.mock('@/server/atlas-action-environment',()=>({assertAtlasActionEnvironment:mocks.environment}));
vi.mock('@/server/atlas-action-store',()=>({readAtlasActionState:vi.fn(),transactAtlasActionState:mocks.transact}));
vi.mock('@/server/acceptance-auth',()=>({isAcceptanceOwner:vi.fn().mockReturnValue(false)}));
vi.mock('@/server/atlas-verification-service',()=>({ensureAtlasVerificationForProposal:mocks.ensure}));
import {decideAtlasAction} from '@/server/atlas-action-service';

const user={id:'owner',userCode:'10',displayName:'Owner',role:'Owner',active:true,createdAt:'2026-09-22T00:00:00.000Z'} as const;

describe('Phase 10 to Phase 11 handoff',()=>{
 beforeEach(()=>{mocks.profile.mockReset().mockResolvedValue({id:'owner',label:'Owner',mode:'USER',permissions:['PHYSICS_VIEW'],properties:'ALL'});mocks.execute.mockReset().mockReturnValue({ok:true,proposal:{id:'proposal-1',execution:{status:'SUCCEEDED'}},state:{schemaVersion:1,proposals:[],targets:[]}});mocks.transact.mockReset().mockImplementation(async(_name:string,update:(state:unknown)=>unknown)=>{update({schemaVersion:1,proposals:[],targets:[]});return{revision:4}});mocks.ensure.mockReset().mockResolvedValue({result:{ok:true,record:{id:'verification-1'}},revision:1})});
 it('creates one verification obligation after deterministic execution succeeds',async()=>{const result=await decideAtlasAction(user,{id:'proposal-1',action:'EXECUTE'});expect(result.result).toMatchObject({ok:true,proposal:{execution:{status:'SUCCEEDED'}}});expect(mocks.ensure).toHaveBeenCalledTimes(1);expect(mocks.ensure).toHaveBeenCalledWith(user,'proposal-1',expect.any(String))});
 it('does not create a verification obligation when execution fails',async()=>{mocks.execute.mockReturnValue({ok:false,code:'EXECUTION_FAILED',message:'failed',proposal:{id:'proposal-1',execution:{status:'FAILED'}},state:{schemaVersion:1,proposals:[],targets:[]}});await decideAtlasAction(user,{id:'proposal-1',action:'EXECUTE'});expect(mocks.ensure).not.toHaveBeenCalled()});
});
