import type {HouseDomainId} from '@/domain/atlas-domain';

export const ATLAS_SYSTEM_TRACE_SCHEMA_VERSION=1 as const;
export const ATLAS_SYSTEM_TRACE_TYPE='atlas-system-trace-v1' as const;
export const ATLAS_SYSTEM_MANIFEST_VERSION='atlas-system-manifest-v1' as const;

export const ATLAS_SYSTEM_INVARIANTS=[
 'evidence provenance preserved',
 'missing != zero',
 'stale != current',
 'conflict != certainty',
 'observation != causality',
 'recommendation != authority',
 'authority != execution',
 'execution != success',
 'verified association != causal proof',
 'learning evidence != Physics mutation',
 'revision candidate != revision',
 'accepted-for-revision != publication',
 'automation policy != unlimited authority',
 'domain identity != authority',
 'foreign-property evidence != local fact',
 'new Physics version != rewritten history',
 'model reasoning != model execution',
 'retry != duplicate effect',
] as const;

export const ATLAS_SYSTEM_MANIFEST={
 manifestVersion:ATLAS_SYSTEM_MANIFEST_VERSION,
 architectureVersion:'house-os-atlas-build-16',
 phases:{modelBacked:'phase-7',replay:'phase-8',reasoningContract:'phase-9',actions:'phase-10',verification:'phase-11',learning:'phase-12',physicsRevision:'phase-13',automation:'phase-14',domains:'phase-15',integration:'phase-16'},
 contracts:{reasoning:'atlas-reasoning-contract-v1',verification:'atlas-verification-v1',learning:'atlas-physics-learning-v1',physicsRevision:'house-physics-revision-draft-v1',automation:'atlas-automation-policy-v1',domains:'house-domain-v1',trace:ATLAS_SYSTEM_TRACE_TYPE},
 supportedDomains:['BEDS_ROOMS','BAR','EVENTS_SOCIAL','GUEST_EXPERIENCE','HOUSEKEEPING','REPUTATION','MONEY_FINANCIAL_HEALTH'] as HouseDomainId[],
 supportedSyntheticActionClasses:['OBSERVE','INVESTIGATE','RECONCILE','ESCALATE'] as const,
 modelProviderBoundary:{reasoningAllowed:true,unrestrictedDatabaseAccess:false,operationalWriteTools:0,executionAllowed:false},
 governance:{operationalAuthority:['EXPLICIT_HUMAN_APPROVAL','HUMAN_APPROVED_AUTOMATION_POLICY'],physicsPublication:'EXPLICIT_HUMAN_GOVERNANCE',historicalRecords:'IMMUTABLE'},
 productionStatus:'NOT_AUTHORIZED',
 deferredHardeningStatus:'REGISTERED_NOT_STARTED',
} as const;

export const ATLAS_DEFERRED_HARDENING_REGISTER=[
 'authentication/credential hardening','Preview/deployment cleanup','secret lifecycle','Production RLS review','Production authorization review','rate limiting','abuse testing','prompt-injection red team','concurrency/race testing','transactional reconciliation','idempotency stress','external integration failure handling','observability','alerting','audit integrity','data retention','privacy/PII review','cost controls','backups','disaster recovery','rollback','penetration testing','Production connector validation','real-adapter safety','financial-action restrictions','staged rollout','kill switches','Production acceptance','rollback rehearsal',
] as const;

