import type {AtlasReasoningContract} from '@/domain/atlas-reasoning-contract';

export const HOUSE_DOMAIN_SCHEMA_VERSION=1 as const;
export const HOUSE_DOMAIN_TYPE='house-domain-v1' as const;
export const ATLAS_MULTI_DOMAIN_CONTEXT_TYPE='atlas-multi-domain-context-v1' as const;
export const HOUSE_DOMAIN_IDS=['BEDS_ROOMS','BAR','EVENTS_SOCIAL','GUEST_EXPERIENCE','HOUSEKEEPING','REPUTATION','MONEY_FINANCIAL_HEALTH'] as const;
export type HouseDomainId=typeof HOUSE_DOMAIN_IDS[number];
export type HouseDomainFreshness='CURRENT'|'STALE'|'MISSING';

export type HouseDomainDefinition={
 schemaVersion:typeof HOUSE_DOMAIN_SCHEMA_VERSION;domainType:typeof HOUSE_DOMAIN_TYPE;id:HouseDomainId;name:string;propertyScope:'PROPERTY';
 routingTerms:string[];evidenceTypes:string[];physicsPropositionIds:string[];standards:string[];measurements:string[];
 authorityContexts:Array<{intervention:string;owner:string;permission:string}>;supportedInterventions:string[];
 verificationCapabilities:string[];automationEligibleInterventions:string[];
};
export type HouseDomainRegistry={schemaVersion:1;domains:Record<HouseDomainId,HouseDomainDefinition>};
export type HouseDomainEvidence={id:string;domainId:HouseDomainId;propertyId:string;evidenceType:string;measurement:string;statement:string;freshness:HouseDomainFreshness;truth:'OBSERVED'|'RECONSTRUCTED'|'INFERRED'|'MISSING'|'CONFLICTING';observedAt?:string;source:string;sourceRef:string};
export type HouseDomainPhysics={domainId:HouseDomainId;propositionId:string;version:number;status:string;confidence?:string;statement:string;applicability?:string[];evidenceRelationship?:string;crossDomainScope?:HouseDomainId[]};
export type HouseDomainAuthority={domainId:HouseDomainId;intervention:string;owner:string;permission:string;state:'ESTABLISHED'|'INSUFFICIENT'|'UNESTABLISHED'};
export type HouseDomainRoute={question:string;domainIds:HouseDomainId[];matches:Array<{domainId:HouseDomainId;terms:string[]}>;inspectable:true};
export type AtlasDomainPacket={domain:HouseDomainDefinition;evidence:HouseDomainEvidence[];physics:HouseDomainPhysics[];standards:string[];missingEvidence:string[];conflicts:string[];staleEvidence:string[];authority:HouseDomainAuthority[];verificationCapabilities:string[]};
export type AtlasCrossDomainRelationship={from:HouseDomainId;to:HouseDomainId;statement:string;evidenceIds:string[];causalConclusion:false};
export type AtlasMultiDomainContext={schemaVersion:1;contextType:typeof ATLAS_MULTI_DOMAIN_CONTEXT_TYPE;propertyId:string;route:HouseDomainRoute;domains:AtlasDomainPacket[];crossDomainRelationships:AtlasCrossDomainRelationship[];comparables:Array<{propertyId:string;evidenceId:string;governanceRef:string;localFact:false}>;causalConclusion:false};
export type AtlasDomainLineage={propertyId:string;domainIds:HouseDomainId[];route:HouseDomainRoute;evidenceIds:string[];physics:Array<{domainId:HouseDomainId;propositionId:string;version:number}>;reasoningContractFingerprint:string;intervention:string;authority:HouseDomainAuthority[];actionId?:string;policyId?:string;verificationIds:string[];learningRecordIds:string[];causalConclusion:false};
export type HouseDomainVerificationBinding={domainId:HouseDomainId;propertyId:string;verificationId:string;capabilities:string[];evidenceIds:string[]};
export type HouseDomainLearningBinding={domainId:HouseDomainId;propertyId:string;learningRecordId:string;verificationId:string;propositionId:string;propositionVersion:number;lineageKey:string};

