export type GuestConductLevel=1|2|3|4;
export type GuestConductClassificationState="POLICY_ASSIGNED"|"MANAGEMENT_REVIEW_REQUIRED"|"MANAGEMENT_CLASSIFIED";
export type GuestConductNotificationState="FRONT_DESK"|"MANAGEMENT_WATCH"|"MANAGEMENT_HIGH_PRIORITY"|"MANAGEMENT_CRITICAL";
export type GuestConductOutcomeState="OPEN"|"VERBAL_WARNING_RECORDED"|"FINAL_WARNING_RECORDED"|"REMOVAL_OUTCOME_RECORDED"|"EMERGENCY_RESPONSE_RECORDED"|"MANAGEMENT_REVIEW_REQUIRED";
export type GuestConductBlacklistReviewState="NOT_REQUIRED"|"MANAGEMENT_REVIEW_REQUIRED"|"REVIEW_RECORDED";

export type GuestConductOffense=
 |"NOISE_AFTER_QUIET_HOURS"|"PROHIBITED_SMOKING_OR_VAPING"|"OUTSIDE_ALCOHOL"|"MINOR_DISRESPECT"|"OUTSIDE_PEOPLE_IN_COMMON_AREAS_WITHOUT_COVER"|"INTOXICATION_COOPERATIVE"|"SMALL_ACCIDENTAL_DAMAGE"|"SHARED_FACILITIES_LEFT_DIRTY"
 |"REPEATED_LEVEL_1"|"MULTIPLE_COMPLAINTS"|"REPEATED_INTOXICATION_AFFECTING_OTHERS"|"REFUSAL_OF_STAFF_INSTRUCTIONS"|"UNDERWEAR_IN_COMMON_AREAS"|"KEY_SHARING_OR_UNAUTHORIZED_ROOM_ACCESS"|"PERSISTENT_UNWANTED_FLIRTING_OR_COMMENTS"|"RECORDING_STAFF_DISPUTE"|"THREATENING_REVIEWS_FOR_COMPENSATION"|"NEGLIGENT_DAMAGE"|"MENTAL_HEALTH_DISRUPTION_NO_IMMEDIATE_DANGER"
 |"AGGRESSION_OR_THREATS"|"FIGHTING_OR_THROWING_OBJECTS"|"DRUG_USE_OR_DISTRIBUTION"|"THEFT"|"INTENTIONAL_ENTRY_INTO_ANOTHER_ROOM"|"SEXUAL_HARASSMENT"|"SEX_IN_DORM_OR_COMMON_AREA"|"INTENTIONAL_NUDITY_OR_MASTURBATION"|"INTENTIONAL_DAMAGE"|"TAMPERING_WITH_FIRE_EQUIPMENT"|"UNAUTHORIZED_OVERNIGHT_GUEST"|"REPEATED_AFTER_FINAL_WARNING"|"VIOLENT_INTOXICATION"|"MENTAL_HEALTH_SAFETY_RISK"
 |"ASSAULT"|"SEXUAL_ASSAULT"|"SUICIDE_ATTEMPT_OR_CREDIBLE_INTENT"|"MENTAL_HEALTH_IMMEDIATE_DANGER"|"WEAPON"|"TRAFFICKING"|"INTENTIONAL_FIRE"|"MAJOR_CRIMINAL_DAMAGE"|"VIOLENT_REFUSAL_TO_LEAVE"
 |"OTHER_UNLISTED";

