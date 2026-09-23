import {buildAtlasModelBackedResponse,type AtlasModelRun} from '@/domain/atlas-model';
import {HOUSE_DOMAIN_REGISTRY,type HouseDomainAuthority,type HouseDomainId,type HouseDomainPhysics} from '@/domain/atlas-domain';
import {AtlasConversationBoundaryError,buildAtlasConversationContext,conversationEvidenceFromSources,renderAtlasConversationAnswer,resolveAtlasConversationRoute,type AtlasConversationScreen,type AtlasConversationSource} from '@/domain/atlas-conversation';
import {currentProposition} from '@/domain/house-physics-registry';
import {isPosition} from '@/server/access-control';
import {atlasAuthority} from '@/server/atlas-context-service';
import {runAtlasModel} from '@/server/atlas-model-provider';
import {readPhysicsRegistry} from '@/server/house-physics-registry-store';
import {executeAtlasTool} from '@/server/atlas-tools';
import {listAtlasMessages,saveAtlasMemory} from '@/server/atlas-store';
import type {StoredUser} from '@/server/house-store';

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
const MANAGEMENT_ROLES=new Set(['Owner','General Manager']);
const READ_TOOLS=['get_house_state','get_three_s','get_active_requirements','get_recent_changes'] as const;

export class AtlasConversationServiceError extends Error{constructor(public code:string,message:string,public status=503){super(message);this.name='AtlasConversationServiceError'}}

const memoryDirective=(question:string)=>question.match(/^\s*(?:please\s+)?(?:remember|save|note|track|watch)\s+(?:that\s+)?(.{2,4000})\s*$/i)?.[1]?.trim();
const standardIdentity=(value:unknown)=>{if(!value||typeof value!=='object'||Array.isArray(value))return null;const row=value as Record<string,unknown>,id=typeof row.id==='string'?row.id:typeof row.standard_key==='string'?row.standard_key:typeof row.title==='string'?row.title:null;if(!id)return null;const version=Number.isInteger(row.version)?`:v${row.version}`:'';return`${id}${version}`};
const standardsFrom=(value:unknown)=>{if(!value||typeof value!=='object'||Array.isArray(value))return[];const row=value as Record<string,unknown>;return [...(Array.isArray(row.enduringStandards)?row.enduringStandards:[]),...(Array.isArray(row.configuredStandards)?row.configuredStandards:[])].map(standardIdentity).filter((item):item is string=>Boolean(item));};
const toolPlan=(domains:HouseDomainId[],screen:AtlasConversationScreen)=>{const names=new Set<string>(READ_TOOLS);if(domains.includes('MONEY_FINANCIAL_HEALTH')||domains.includes('BEDS_ROOMS')||domains.includes('BAR'))names.add('get_revenue_opportunities');if(domains.includes('REPUTATION')||domains.includes('GUEST_EXPERIENCE'))names.add('get_learning_patterns');if(domains.length>2||domains.includes('REPUTATION'))names.add('get_deeper_house');if(screen.selectedEntityType==='ROOM'&&screen.selectedEntityId)names.add('get_room');if(screen.selectedEntityType==='REQUIREMENT'&&screen.selectedEntityId)names.add('get_requirement');if(screen.selectedEntityType==='EVENT'&&screen.selectedEntityId)names.add('get_event');return[...names]};
const argsFor=(name:string,screen:AtlasConversationScreen)=>name==='get_recent_changes'?{limit:30}:name==='get_room'?{room_id:screen.selectedEntityId}:name==='get_requirement'?{id:screen.selectedEntityId}:name==='get_event'?{query:screen.selectedEntityId}:{};

async function readSource(name:string,screen:AtlasConversationScreen,ownerId:string):Promise<AtlasConversationSource>{const capturedAt=new Date().toISOString();try{return{name,ok:true,value:await executeAtlasTool(name,argsFor(name,screen),ownerId),capturedAt}}catch(error){return{name,ok:false,error:error instanceof Error?error.message:'Source unavailable.',capturedAt}}}

async function readStandards(domainIds:HouseDomainId[],ownerId:string){const entries=await Promise.all(domainIds.map(async domainId=>{const names=HOUSE_DOMAIN_REGISTRY.domains[domainId].standards,values=await Promise.all(names.map(async query=>{try{return standardsFrom(await executeAtlasTool('get_standard',{query},ownerId))}catch{return[]}}));return[domainId,[...new Set(values.flat())]] as const}));return Object.fromEntries(entries) as Partial<Record<HouseDomainId,string[]>>;}

