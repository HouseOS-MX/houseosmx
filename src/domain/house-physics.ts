export const physicsStatuses=["PROPOSED","TESTING","SUPPORTED","CONTESTED","RETIRED"] as const;
export const physicsConfidenceLevels=["UNESTABLISHED","EMERGING","SUPPORTED","STRONG"] as const;
export const physicsEvidenceRelations=["SUPPORTS","CONTRADICTS","AMBIGUOUS","NOT_APPLICABLE"] as const;
export type PhysicsStatus=typeof physicsStatuses[number];
export type PhysicsConfidence=typeof physicsConfidenceLevels[number];
export type PhysicsEvidenceRelation=typeof physicsEvidenceRelations[number];
export type PhysicsGovernanceState="DRAFT"|"PUBLISHED";
export type PhysicsTruthValue={kind:"UNKNOWN"}|{kind:"MISSING"}|{kind:"BOOLEAN";value:boolean}|{kind:"NUMBER";value:number}|{kind:"TEXT";value:string};

export type PhysicsActor={id:string;name:string;role:string};
export type PhysicsPropositionVersion={
 id:string;propositionId:string;propositionKey:string;propertyId:string;version:number;governanceState:PhysicsGovernanceState;
 domain:string;title:string;statement:string;intendedState:string|null;openQuestion:string|null;conditions:Record<string,unknown>;
 status:PhysicsStatus;confidence:PhysicsConfidence;replacesVersion:number|null;sourceType:string;sourceRef:string|null;
 createdBy:string;createdByName:string;createdByRole:string;createdAt:string;publishedBy:string|null;publishedByName:string|null;publishedAt:string|null;
 retiredReason:string|null;causalConclusion:false;
};
export type PhysicsEvidenceClassification={
 id:string;propertyId:string;propositionId:string;propositionVersion:number;evidenceId:string;relation:PhysicsEvidenceRelation;
 sourceType:string;source:string;sourceRef:string|null;sourceTruth:PhysicsTruthValue;observedAt:string|null;scheduledAt:string|null;actualObservedAt:string|null;
 freshness:string;value:unknown;provenance:Record<string,unknown>;interventionRef:string|null;rationale:string;
 classifiedBy:string;classifiedByName:string;classifiedByRole:string;classifiedAt:string;supersedesClassificationId:string|null;causalConclusion:false;
};
export type PhysicsRegistryEntry={propositionId:string;propositionKey:string;current:PhysicsPropositionVersion;versions:PhysicsPropositionVersion[];classifications:PhysicsEvidenceClassification[]};

function required(value:unknown,label:string){const clean=typeof value==="string"?value.trim():"";if(!clean)throw new Error(`${label} is required.`);return clean;}
function enumValue<T extends readonly string[]>(value:unknown,values:T,label:string):T[number]{if(typeof value!=="string"||!values.includes(value))throw new Error(`${label} is invalid.`);return value as T[number];}
function now(value?:string){return value||new Date().toISOString()}
function truthValue(value:unknown):PhysicsTruthValue{
 if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Source truth is invalid.");
 const truth=value as Record<string,unknown>,kind=truth.kind;
 if(kind==="UNKNOWN"||kind==="MISSING"){if("value" in truth)throw new Error(`${kind} source truth cannot carry a value.`);return{kind}}
 if(kind==="BOOLEAN"&&typeof truth.value==="boolean")return{kind,value:truth.value};
 if(kind==="NUMBER"&&typeof truth.value==="number"&&Number.isFinite(truth.value))return{kind,value:truth.value};
 if(kind==="TEXT"&&typeof truth.value==="string")return{kind,value:truth.value};
 throw new Error("Source truth is invalid.");
}

export function createPhysicsProposal(input:{propertyId:string;propositionKey:string;domain:string;title:string;statement:string;intendedState?:string|null;openQuestion?:string|null;conditions?:Record<string,unknown>;status?:PhysicsStatus;confidence?:PhysicsConfidence;sourceType:string;sourceRef?:string|null;actor:PhysicsActor;at?:string;id?:string;propositionId?:string}):PhysicsPropositionVersion{
 const id=input.id||crypto.randomUUID(),propositionId=input.propositionId||crypto.randomUUID();
 return{id,propositionId,propositionKey:required(input.propositionKey,"Proposition key"),propertyId:required(input.propertyId,"Property"),version:1,governanceState:"DRAFT",domain:required(input.domain,"Domain"),title:required(input.title,"Title"),statement:required(input.statement,"Statement"),intendedState:input.intendedState?.trim()||null,openQuestion:input.openQuestion?.trim()||null,conditions:input.conditions||{},status:enumValue(input.status||"PROPOSED",physicsStatuses,"Status"),confidence:enumValue(input.confidence||"UNESTABLISHED",physicsConfidenceLevels,"Confidence"),replacesVersion:null,sourceType:required(input.sourceType,"Source type"),sourceRef:input.sourceRef?.trim()||null,createdBy:input.actor.id,createdByName:input.actor.name,createdByRole:input.actor.role,createdAt:now(input.at),publishedBy:null,publishedByName:null,publishedAt:null,retiredReason:null,causalConclusion:false};
}