type Definition={offense:GuestConductOffense;label:string;level:GuestConductLevel|null};
export const guestConductOffenses:readonly Definition[]=[
 {offense:"NOISE_AFTER_QUIET_HOURS",label:"Noise after quiet hours",level:1},{offense:"PROHIBITED_SMOKING_OR_VAPING",label:"Prohibited smoking or vaping",level:1},{offense:"OUTSIDE_ALCOHOL",label:"Outside alcohol",level:1},{offense:"MINOR_DISRESPECT",label:"Minor disrespect",level:1},{offense:"OUTSIDE_PEOPLE_IN_COMMON_AREAS_WITHOUT_COVER",label:"Outside people in common areas without cover",level:1},{offense:"INTOXICATION_COOPERATIVE",label:"Intoxicated but cooperative",level:1},{offense:"SMALL_ACCIDENTAL_DAMAGE",label:"Small accidental damage",level:1},{offense:"SHARED_FACILITIES_LEFT_DIRTY",label:"Shared facilities left dirty or messy",level:1},
 {offense:"REPEATED_LEVEL_1",label:"Repeated Level 1 conduct",level:2},{offense:"MULTIPLE_COMPLAINTS",label:"Multiple complaints",level:2},{offense:"REPEATED_INTOXICATION_AFFECTING_OTHERS",label:"Repeated intoxication affecting others",level:2},{offense:"REFUSAL_OF_STAFF_INSTRUCTIONS",label:"Refusal of staff instructions",level:2},{offense:"UNDERWEAR_IN_COMMON_AREAS",label:"Underwear in common areas",level:2},{offense:"KEY_SHARING_OR_UNAUTHORIZED_ROOM_ACCESS",label:"Key sharing or unauthorized room access",level:2},{offense:"PERSISTENT_UNWANTED_FLIRTING_OR_COMMENTS",label:"Persistent unwanted flirting or comments",level:2},{offense:"RECORDING_STAFF_DISPUTE",label:"Recording a staff dispute",level:2},{offense:"THREATENING_REVIEWS_FOR_COMPENSATION",label:"Threatening reviews for compensation",level:2},{offense:"NEGLIGENT_DAMAGE",label:"Negligent damage",level:2},{offense:"MENTAL_HEALTH_DISRUPTION_NO_IMMEDIATE_DANGER",label:"Mental-health disruption without immediate danger",level:2},
 {offense:"AGGRESSION_OR_THREATS",label:"Aggression or threats",level:3},{offense:"FIGHTING_OR_THROWING_OBJECTS",label:"Fighting or throwing objects",level:3},{offense:"DRUG_USE_OR_DISTRIBUTION",label:"Drug use or distribution",level:3},{offense:"THEFT",label:"Theft",level:3},{offense:"INTENTIONAL_ENTRY_INTO_ANOTHER_ROOM",label:"Intentional entry into another room",level:3},{offense:"SEXUAL_HARASSMENT",label:"Sexual harassment",level:3},{offense:"SEX_IN_DORM_OR_COMMON_AREA",label:"Sex in a dorm or common area",level:3},{offense:"INTENTIONAL_NUDITY_OR_MASTURBATION",label:"Intentional nudity or masturbation",level:3},{offense:"INTENTIONAL_DAMAGE",label:"Intentional damage",level:3},{offense:"TAMPERING_WITH_FIRE_EQUIPMENT",label:"Tampering with fire equipment",level:3},{offense:"UNAUTHORIZED_OVERNIGHT_GUEST",label:"Unauthorized overnight guest",level:3},{offense:"REPEATED_AFTER_FINAL_WARNING",label:"Repeated conduct after a final warning",level:3},{offense:"VIOLENT_INTOXICATION",label:"Violent intoxication",level:3},{offense:"MENTAL_HEALTH_SAFETY_RISK",label:"Mental-health safety risk",level:3},
 {offense:"ASSAULT",label:"Assault",level:4},{offense:"SEXUAL_ASSAULT",label:"Sexual assault",level:4},{offense:"SUICIDE_ATTEMPT_OR_CREDIBLE_INTENT",label:"Suicide attempt or credible intent",level:4},{offense:"MENTAL_HEALTH_IMMEDIATE_DANGER",label:"Mental-health immediate danger",level:4},{offense:"WEAPON",label:"Weapon",level:4},{offense:"TRAFFICKING",label:"Trafficking",level:4},{offense:"INTENTIONAL_FIRE",label:"Intentional fire",level:4},{offense:"MAJOR_CRIMINAL_DAMAGE",label:"Major criminal damage",level:4},{offense:"VIOLENT_REFUSAL_TO_LEAVE",label:"Violent refusal to leave",level:4},
 {offense:"OTHER_UNLISTED",label:"Other / not listed",level:null},
] as const;

