import type {CalendarEvent,EventPlan} from "@/domain/tools";

export const HOUSE_PHYSICS_SCHEMA_VERSION=1 as const;
export const HOUSE_PHYSICS_CHECKPOINTS=["BUILDUP","EARLY","EXPECTED_PEAK","LATE"] as const;
export const HOUSE_OBSERVATION_VARIABLES={PEOPLE_IN_SOCIAL_AREA:"NUMBER",FRAGMENTATION:["LOW","MEDIUM","HIGH"],GUEST_INTERACTION:["LOW","MEDIUM","HIGH"],VOLUNTEER_ACTIVATION:["LOW","MEDIUM","HIGH"],ARRIVAL_ENVIRONMENT:["WEAK","ADEQUATE","STRONG"],SELF_SUSTAINING_SOCIAL_ACTIVITY:["YES","NO","UNCLEAR"],CHECKPOINT_DISPOSITION:["SNOOZED"]} as const;
export type HouseCheckpoint=typeof HOUSE_PHYSICS_CHECKPOINTS[number];
export type HouseEvidenceSourceType="SYSTEM"|"HUMAN"|"DERIVED";
export type HouseEvidenceTruth="OBSERVED"|"DERIVED"|"ESTIMATED"|"MANUAL"|"MISSING";
export type HouseFreshness="LIVE"|"CURRENT"|"PROVISIONAL"|"LAST_CONFIRMED"|"INCOMPLETE"|"UNAVAILABLE"|"STALE"|"PARTIAL"|"CLOSED";
export type HouseObservationValue=
 |{kind:"UNKNOWN"}
 |{kind:"NUMBER";number:number}
 |{kind:"CATEGORY";category:string}
 |{kind:"TEXT";text:string}
 |{kind:"BOOLEAN";boolean:boolean};

export type HouseEvidenceActor={id:string;name:string;role:string};
export type HouseObservation={
 schemaVersion:typeof HOUSE_PHYSICS_SCHEMA_VERSION;
 id:string;propertyId:string;domain:string;occurrenceId?:string;checkpoint?:HouseCheckpoint;
 observedAt:string;scheduledCheckpointAt?:string;serviceDate:string;actor:HouseEvidenceActor;
 sourceType:HouseEvidenceSourceType;truth:HouseEvidenceTruth;variableId:string;value:HouseObservationValue;
 unit?:string;source:string;sourceRef?:string;freshness?:HouseFreshness;completeness?:string;quality?:string;
 populationBasis?:string;identityBasis?:string;standardId?:string;standardVersion?:number;note?:string;
 correlationIds:string[];supersedesObservationId?:string;createdAt:string;
};
export type HouseInterventionStatus="PENDING_VERIFICATION"|"VERIFIED"|"NO_CHANGE"|"INCONCLUSIVE";
export type HouseIntervention={
 schemaVersion:typeof HOUSE_PHYSICS_SCHEMA_VERSION;
 id:string;propertyId:string;occurrenceId?:string;checkpoint?:HouseCheckpoint;occurredAt:string;
 owner:HouseEvidenceActor;conditionObserved:string;actionPerformed:string;intendedEffect:string;
 verificationDueAt?:string;verificationCheckpoint?:HouseCheckpoint;relatedObservationIds:string[];
 relatedEvidenceRefs:string[];verificationObservationIds:string[];outcomeStatus?:HouseInterventionStatus;
 correlationIds:string[];createdAt:string;
};
export type HousePhysicsState={schemaVersion:typeof HOUSE_PHYSICS_SCHEMA_VERSION;observations:HouseObservation[];interventions:HouseIntervention[]};
export const emptyHousePhysicsState=():HousePhysicsState=>({schemaVersion:HOUSE_PHYSICS_SCHEMA_VERSION,observations:[],interventions:[]});
export function normalizeHousePhysicsState(value:unknown):HousePhysicsState{
 const row=value&&typeof value==="object"&&!Array.isArray(value)?value as Partial<HousePhysicsState>:{};
 return{schemaVersion:HOUSE_PHYSICS_SCHEMA_VERSION,observations:Array.isArray(row.observations)?row.observations:[],interventions:Array.isArray(row.interventions)?row.interventions:[]};
}
export const isUnknown=(value:HouseObservationValue)=>value.kind==="UNKNOWN";
export function validHouseObservation(variableId:string,value:HouseObservationValue){
 const contract=HOUSE_OBSERVATION_VARIABLES[variableId as keyof typeof HOUSE_OBSERVATION_VARIABLES];if(!contract)return false;if(value.kind==="UNKNOWN")return true;if(contract==="NUMBER")return value.kind==="NUMBER"&&Number.isInteger(value.number)&&value.number>=0;if(value.kind!=="CATEGORY")return false;return(contract as readonly string[]).includes(value.category);
}
export function activeObservations(rows:HouseObservation[]){
 const superseded=new Set(rows.map(row=>row.supersedesObservationId).filter((id):id is string=>Boolean(id)));
 return rows.filter(row=>!superseded.has(row.id));
}
export function appendObservation(state:HousePhysicsState,row:HouseObservation){
 if(state.observations.some(item=>item.id===row.id))throw new Error("Observation ID already exists.");
 if(row.supersedesObservationId){const prior=state.observations.find(item=>item.id===row.supersedesObservationId);if(!prior)throw new Error("The observation being corrected was not found.");if(prior.occurrenceId!==row.occurrenceId||prior.variableId!==row.variableId)throw new Error("A correction must retain occurrence and variable identity.");}
 return{...state,observations:[...state.observations,row]};
}
export function appendIntervention(state:HousePhysicsState,row:HouseIntervention){
 if(state.interventions.some(item=>item.id===row.id))throw new Error("Intervention ID already exists.");
 return{...state,interventions:[...state.interventions,row]};
}