const domain=(id:HouseDomainId,name:string,routingTerms:string[],evidenceTypes:string[],physicsPropositionIds:string[],standards:string[],measurements:string[],supportedInterventions:string[],verificationCapabilities:string[],automationEligibleInterventions:string[]=[]):HouseDomainDefinition=>({schemaVersion:1,domainType:HOUSE_DOMAIN_TYPE,id,name,propertyScope:'PROPERTY',routingTerms,evidenceTypes,physicsPropositionIds,standards,measurements,authorityContexts:supportedInterventions.map(intervention=>({intervention,owner:'Owner',permission:intervention==='OBSERVE'?'PHYSICS_VIEW':'EVENT_EDIT'})),supportedInterventions,verificationCapabilities,automationEligibleInterventions});

export const HOUSE_DOMAIN_DEFINITIONS:HouseDomainDefinition[]=[
 domain('BEDS_ROOMS','Beds / Rooms',['bed','beds','room','rooms','occupancy','adr','revpar','extension'],['OCCUPANCY','ADR','REVPAR','EXTENSION','AVAILABILITY','ROOM_REVENUE'],['PHYS-BEDS-001'],['BED_INVENTORY_STANDARD','RATE_INTEGRITY_STANDARD'],['occupancy','adr','revpar','extensions','availability','roomRevenue'],['OBSERVE','INVESTIGATE','RECONCILE'],['OCCUPANCY_EFFECT','EXTENSION_EFFECT'],['OBSERVE']),
 domain('BAR','Bar',['bar','drink','drinks','sales','orders','discount','conversion'],['SALES','ORDER','ITEM','DISCOUNT','WELCOME_DRINK','CONVERSION'],['PHYS-BAR-001'],['BAR_SERVICE_STANDARD','DISCOUNT_STANDARD'],['sales','orders','conversion','averageCheck'],['OBSERVE','INVESTIGATE','RECONCILE'],['BAR_SALES_EFFECT','CONVERSION_EFFECT'],['OBSERVE','INVESTIGATE']),
 domain('EVENTS_SOCIAL','Events / Social',['event','events','social','participation','attendance','birthday','density'],['PARTICIPATION','ATTENDANCE','GUEST_ENGAGEMENT','EXTENSION','BAR_INTERACTION'],['PHYS-SOCIAL-001','PHYS-SOCIAL-002','PHYS-SOCIAL-003','PHYS-SOCIAL-004','PHYS-SOCIAL-005','PHYS-SOCIAL-006','PHYS-EVENT-001'],['EVENT_PLAN_STANDARD','HOSTING_STANDARD'],['participation','attendance','engagement','socialDensity'],['OBSERVE','INVESTIGATE','RECONCILE'],['PARTICIPATION_EFFECT','ENGAGEMENT_EFFECT'],['OBSERVE','INVESTIGATE','RECONCILE']),
 domain('GUEST_EXPERIENCE','Guest Experience',['guest','experience','complaint','celebration','birthday','conduct','service'],['GUEST_MOMENT','COMPLAINT','CELEBRATION','CONDUCT','SERVICE_OBSERVATION'],['PHYS-TRUST-001','PHYS-TRUST-002','PHYS-HOSP-001','PHYS-HUMAN-001'],['GUEST_CARE_STANDARD','CONDUCT_STANDARD'],['complaints','celebrations','serviceObservations','trustSignals'],['OBSERVE','INVESTIGATE','ESCALATE'],['GUEST_EXPERIENCE_EFFECT'],['OBSERVE']),
 domain('HOUSEKEEPING','Housekeeping',['housekeeping','clean','cleaning','ready','readiness','consumable','turnaround','maintenance'],['READINESS','CLEANING_STATUS','CONSUMABLE','TURNAROUND','MAINTENANCE_OBSERVATION'],['PHYS-HOUSEKEEPING-001'],['CLEANING_STANDARD','READINESS_STANDARD'],['readyBeds','turnaroundMinutes','consumableAvailability'],['OBSERVE','INVESTIGATE','RECONCILE'],['READINESS_EFFECT','CONSUMABLE_EFFECT'],['OBSERVE','INVESTIGATE']),
 domain('REPUTATION','Reputation',['reputation','rating','ratings','review','reviews','theme'],['RATING','REVIEW','REVIEW_VOLUME','RECURRING_THEME'],['PHYS-REPUTATION-001'],['REVIEW_RESPONSE_STANDARD'],['rating','reviewVolume','recurringThemes'],['OBSERVE','INVESTIGATE'],['RATING_EFFECT','THEME_EFFECT'],['OBSERVE']),
 domain('MONEY_FINANCIAL_HEALTH','Money / Financial Health',['money','financial','revenue','cash','payment','payments','expense','expenses'],['REVENUE','CASH','PAYMENT','EXPENSE','FINANCIAL_HEALTH_SIGNAL'],['PHYS-MONEY-001'],['FINANCIAL_REVIEW_STANDARD'],['revenue','cash','payments','expenses'],['OBSERVE','INVESTIGATE'],['FINANCIAL_SIGNAL_EFFECT'],[]),
];