const domainAuthority=(domainIds:HouseDomainId[],authority:Awaited<ReturnType<typeof atlasAuthority>>):HouseDomainAuthority[]=>domainIds.flatMap(domainId=>HOUSE_DOMAIN_REGISTRY.domains[domainId].authorityContexts.map(row=>{const required=row.intervention==='OBSERVE'?'VIEW_CONTEXT':row.intervention==='RECONCILE'?'RECORD_EVENT_OBSERVATION':'EDIT_EVENT_PLAN',match=authority.actionClasses.find(item=>item.actionClass===required);return{domainId,intervention:row.intervention,owner:row.owner,permission:row.permission,state:match?.available?'ESTABLISHED':'INSUFFICIENT'}}));

const physicsFor=(domainIds:HouseDomainId[],state:Awaited<ReturnType<typeof readPhysicsRegistry>>['state']):HouseDomainPhysics[]=>domainIds.flatMap(domainId=>HOUSE_DOMAIN_REGISTRY.domains[domainId].physicsPropositionIds.flatMap(propositionId=>{const row=currentProposition(state,propositionId);return row&&(!row.propertyScope.length||row.propertyScope.includes(PROPERTY_ID))?[{domainId,propositionId:row.propositionId,version:row.version,status:row.status,confidence:row.confidence,statement:row.statement,applicability:[...row.conditions,...row.operatingContexts],evidenceRelationship:row.expectedRelationship}]:[]}));

export async function runAtlasConversation(input:{owner:StoredUser;threadId:string;question:string;screen:AtlasConversationScreen}){
 if(process.env.HOUSEOS_ATLAS_ENABLED==='false'||process.env.ATLAS_SHADOW_MODE_ENABLED==='false')throw new AtlasConversationServiceError('ATLAS_DISABLED','Atlas intelligence is disabled.',503);
 if(process.env.AUTOMATION_ENABLED==='true')throw new AtlasConversationServiceError('AUTOMATION_BOUNDARY','Atlas conversation is unavailable while the governed automation kill switch is enabled.',503);
 if(!MANAGEMENT_ROLES.has(input.owner.role)||!isPosition(input.owner.role))throw new AtlasConversationServiceError('FORBIDDEN','Atlas is available only to currently authorized management roles.',403);
 const memory=memoryDirective(input.question);if(memory){await saveAtlasMemory(input.owner.id,'NOTE',memory);return{answer:'Saved as private Atlas memory. It is conversational context only—not operational truth, evidence, a Standard, House Physics, authority, or an executed action.',model:'none',mode:'PRIVATE_MEMORY' as const,audit:{actionExecuted:false,operationalMutation:false,operationalWriteTools:0,privateMemoryWrite:true}};}
 const messages=await listAtlasMessages(input.owner.id,input.threadId,28),history=messages.filter(row=>row.role==='user'&&row.content!==input.question).map(row=>row.content),route=resolveAtlasConversationRoute(input.question,history,input.screen),authority=await atlasAuthority(input.owner);
 const [registry,sources,standards]=await Promise.all([readPhysicsRegistry(),Promise.all(toolPlan(route.domainIds,input.screen).map(name=>readSource(name,input.screen,input.owner.id))),readStandards(route.domainIds,input.owner.id)]);
 const evidence=conversationEvidenceFromSources({propertyId:PROPERTY_ID,route,sources,registry:HOUSE_DOMAIN_REGISTRY}),sourceFailures=sources.filter(row=>!row.ok).map(row=>row.name);
 if(!evidence.length)throw new AtlasConversationBoundaryError('EVIDENCE_UNAVAILABLE','I do not have enough canonical House OS evidence to answer reliably. No substitute value was invented.',503);
 const context=buildAtlasConversationContext({question:input.question,route,propertyId:PROPERTY_ID,asOf:new Date().toISOString(),role:input.owner.role,authority,registry:HOUSE_DOMAIN_REGISTRY,evidence,physics:physicsFor(route.domainIds,registry.state),domainAuthority:domainAuthority(route.domainIds,authority),standards,sourceFailures,screen:input.screen});
 const model=await runAtlasModel(context.baseline),response=buildAtlasModelBackedResponse(context.baseline,model.draft,model.run),answer=renderAtlasConversationAnswer(response.reasoningContract);
 return{answer,model:response.modelRun.model,mode:'PHASE_16_CONVERSATION' as const,audit:{route,contextType:context.multiDomain.contextType,reasoningContract:response.reasoningContract,modelRun:response.modelRun as AtlasModelRun,sourceNames:context.sourceNames,sourceFailures:context.sourceFailures,actionExecuted:false,operationalMutation:false,operationalWriteTools:0,automationEnabled:false,moneyWriteCapability:false,stabilityKey:response.stabilityKey}};
}
