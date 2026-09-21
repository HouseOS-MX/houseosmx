import {beforeEach,describe,expect,it,vi} from 'vitest';
import {rolePermissions,type AccessProfile} from '@/config/access/permissions';
const mocks=vi.hoisted(()=>({profile:null as AccessProfile|null,context:vi.fn(),registry:vi.fn()}));
vi.mock('@/server/access-control',()=>({isPosition:(value:string)=>['Owner','General Manager','Reception'].includes(value),resolvedAccessProfileForUser:async()=>mocks.profile}));
vi.mock('@/server/atlas-context-service',()=>({getAtlasContext:mocks.context}));
vi.mock('@/server/house-physics-registry-store',()=>({readPhysicsRegistry:mocks.registry}));
import {atlasToolRegistryFor,executeAtlasTool} from '@/server/atlas-tool-layer';

const owner={id:'OWNER',displayName:'Owner',userCode:'90',role:'Owner',active:true} as never;
const reception={id:'RECEPTION',displayName:'Reception',userCode:'30',role:'Reception',active:true} as never;
const profile=(role:'Owner'|'Reception'):AccessProfile=>({id:role,label:role,mode:'ROLE',permissions:rolePermissions[role],properties:['8335835769864192']});
const input={propertyId:'8335835769864192',occurrenceId:'EVENT-1',investigationType:'EVENT_SOCIAL_PERFORMANCE'};

describe('Atlas tool server authorization',()=>{
 beforeEach(()=>{mocks.profile=null;mocks.context.mockReset().mockResolvedValue(null);mocks.registry.mockReset().mockResolvedValue({state:{}})});
 it('resolves allowed tools from the stored actor profile',async()=>{mocks.profile=profile('Reception');const names=(await atlasToolRegistryFor(reception)).map(row=>row.name);expect(names).toContain('get_event_context');expect(names).not.toContain('get_physics_evidence');expect(names).not.toContain('get_applicable_standards');});
 it('denies Reception management evidence before any source read',async()=>{mocks.profile=profile('Reception');const result=await executeAtlasTool(reception,{toolName:'get_physics_evidence',input:{...input,propositionId:'PHYS-1',propositionVersion:1}});expect(result).toMatchObject({ok:false,error:{code:'FORBIDDEN'}});expect(mocks.context).not.toHaveBeenCalled();});
 it('rejects caller-supplied role instead of trusting it',async()=>{mocks.profile=profile('Reception');const result=await executeAtlasTool(reception,{toolName:'get_event_context',input:{...input,role:'Owner'}});expect(result).toMatchObject({ok:false,error:{code:'INVALID_INPUT'}});expect(mocks.context).not.toHaveBeenCalled();});
 it('allows Owner through authorization and reports missing canonical context truthfully',async()=>{mocks.profile=profile('Owner');const result=await executeAtlasTool(owner,{toolName:'get_event_context',input});expect(result).toMatchObject({ok:false,error:{code:'CONTEXT_NOT_FOUND'}});expect(mocks.context).toHaveBeenCalledOnce();});
 it('turns canonical source failure into explicit unavailable rather than empty success',async()=>{mocks.profile=profile('Owner');mocks.context.mockRejectedValueOnce(new Error('synthetic source outage'));const result=await executeAtlasTool(owner,{toolName:'get_event_context',input});expect(result).toMatchObject({ok:false,error:{code:'SOURCE_UNAVAILABLE'}});});
});
