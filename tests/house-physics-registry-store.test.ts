import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({get:vi.fn(),save:vi.fn()}));
vi.mock('@/server/house-store',()=>({getSharedDocument:mocks.get,saveSharedDocument:mocks.save}));
import {readPhysicsRegistry} from '@/server/house-physics-registry-store';

describe('House Physics Registry read boundary',()=>{
 beforeEach(()=>{mocks.get.mockReset();mocks.save.mockReset()});
 it('returns a complete initial read model without persisting on first read',async()=>{mocks.get.mockResolvedValue(null);const result=await readPhysicsRegistry();expect(result.revision).toBe(0);expect(result.state.propositions).toHaveLength(12);expect(mocks.save).not.toHaveBeenCalled()});
});
