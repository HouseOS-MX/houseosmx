export const operationalMessageTypes=["INFORMATION","OBSERVATION_REQUEST","ACTION","EXCEPTION","ESCALATION","VERIFICATION","RESOLUTION"] as const;
export type OperationalMessageType=(typeof operationalMessageTypes)[number];
export const operationalAudiences=["OPS","FRONT_DESK","BAR","HOUSEKEEPING","EVENTS","MANAGEMENT"] as const;
export type OperationalAudience=(typeof operationalAudiences)[number];
export const operationalPriorities=["INFO","NORMAL","IMPORTANT","URGENT"] as const;
export type OperationalPriority=(typeof operationalPriorities)[number];
export const operationalMessageStatuses=["CREATED","QUEUED","SENT","DELIVERED","DELIVERY_FAILED","SUPPRESSED","ACKNOWLEDGED","RESPONSE_RECEIVED","VERIFICATION_DUE","VERIFIED","RESOLVED","CANCELLED"] as const;
export type OperationalMessageStatus=(typeof operationalMessageStatuses)[number];
export type DeliveryFailureKind="CONFIGURATION_MISSING"|"AUTHENTICATION_FAILURE"|"TRANSPORT_REJECTION"|"TIMEOUT"|"TEMPORARY_PROVIDER_FAILURE";

export type OperationalAuthorityBasis={kind:"DETERMINISTIC_TRIGGER"|"APPROVED_STANDARD"|"AUTHORIZED_HUMAN"|"ISOLATED_TEST_FIXTURE";reference:string;authorizedBy:string};
export type OperationalDeliveryAttempt={attempt:number;startedAt:string;completedAt:string;outcome:"SUBMITTED"|"FAILED";failureKind?:DeliveryFailureKind;statusCode?:number;externalMessageId?:string};
export type OperationalMessage={
 id:string;messageType:OperationalMessageType;priority:OperationalPriority;source:string;propertyId:string;audience:OperationalAudience;ownerRole:string;
 subject:string;summary:string;instructions:string[];requestedAction:string|null;deadline:string|null;verificationAt:string|null;
 relatedEntityType:string|null;relatedEntityId:string|null;standardReference:string|null;physicsReference:string|null;authorityBasis:OperationalAuthorityBasis;
 createdAt:string;serviceDate:string;createdBy:string;status:OperationalMessageStatus;transport:"TEAMS_WORKFLOW"|null;transportDestination:"OPS"|null;
 deliveryAttempts:OperationalDeliveryAttempt[];deliveredAt:string|null;externalMessageId:string|null;acknowledgedAt:string|null;acknowledgedBy:string|null;
 responseReceivedAt:string|null;responseText:string|null;verificationStatus:"PENDING"|"DUE"|"VERIFIED"|"NOT_REQUIRED";resolvedAt:string|null;
 correlationId:string;dedupeKey:string;metadata:Record<string,string|number|boolean|null>;
};

export type OperationalMessageInput=Omit<OperationalMessage,"id"|"createdAt"|"status"|"transport"|"transportDestination"|"deliveryAttempts"|"deliveredAt"|"externalMessageId"|"acknowledgedAt"|"acknowledgedBy"|"responseReceivedAt"|"responseText"|"verificationStatus"|"resolvedAt">;
export type OperationalInboundEvent={id:string;transport:"TEAMS_WORKFLOW";externalMessageId:string;destinationIdentity:string;senderIdentity:string;senderDisplayName:string;occurredAt:string;receivedAt:string;messageText:string;replyToExternalMessageId:string|null;correlationId:string|null;command:"ACKNOWLEDGE"|"DONE"|"BLOCKED"|"NEED_HELP"|null;correlationStatus:"CORRELATED"|"UNCORRELATED";correlatedMessageId:string|null};