export function createHouseDomainRegistry(definitions:HouseDomainDefinition[]):HouseDomainRegistry{
 const ids=definitions.map(row=>row.id);if(new Set(ids).size!==definitions.length)throw new Error('House domain IDs must be unique.');
 for(const row of definitions)if(row.schemaVersion!==1||row.domainType!==HOUSE_DOMAIN_TYPE||!row.routingTerms.length)throw new Error(`Invalid House domain configuration: ${row.id}`);
 return{schemaVersion:1,domains:Object.fromEntries(definitions.map(row=>[row.id,structuredClone(row)])) as Record<HouseDomainId,HouseDomainDefinition>};
}
export const HOUSE_DOMAIN_REGISTRY=createHouseDomainRegistry(HOUSE_DOMAIN_DEFINITIONS);

export function routeHouseDomains(question:string,registry:HouseDomainRegistry=HOUSE_DOMAIN_REGISTRY):HouseDomainRoute{
 const normalized=question.toLowerCase(),matches=Object.values(registry.domains).map(row=>({domainId:row.id,terms:row.routingTerms.filter(term=>normalized.includes(term.toLowerCase()))})).filter(row=>row.terms.length).sort((a,b)=>HOUSE_DOMAIN_IDS.indexOf(a.domainId)-HOUSE_DOMAIN_IDS.indexOf(b.domainId));
 return{question,domainIds:matches.map(row=>row.domainId),matches,inspectable:true};
}

export function buildAtlasMultiDomainContext(input:{propertyId:string;route:HouseDomainRoute;evidence:HouseDomainEvidence[];physics:HouseDomainPhysics[];authority:HouseDomainAuthority[];requiredEvidence?:Partial<Record<HouseDomainId,string[]>>;relationships?:AtlasCrossDomainRelationship[];comparables?:Array<{propertyId:string;evidenceId:string;governanceRef:string}>;registry?:HouseDomainRegistry}):AtlasMultiDomainContext{
 const registry=input.registry||HOUSE_DOMAIN_REGISTRY,selected=new Set(input.route.domainIds);
 const localEvidence=input.evidence.filter(row=>row.propertyId===input.propertyId&&selected.has(row.domainId));
 const domains=input.route.domainIds.map(domainId=>{const definition=registry.domains[domainId];if(!definition)throw new Error(`Unregistered House domain: ${domainId}`);const evidence=localEvidence.filter(row=>row.domainId===domainId&&definition.evidenceTypes.includes(row.evidenceType));const physics=input.physics.filter(row=>row.domainId===domainId&&definition.physicsPropositionIds.includes(row.propositionId));const present=new Set(evidence.filter(row=>row.truth!=='MISSING').map(row=>row.evidenceType));const missing=(input.requiredEvidence?.[domainId]||[]).filter(type=>!present.has(type));return{domain:structuredClone(definition),evidence:structuredClone(evidence),physics:structuredClone(physics),standards:[...definition.standards],missingEvidence:[...missing,...evidence.filter(row=>row.truth==='MISSING').map(row=>row.statement)],conflicts:evidence.filter(row=>row.truth==='CONFLICTING').map(row=>row.statement),staleEvidence:evidence.filter(row=>row.freshness==='STALE').map(row=>row.statement),authority:structuredClone(input.authority.filter(row=>row.domainId===domainId)),verificationCapabilities:[...definition.verificationCapabilities]}});
 const relationships=(input.relationships||[]).filter(row=>selected.has(row.from)&&selected.has(row.to)).map(row=>({...structuredClone(row),causalConclusion:false as const}));
 const comparables=(input.comparables||[]).filter(row=>row.propertyId!==input.propertyId&&Boolean(row.governanceRef)).map(row=>({...row,localFact:false as const}));
 return{schemaVersion:1,contextType:ATLAS_MULTI_DOMAIN_CONTEXT_TYPE,propertyId:input.propertyId,route:structuredClone(input.route),domains,crossDomainRelationships:relationships,comparables,causalConclusion:false};
}