export function createPhysicsVersion(previous:PhysicsPropositionVersion,input:{statement:string;title?:string;domain?:string;intendedState?:string|null;openQuestion?:string|null;conditions?:Record<string,unknown>;status:PhysicsStatus;confidence:PhysicsConfidence;sourceType:string;sourceRef?:string|null;actor:PhysicsActor;at?:string;id?:string}):PhysicsPropositionVersion{
 if(previous.governanceState!=="PUBLISHED")throw new Error("A new version requires a published predecessor.");
 return{id:input.id||crypto.randomUUID(),propositionId:previous.propositionId,propositionKey:previous.propositionKey,propertyId:previous.propertyId,version:previous.version+1,governanceState:"DRAFT",domain:required(input.domain??previous.domain,"Domain"),title:required(input.title??previous.title,"Title"),statement:required(input.statement,"Statement"),intendedState:input.intendedState===undefined?previous.intendedState:input.intendedState?.trim()||null,openQuestion:input.openQuestion===undefined?previous.openQuestion:input.openQuestion?.trim()||null,conditions:input.conditions??previous.conditions,status:enumValue(input.status,physicsStatuses,"Status"),confidence:enumValue(input.confidence,physicsConfidenceLevels,"Confidence"),replacesVersion:previous.version,sourceType:required(input.sourceType,"Source type"),sourceRef:input.sourceRef?.trim()||null,createdBy:input.actor.id,createdByName:input.actor.name,createdByRole:input.actor.role,createdAt:now(input.at),publishedBy:null,publishedByName:null,publishedAt:null,retiredReason:null,causalConclusion:false};
}

export function publishPhysicsVersion(version:PhysicsPropositionVersion,actor:PhysicsActor,at?:string):PhysicsPropositionVersion{
 if(version.governanceState!=="DRAFT")throw new Error("Only a draft version may be published.");
 return{...version,governanceState:"PUBLISHED",publishedBy:actor.id,publishedByName:actor.name,publishedAt:now(at)};
}

export function retirePhysicsProposition(previous:PhysicsPropositionVersion,reason:string,actor:PhysicsActor,at?:string,id?:string):PhysicsPropositionVersion{
 const draft=createPhysicsVersion(previous,{statement:previous.statement,title:previous.title,domain:previous.domain,intendedState:previous.intendedState,openQuestion:previous.openQuestion,conditions:previous.conditions,status:"RETIRED",confidence:previous.confidence,sourceType:"GOVERNANCE",sourceRef:`retired:${previous.propositionId}`,actor,at,id});
 return{...publishPhysicsVersion(draft,actor,at),retiredReason:required(reason,"Retirement reason")};
}

export function createEvidenceClassification(input:{propertyId:string;version:PhysicsPropositionVersion;evidenceId:string;relation:PhysicsEvidenceRelation;sourceType:string;source:string;sourceRef?:string|null;sourceTruth:PhysicsTruthValue;observedAt?:string|null;scheduledAt?:string|null;actualObservedAt?:string|null;freshness:string;value?:unknown;provenance?:Record<string,unknown>;interventionRef?:string|null;rationale:string;actor:PhysicsActor;at?:string;id?:string;supersedes?:PhysicsEvidenceClassification|null}):PhysicsEvidenceClassification{
 if(input.version.governanceState!=="PUBLISHED")throw new Error("Evidence can only be classified against a published proposition version.");
 const evidenceId=required(input.evidenceId,"Evidence ID");
 if(input.supersedes&&(input.supersedes.propositionId!==input.version.propositionId||input.supersedes.propositionVersion!==input.version.version||input.supersedes.evidenceId!==evidenceId))throw new Error("A correction must preserve proposition version and evidence identity.");
 return{id:input.id||crypto.randomUUID(),propertyId:required(input.propertyId,"Property"),propositionId:input.version.propositionId,propositionVersion:input.version.version,evidenceId,relation:enumValue(input.relation,physicsEvidenceRelations,"Evidence relation"),sourceType:required(input.sourceType,"Source type"),source:required(input.source,"Source"),sourceRef:input.sourceRef?.trim()||null,sourceTruth:truthValue(input.sourceTruth),observedAt:input.observedAt||null,scheduledAt:input.scheduledAt||null,actualObservedAt:input.actualObservedAt||null,freshness:required(input.freshness,"Freshness"),value:input.value??null,provenance:input.provenance||{},interventionRef:input.interventionRef?.trim()||null,rationale:required(input.rationale,"Rationale"),classifiedBy:input.actor.id,classifiedByName:input.actor.name,classifiedByRole:input.actor.role,classifiedAt:now(input.at),supersedesClassificationId:input.supersedes?.id||null,causalConclusion:false};
}

export function activeEvidenceClassifications(classifications:PhysicsEvidenceClassification[]){const superseded=new Set(classifications.map(item=>item.supersedesClassificationId).filter((id):id is string=>Boolean(id)));return classifications.filter(item=>!superseded.has(item.id));}