export type AtlasSystemTrace={
 schemaVersion:typeof ATLAS_SYSTEM_TRACE_SCHEMA_VERSION;
 traceType:typeof ATLAS_SYSTEM_TRACE_TYPE;
 propertyId:string;
 domainIds:HouseDomainId[];
 condition:{id:string;fingerprint:string};
 evidenceIds:string[];
 physics:{historical:{propositionId:string;version:number;fingerprint:string};current:{propositionId:string;version:number;fingerprint:string}};
 reasoning:{historicalContractFingerprint:string;futureContractFingerprint:string;historicalPhysicsVersion:number;futurePhysicsVersion:number};
 intervention:{disposition:string;authorityState:string;authorityOwner:string;executionAuthoritySource:'EXPLICIT_HUMAN_APPROVAL'|'HUMAN_APPROVED_AUTOMATION_POLICY'};
 action:{proposalId:string;receiptId:string;targetId:string};
 verification:{id:string;outcome:string;causalConclusion:false};
 learning:{recordIds:string[];candidateId:string};
 revision:{draftId:string;governanceDecision:string;publishedVersion:number};
 actors:{recommender:'ATLAS_MODEL_OR_DETERMINISTIC_FIXTURE';authority:string;executor:string;physicsPublisher:string};
 idempotency:{proposalEffects:number;executionReceipts:number;verificationRecords:number;learningRecords:number;revisionCandidates:number;publishedVersions:number};
 modelBoundary:{operationalWriteTools:0;actionExecutedByModel:false};
};

const clone=<T>(value:T):T=>structuredClone(value);
const present=(value:string)=>Boolean(value.trim());

export function createAtlasSystemTrace(input:Omit<AtlasSystemTrace,'schemaVersion'|'traceType'>):AtlasSystemTrace{
 const ids=[input.propertyId,input.condition.id,input.condition.fingerprint,...input.evidenceIds,input.physics.historical.propositionId,input.physics.historical.fingerprint,input.physics.current.propositionId,input.physics.current.fingerprint,input.reasoning.historicalContractFingerprint,input.reasoning.futureContractFingerprint,input.intervention.disposition,input.intervention.authorityState,input.intervention.authorityOwner,input.action.proposalId,input.action.receiptId,input.action.targetId,input.verification.id,input.verification.outcome,...input.learning.recordIds,input.learning.candidateId,input.revision.draftId,input.revision.governanceDecision,input.actors.authority,input.actors.executor,input.actors.physicsPublisher];
 if(!input.domainIds.length||ids.some(value=>!present(value)))throw new Error('Atlas system trace requires every canonical identity link.');
 if(input.physics.historical.propositionId!==input.physics.current.propositionId||input.physics.current.version!==input.physics.historical.version+1)throw new Error('Atlas system trace requires one explicitly appended Physics version.');
 if(input.reasoning.historicalPhysicsVersion!==input.physics.historical.version||input.reasoning.futurePhysicsVersion!==input.physics.current.version)throw new Error('Reasoning must retain historical Physics and resolve the newly published version only for future work.');
 if(input.verification.causalConclusion!==false||input.modelBoundary.operationalWriteTools!==0||input.modelBoundary.actionExecutedByModel!==false)throw new Error('Atlas system trace violates the reasoning/execution boundary.');
 if(Object.values(input.idempotency).some(count=>count!==1))throw new Error('Every canonical lifecycle effect must occur exactly once.');
 return{schemaVersion:ATLAS_SYSTEM_TRACE_SCHEMA_VERSION,traceType:ATLAS_SYSTEM_TRACE_TYPE,...clone(input)};
}

export function atlasSystemAuditIndex(trace:AtlasSystemTrace){
 return{
  observed:trace.evidenceIds,
  believed:`${trace.physics.historical.propositionId}:v${trace.physics.historical.version}`,
  recommended:trace.intervention.disposition,
  why:trace.reasoning.historicalContractFingerprint,
  authority:trace.intervention.authorityOwner,
  approvedBy:trace.actors.authority,
  executedBy:trace.actors.executor,
  receipt:trace.action.receiptId,
  afterward:trace.verification.id,
  outcome:trace.verification.outcome,
  learned:trace.learning.recordIds,
  reconsideredBy:trace.learning.candidateId,
  revisionApprovedBy:trace.actors.physicsPublisher,
  changed:`v${trace.physics.historical.version}->v${trace.physics.current.version}`,
  currentBelief:`${trace.physics.current.propositionId}:v${trace.physics.current.version}`,
 };
}
