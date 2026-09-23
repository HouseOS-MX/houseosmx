import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({environment:vi.fn(),ledger:vi.fn(),learning:vi.fn(),registry:vi.fn(),transact:vi.fn(),permission:vi.fn()}));
vi.mock('@/server/atlas-action-environment',()=>({assertAtlasActionEnvironment:mocks.environment}));
vi.mock('@/server/atlas-physics-revision-store',()=>({readAtlasPhysicsRevisionLedger:mocks.ledger,transactAtlasPhysicsRevisionLedger:mocks.transact}));
vi.mock('@/server/atlas-physics-learning-store',()=>({readAtlasPhysicsLearningState:mocks.learning}));
vi.mock('@/server/house-physics-registry-store',()=>({readPhysicsRegistry:mocks.registry,publishAtlasPhysicsVersion:vi.fn()}));
vi.mock('@/server/access-control',()=>({userHasPermissionResolved:mocks.permission}));
import {createAtlasPhysicsRevisionDraft,listAtlasPhysicsRevisions} from '@/server/atlas-physics-revision-service';

describe('Atlas Physics revision read/write boundary',()=>{
 beforeEach(()=>{for(const mock of Object.values(mocks))mock.mockReset();mocks.ledger.mockResolvedValue({state:{drafts:[]},revision:0});mocks.learning.mockResolvedValue({state:{candidates:[{id:'accepted',state:'ACCEPTED_FOR_REVISION'},{id:'other',state:'PROPOSED'}]}});mocks.registry.mockResolvedValue({state:{propositions:[]},revision:0})});
 it('allows the bounded read without invoking the isolated action guard',async()=>{const result=await listAtlasPhysicsRevisions();expect(result.candidates).toEqual([{id:'accepted',state:'ACCEPTED_FOR_REVISION'}]);expect(mocks.environment).not.toHaveBeenCalled()});
 it('keeps mutation paths fail-closed outside the isolated action environment',async()=>{mocks.environment.mockImplementation(()=>{throw new Error('disabled outside isolated acceptance')});await expect(createAtlasPhysicsRevisionDraft({id:'owner'} as never,{candidateId:'candidate',rationale:'reason',proposed:{} as never})).rejects.toThrow(/disabled outside isolated/);expect(mocks.learning).not.toHaveBeenCalled();expect(mocks.transact).not.toHaveBeenCalled()});
});