export const guestConductActions:Record<GuestConductLevel,readonly string[]>={
 1:["Give a verbal warning.","Explain the policy.","Document the incident.","Explain that a repeat may lead to removal."],
 2:["Notify management.","Give a final warning.","Document the incident thoroughly.","Retain available evidence and witness references.","Warn that any further violation may lead to removal."],
 3:["Notify management immediately.","State that the conduct is incompatible with the stay.","Follow the removal procedure.","Isolate or protect others where needed.","Retain available evidence and witness references.","Escalate to Level 4 if the guest refuses to leave or the danger escalates."],
 4:["Take immediate safety action.","Notify management when safe.","Do not wait for management when there is immediate danger.","Contact police or emergency services when required by the situation.","Retain evidence and document the response."],
};

export type GuestConductIncident={
 restrictionReview?:true;
 propertyId:string;reservationID:string;offense:GuestConductOffense;offenseLabel:string;qualifiers:Record<string,string>;policyLevel:GuestConductLevel|null;classificationState:GuestConductClassificationState;description:string;reportingActor:{id:string;displayName:string};occurredAt:string;createdAt:string;managementNotification:GuestConductNotificationState;requiredActions:string[];evidenceReferences:string[];witnessReferences:string[];actionsTaken:Array<{type:string;note:string;at:string;actorId:string;actorName:string}>;outcome:GuestConductOutcomeState;previousIncidentIds:string[];managementOverride?:{level:GuestConductLevel;reason:string;at:string;actorId:string;actorName:string};blacklistReview:GuestConductBlacklistReviewState;blacklistReviewNote?:string;futureManagementNotification?:{version:1;transport:"UNSPECIFIED";eventType:"GUEST_CONDUCT_MANAGEMENT_NOTIFICATION_REQUIRED";minimumFields:string[]};
};

export const isGuestConductOffense=(value:string):value is GuestConductOffense=>guestConductOffenses.some(row=>row.offense===value);
export const guestConductDefinition=(offense:GuestConductOffense)=>guestConductOffenses.find(row=>row.offense===offense)!;
export const guestConductSeverity=(level:GuestConductLevel|null):"low"|"medium"|"high"|"critical"=>level===1?"low":level===2||level===null?"medium":level===3?"high":"critical";
export const guestConductNotification=(level:GuestConductLevel|null):GuestConductNotificationState=>level===1?"FRONT_DESK":level===2||level===null?"MANAGEMENT_WATCH":level===3?"MANAGEMENT_HIGH_PRIORITY":"MANAGEMENT_CRITICAL";
export const guestConductOutcome=(level:GuestConductLevel|null):GuestConductOutcomeState=>level===null?"MANAGEMENT_REVIEW_REQUIRED":"OPEN";
export const guestConductOwner=(level:GuestConductLevel|null)=>level===1?"Front Desk":"Management";
export const guestConductRequiredActions=(level:GuestConductLevel|null)=>level===null?["Record observable facts.","Management must classify the incident before a policy action is recorded."]:guestConductActions[level];

export type GuestConductAction=
 |{type:"RECORD_VERBAL_WARNING";note:string}
 |{type:"RECORD_FINAL_WARNING";note:string}
 |{type:"ADD_EVIDENCE_REFERENCE";note:string}
 |{type:"ADD_WITNESS_REFERENCE";note:string}
 |{type:"CLASSIFY";level:GuestConductLevel;reason:string}
 |{type:"RECORD_REMOVAL_OUTCOME";note:string}
 |{type:"RECORD_EMERGENCY_RESPONSE";note:string}
 |{type:"REFER_BLACKLIST_REVIEW";note:string}
 |{type:"RECORD_BLACKLIST_REVIEW";note:string};

