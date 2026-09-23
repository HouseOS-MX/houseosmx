import {beforeEach,describe,expect,it,vi} from 'vitest';
import {initialPhysicsRegistry} from '@/domain/house-physics-registry';
import type {AtlasShadowResponse} from '@/domain/atlas-shadow';

const mocks=vi.hoisted(()=>({tool:vi.fn(),model:vi.fn(),messages:vi.fn(),saveMemory:vi.fn(),authority:vi.fn(),registry:vi.fn()}));
vi.mock('@/server/atlas-tools',()=>({executeAtlasTool:mocks.tool}));
vi.mock('@/server/atlas-model-provider',()=>({runAtlasModel:mocks.model}));
vi.mock('@/server/atlas-store',()=>({listAtlasMessages:mocks.messages,saveAtlasMemory:mocks.saveMemory}));
vi.mock('@/server/atlas-context-service',()=>({atlasAuthority:mocks.authority}));
vi.mock('@/server/house-physics-registry-store',()=>({readPhysicsRegistry:mocks.registry}));
import {AtlasConversationServiceError,runAtlasConversation} from '@/server/atlas-conversation-service';

const user=(role='Owner')=>({id:'user-1',displayName:'Mario',userCode:'01',role,active:true}) as never;
const run={provider:'openai' as const,model:'gpt-5.6',requestId:'resp_1',latencyMs:120,inputTokens:100,outputTokens:50,totalTokens:150,toolCallCount:0,attempts:1,success:true as const,attemptTelemetry:[]};

describe('Phase 16 conversational orchestration service',()=>{
 beforeEach(()=>{
  delete process.env.HOUSEOS_ATLAS_ENABLED;delete process.env.ATLAS_SHADOW_MODE_ENABLED;delete process.env.AUTOMATION_ENABLED;
  mocks.tool.mockReset().mockImplementation(async(name:string)=>name==='get_standard'?{enduringStandards:[{id:'std',version:1}],configuredStandards:[]}:{asOf:'2026-09-23T12:00:00.000Z',summary:{status:'CURRENT',count:2}});
  mocks.messages.mockReset().mockResolvedValue([]);mocks.saveMemory.mockReset().mockResolvedValue({id:'memory-1'});
  mocks.authority.mockReset().mockResolvedValue({role:'Owner',propertyId:'8335835769864192',actionClasses:[{actionClass:'VIEW_CONTEXT',permission:'PHYSICS_VIEW',available:true},{actionClass:'RECORD_EVENT_OBSERVATION',permission:'EVENT_EDIT',available:true},{actionClass:'EDIT_EVENT_PLAN',permission:'EVENT_EDIT',available:true}],limitations:[]});
  mocks.registry.mockReset().mockResolvedValue({revision:7,state:initialPhysicsRegistry()});
  mocks.model.mockReset().mockImplementation(async(baseline:AtlasShadowResponse)=>({draft:{summary:{statement:baseline.facts[0].statement,certainty:baseline.facts[0].certainty,supportingClaimIds:[baseline.facts[0].id]},interpretation:[{statement:baseline.interpretation[0].statement,certainty:baseline.interpretation[0].certainty,supportingClaimIds:[baseline.interpretation[0].id]}],recommendation:{statement:baseline.recommendation.statement,certainty:baseline.recommendation.certainty,supportingClaimIds:[baseline.recommendation.id]},uncertainty:[],actionStatus:'NO_ACTION_TAKEN'},run}));
 });
 it('uses the Phase 16 bridge and zero-tool structured model path for Owner',async()=>{const result=await runAtlasConversation({owner:user(),threadId:'thread-1',question:'Why is Bar behind?',screen:{pathname:'/operations/bar'}});expect(result.mode).toBe('PHASE_16_CONVERSATION');expect(result.audit).toMatchObject({contextType:'atlas-multi-domain-context-v1',operationalWriteTools:0,actionExecuted:false,operationalMutation:false,automationEnabled:false,moneyWriteCapability:false});expect(mocks.model).toHaveBeenCalledOnce()});
 it('admits an already-authorized General Manager without broadening access',async()=>{mocks.authority.mockResolvedValueOnce({role:'General Manager',propertyId:'8335835769864192',actionClasses:[{actionClass:'VIEW_CONTEXT',permission:'PHYSICS_VIEW',available:true}],limitations:[]});await expect(runAtlasConversation({owner:user('General Manager'),threadId:'thread-1',question:'What is happening with occupancy?',screen:{}})).resolves.toMatchObject({mode:'PHASE_16_CONVERSATION'})});
 it.each(['Reception','Volunteer','Bar'])('denies %s before canonical reads or model transmission',async role=>{await expect(runAtlasConversation({owner:user(role),threadId:'thread-1',question:'Why is Bar behind?',screen:{}})).rejects.toBeInstanceOf(AtlasConversationServiceError);expect(mocks.tool).not.toHaveBeenCalled();expect(mocks.model).not.toHaveBeenCalled()});
 it('fails closed before reads when automation is enabled',async()=>{process.env.AUTOMATION_ENABLED='true';await expect(runAtlasConversation({owner:user(),threadId:'thread-1',question:'Why is Bar behind?',screen:{}})).rejects.toMatchObject({code:'AUTOMATION_BOUNDARY'});expect(mocks.tool).not.toHaveBeenCalled()});
 it('keeps explicit private memory separate and makes no provider call',async()=>{const result=await runAtlasConversation({owner:user(),threadId:'thread-1',question:'Remember that concise handovers matter.',screen:{}});expect(mocks.saveMemory).toHaveBeenCalledWith('user-1','NOTE','concise handovers matter.');expect(result).toMatchObject({mode:'PRIVATE_MEMORY',audit:{privateMemoryWrite:true,operationalMutation:false}});expect(mocks.model).not.toHaveBeenCalled()});
 it('propagates provider failure without fabricating a conversational answer',async()=>{mocks.model.mockRejectedValueOnce(Object.assign(new Error('Atlas model request failed; no answer was produced.'),{code:'MODEL_API_FAILURE',status:503}));await expect(runAtlasConversation({owner:user(),threadId:'thread-1',question:'Why is Bar behind?',screen:{}})).rejects.toMatchObject({code:'MODEL_API_FAILURE'});expect(mocks.saveMemory).not.toHaveBeenCalled()});
 it('uses prior conversation only to recover domain scope',async()=>{mocks.messages.mockResolvedValueOnce([{role:'user',content:'Tell me about Bar sales.'}]);const result=await runAtlasConversation({owner:user(),threadId:'thread-1',question:'Why?',screen:{}});expect(result.audit).toMatchObject({route:{basis:'CONVERSATION_CONTEXT',domainIds:['BAR']}})});
});
