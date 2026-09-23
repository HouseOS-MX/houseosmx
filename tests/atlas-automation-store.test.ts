import {beforeEach,describe,expect,it,vi} from 'vitest';
import {createAtlasAutomationPolicy,emptyAtlasAutomationState} from '@/domain/atlas-automation';

const mocks=vi.hoisted(()=>({getSharedDocument:vi.fn(),saveSharedDocument:vi.fn()}));
vi.mock('@/server/house-store',()=>mocks);

import {readAtlasAutomationState} from '@/server/atlas-automation-store';

const actor={id:'owner',name:'Acceptance Owner',position:'Owner' as const,profile:{id:'owner-profile',label:'Owner',mode:'USER' as const,permissions:['PHYSICS_GOVERN' as const],properties:'ALL' as const},atlasEnabled:true};

describe('Atlas automation persistence compatibility',()=>{
 beforeEach(()=>vi.clearAllMocks());
 it('keeps a pre-Phase-15 policy narrowly scoped to Events/Social',async()=>{
  const created=createAtlasAutomationPolicy(emptyAtlasAutomationState(),{id:'legacy-policy',name:'Legacy Phase 14 policy',propertyIds:['8335835769864192'],expiresAt:'2026-09-24T10:00:00.000Z',now:'2026-09-23T10:00:00.000Z',actor});
  if(!created.ok)throw new Error(created.message);
  const legacy=structuredClone(created.state) as unknown as {schemaVersion:1;policies:Array<Record<string,unknown>>;decisions:unknown[];outcomes:unknown[]};
  delete legacy.policies[0].domainScope;
  mocks.getSharedDocument.mockResolvedValue({scope:'atlas-automation-v1',revision:1,state:legacy,updatedAt:'2026-09-23T10:00:00.000Z',updatedBy:'Acceptance Owner'});
  await expect(readAtlasAutomationState()).resolves.toMatchObject({state:{policies:[{id:'legacy-policy',domainScope:['EVENTS_SOCIAL']}]},revision:1});
 });
});