const required=(value:string,label:string)=>{const clean=value.trim();if(!clean)throw new Error(`${label} is required.`);return clean};
export function applyGuestConductAction(incident:GuestConductIncident,action:GuestConductAction,actor:{id:string;displayName:string},at:string):GuestConductIncident{
 const record=(note:string)=>({type:action.type,note:required(note,"Action note"),at,actorId:actor.id,actorName:actor.displayName});
 if(action.type==="CLASSIFY"){
  if(incident.policyLevel!==null)throw new Error("Only an unclassified incident can be classified by management.");
  const reason=required(action.reason,"Classification reason");
  return{...incident,policyLevel:action.level,classificationState:"MANAGEMENT_CLASSIFIED",managementNotification:guestConductNotification(action.level),requiredActions:[...guestConductRequiredActions(action.level)],outcome:"OPEN",managementOverride:{level:action.level,reason,at,actorId:actor.id,actorName:actor.displayName},actionsTaken:[...incident.actionsTaken,{type:action.type,note:reason,at,actorId:actor.id,actorName:actor.displayName}],futureManagementNotification:action.level>=3?notificationEvent():undefined};
 }
 if(action.type==="RECORD_VERBAL_WARNING"){if(incident.policyLevel!==1)throw new Error("A verbal warning action belongs only to Level 1.");return{...incident,outcome:"VERBAL_WARNING_RECORDED",actionsTaken:[...incident.actionsTaken,record(action.note)]};}
 if(action.type==="RECORD_FINAL_WARNING"){if(incident.policyLevel!==2)throw new Error("A final warning action belongs only to Level 2.");return{...incident,outcome:"FINAL_WARNING_RECORDED",actionsTaken:[...incident.actionsTaken,record(action.note)]};}
 if(action.type==="RECORD_REMOVAL_OUTCOME"){if((incident.policyLevel??0)<3)throw new Error("Removal outcomes require Level 3 or Level 4 classification.");return{...incident,outcome:"REMOVAL_OUTCOME_RECORDED",actionsTaken:[...incident.actionsTaken,record(action.note)]};}
 if(action.type==="RECORD_EMERGENCY_RESPONSE"){if(incident.policyLevel!==4)throw new Error("Emergency response recording requires Level 4 classification.");return{...incident,outcome:"EMERGENCY_RESPONSE_RECORDED",actionsTaken:[...incident.actionsTaken,record(action.note)]};}
 if(action.type==="ADD_EVIDENCE_REFERENCE")return{...incident,evidenceReferences:[...incident.evidenceReferences,required(action.note,"Evidence reference")],actionsTaken:[...incident.actionsTaken,record(action.note)]};
 if(action.type==="ADD_WITNESS_REFERENCE")return{...incident,witnessReferences:[...incident.witnessReferences,required(action.note,"Witness reference")],actionsTaken:[...incident.actionsTaken,record(action.note)]};
 if(action.type==="REFER_BLACKLIST_REVIEW")return{...incident,blacklistReview:"MANAGEMENT_REVIEW_REQUIRED",blacklistReviewNote:required(action.note,"Blacklist review reason"),actionsTaken:[...incident.actionsTaken,record(action.note)]};
 return{...incident,blacklistReview:"REVIEW_RECORDED",blacklistReviewNote:required(action.note,"Blacklist review outcome"),actionsTaken:[...incident.actionsTaken,record(action.note)]};
}

export const notificationEvent=()=>({version:1 as const,transport:"UNSPECIFIED" as const,eventType:"GUEST_CONDUCT_MANAGEMENT_NOTIFICATION_REQUIRED" as const,minimumFields:["propertyId","guestCaseId","reservationID","policyLevel","offense","occurredAt","createdAt"]});