export function validateDomainGroundedContract(contract:AtlasReasoningContract,context:AtlasMultiDomainContext):{valid:true;domainIds:HouseDomainId[]}{
 if(contract.contractType!=='atlas-reasoning-contract-v1'||contract.schemaVersion!==1)throw new Error('The shared Atlas reasoning contract is required.');
 const evidenceIds=new Set(context.domains.flatMap(row=>row.evidence.map(item=>item.id))),physicsIds=new Set(context.domains.flatMap(row=>row.physics.map(item=>`${item.propositionId}:v${item.version}`)));
 if(contract.evidence.some(row=>!evidenceIds.has(row.claimId)))throw new Error('Reasoning evidence is outside the bounded domain context.');
 if(contract.relevantPhysics.some(row=>!physicsIds.has(`${row.propositionId}:v${row.version}`)))throw new Error('Reasoning Physics is outside the bounded domain context.');
 return{valid:true,domainIds:[...context.route.domainIds]};
}

export function createAtlasDomainLineage(input:{context:AtlasMultiDomainContext;reasoningContractFingerprint:string;intervention:string;actionId?:string;policyId?:string;verificationIds?:string[];learningRecordIds?:string[]}):AtlasDomainLineage{
 return{propertyId:input.context.propertyId,domainIds:[...input.context.route.domainIds],route:structuredClone(input.context.route),evidenceIds:input.context.domains.flatMap(row=>row.evidence.map(item=>item.id)),physics:input.context.domains.flatMap(row=>row.physics.map(item=>({domainId:item.domainId,propositionId:item.propositionId,version:item.version}))),reasoningContractFingerprint:input.reasoningContractFingerprint,intervention:input.intervention,authority:input.context.domains.flatMap(row=>structuredClone(row.authority)),actionId:input.actionId,policyId:input.policyId,verificationIds:[...(input.verificationIds||[])],learningRecordIds:[...(input.learningRecordIds||[])],causalConclusion:false};
}

export const domainLearningKey=(domainId:HouseDomainId,propertyId:string,propositionId:string,version:number)=>`${domainId}:${propertyId}:${propositionId}:v${version}`;
export const domainPhysicsVersionBinding=(domainId:HouseDomainId,propertyId:string,propositionId:string,version:number,replacesVersion?:number)=>({domainId,propertyId,propositionId,version,replacesVersion,historyKey:`${domainId}:${propertyId}:${propositionId}`,immutable:true as const});
export const domainVerificationMapping=(context:AtlasMultiDomainContext)=>context.domains.map(row=>({domainId:row.domain.id,propertyId:context.propertyId,capabilities:[...row.verificationCapabilities],evidenceIds:row.evidence.map(item=>item.id)}));
export function createDomainVerificationBinding(context:AtlasMultiDomainContext,domainId:HouseDomainId,verificationId:string):HouseDomainVerificationBinding{const mapping=domainVerificationMapping(context).find(row=>row.domainId===domainId);if(!mapping)throw new Error('Verification domain is outside the frozen context.');return{...mapping,verificationId}}
export function createDomainLearningBinding(input:{context:AtlasMultiDomainContext;domainId:HouseDomainId;learningRecordId:string;verificationId:string;propositionId:string;propositionVersion:number}):HouseDomainLearningBinding{const packet=input.context.domains.find(row=>row.domain.id===input.domainId),physics=packet?.physics.find(row=>row.propositionId===input.propositionId&&row.version===input.propositionVersion);if(!packet||!physics)throw new Error('Learning evidence cannot strengthen Physics outside its frozen domain and version.');return{domainId:input.domainId,propertyId:input.context.propertyId,learningRecordId:input.learningRecordId,verificationId:input.verificationId,propositionId:input.propositionId,propositionVersion:input.propositionVersion,lineageKey:domainLearningKey(input.domainId,input.context.propertyId,input.propositionId,input.propositionVersion)}}