const text=(value:unknown,max:number,required=true)=>{const clean=typeof value==="string"?value.trim():"";if(required&&!clean)throw new Error("Required communication text is missing.");if(clean.length>max)throw new Error(`Communication text exceeds ${max} characters.`);return clean};
const optionalDate=(value:unknown)=>{if(value===null||value===undefined||value==="")return null;const clean=text(value,40);if(!Number.isFinite(Date.parse(clean)))throw new Error("Communication timestamp is invalid.");return new Date(clean).toISOString()};
const enumValue=<T extends readonly string[]>(value:unknown,values:T,label:string):T[number]=>{if(typeof value!=="string"||!values.includes(value))throw new Error(`${label} is invalid.`);return value as T[number]};
export function parseOperationalMessageInput(value:unknown):OperationalMessageInput{
 if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Communication payload must be an object.");
 const row=value as Record<string,unknown>,instructions=Array.isArray(row.instructions)?row.instructions.map(item=>text(item,500)).slice(0,12):[];
 if(!instructions.length)throw new Error("At least one bounded instruction is required.");
 const basis=row.authorityBasis;if(!basis||typeof basis!=="object"||Array.isArray(basis))throw new Error("Deterministic authority basis is required.");
 const authority=basis as Record<string,unknown>,kind=enumValue(authority.kind,["DETERMINISTIC_TRIGGER","APPROVED_STANDARD","AUTHORIZED_HUMAN","ISOLATED_TEST_FIXTURE"] as const,"Authority kind");
 const metadata:Record<string,string|number|boolean|null>={};if(row.metadata&&typeof row.metadata==="object"&&!Array.isArray(row.metadata)){for(const [key,item] of Object.entries(row.metadata as Record<string,unknown>).slice(0,30)){if(typeof item==="string")metadata[text(key,80)]=text(item,500,false);else if(typeof item==="number"||typeof item==="boolean"||item===null)metadata[text(key,80)]=item;}}
 const serviceDate=text(row.serviceDate,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(serviceDate))throw new Error("Service date must be YYYY-MM-DD.");
 return{messageType:enumValue(row.messageType,operationalMessageTypes,"Message type"),priority:enumValue(row.priority,operationalPriorities,"Priority"),source:text(row.source,80),propertyId:text(row.propertyId,80),audience:enumValue(row.audience,operationalAudiences,"Audience"),ownerRole:text(row.ownerRole,80),subject:text(row.subject,120),summary:text(row.summary,800),instructions,requestedAction:row.requestedAction?text(row.requestedAction,500):null,deadline:optionalDate(row.deadline),verificationAt:optionalDate(row.verificationAt),relatedEntityType:row.relatedEntityType?text(row.relatedEntityType,80):null,relatedEntityId:row.relatedEntityId?text(row.relatedEntityId,120):null,standardReference:row.standardReference?text(row.standardReference,160):null,physicsReference:row.physicsReference?text(row.physicsReference,160):null,authorityBasis:{kind,reference:text(authority.reference,200),authorizedBy:text(authority.authorizedBy,120)},createdBy:text(row.createdBy,120),serviceDate,correlationId:text(row.correlationId,120),dedupeKey:text(row.dedupeKey,200),metadata};
}

export function formatTeamsOperationalMessage(message:OperationalMessage){
 const safe=(value:string)=>value.replace(/[\u0000-\u001f\u007f]/g," ").replaceAll("<","‹").replaceAll(">","›");
 const lines=[`ATLAS — ${safe(message.subject).toUpperCase()}`,`${message.serviceDate} · Apapacho`,"",message.priority,"",safe(message.summary),"","ACTION",...message.instructions.map(line=>`• ${safe(line)}`),"","OWNER",safe(message.ownerRole)];
 if(message.verificationAt)lines.push("","VERIFY",message.verificationAt);
 lines.push("",`House OS reference: ${message.correlationId}`);return lines.join("\n");
}

export function barIntervention20Input(now:string,propertyId:string):OperationalMessageInput{
 const date=now.slice(0,10);return{messageType:"ACTION",priority:"IMPORTANT",source:"BAR_INTERVENTION_20",propertyId,audience:"OPS",ownerRole:"Ops",subject:"Bar intervention",summary:"Bar pace is behind the confirmed expected trajectory.",instructions:["Front Desk: invite eligible guests to the Bar and provide social context.","Bar: confirm activation is underway."],requestedAction:"Confirm when the intervention is underway.",deadline:null,verificationAt:new Date(Date.parse(now)+30*60_000).toISOString(),relatedEntityType:"BAR_SERVICE_DATE",relatedEntityId:date,standardReference:"BAR_INTERVENTION_20",physicsReference:null,authorityBasis:{kind:"DETERMINISTIC_TRIGGER",reference:"BAR_INTERVENTION_20",authorizedBy:"House OS deterministic Bar status"},serviceDate:date,createdBy:"HOUSE_OS",correlationId:`BAR-INTERVENTION-20:${propertyId}:${date}`,dedupeKey:`BAR_INTERVENTION_20:${propertyId}:${date}:20`,metadata:{fixture:true,paceStatus:"BEHIND"}};
}