export type HouseEvidenceItem={id:string;at:string;checkpoint?:HouseCheckpoint;truth:HouseEvidenceTruth;sourceType:HouseEvidenceSourceType;label:string;value:string;source:string;sourceRef?:string;freshness?:HouseFreshness;limitation?:string};
export type HouseEvidenceTimeline={occurrenceId:string;serviceDate:string;standardId?:string;standardVersion?:number;checkpoints:Array<{checkpoint:HouseCheckpoint;scheduledAt?:string;items:HouseEvidenceItem[]}>;unassigned:HouseEvidenceItem[];causalAttribution:false;limitations:string[]};
const valueLabel=(value:HouseObservationValue)=>value.kind==="UNKNOWN"?"Unknown":value.kind==="NUMBER"?String(value.number):value.kind==="CATEGORY"?value.category:value.kind==="BOOLEAN"?(value.boolean?"Yes":"No"):value.text;
export function buildHouseEvidenceTimeline(input:{event:CalendarEvent;plan:EventPlan;observations:HouseObservation[];interventions:HouseIntervention[];machine?:HouseEvidenceItem[]}):HouseEvidenceTimeline{
 const observationItems=activeObservations(input.observations).filter(row=>row.occurrenceId===input.event.id).map<HouseEvidenceItem>(row=>({id:row.id,at:row.observedAt,checkpoint:row.checkpoint,truth:row.truth,sourceType:row.sourceType,label:row.variableId.replaceAll("_"," "),value:valueLabel(row.value),source:row.source,sourceRef:row.sourceRef,freshness:row.freshness,limitation:row.completeness&&row.completeness!=="COMPLETE"?row.completeness:undefined}));
 const interventionItems=input.interventions.filter(row=>row.occurrenceId===input.event.id).map<HouseEvidenceItem>(row=>({id:row.id,at:row.occurredAt,checkpoint:row.checkpoint,truth:"MANUAL",sourceType:"HUMAN",label:"Intervention",value:`${row.actionPerformed} · intended: ${row.intendedEffect}`,source:"HOUSE_INTERVENTION",limitation:row.outcomeStatus?undefined:"Effect not yet verified"}));
 const items=[...(input.machine||[]),...observationItems,...interventionItems].sort((a,b)=>a.at.localeCompare(b.at));
 return{occurrenceId:input.event.id,serviceDate:input.event.date,standardId:input.plan.activityStandardId,standardVersion:input.plan.activityStandardVersion,checkpoints:HOUSE_PHYSICS_CHECKPOINTS.map(checkpoint=>({checkpoint,items:items.filter(row=>row.checkpoint===checkpoint)})),unassigned:items.filter(row=>!row.checkpoint),causalAttribution:false,limitations:["Evidence proximity does not establish causality.","Parrot transactions are not attributed to event attendees.","Missing evidence remains missing and is never converted to zero or failure."]};
}
