import {randomUUID} from "node:crypto";
import {requirementKey,type Requirement} from "@/domain/requirement";
import type {CapacitySignal} from "@/domain/capacity-exception";
import type {CapacityControlRecord} from "@/server/capacity-control";
import {apapachoCapacityStandard as standard} from "@/config/properties/apapacho-capacity-standard";

// A saved pre-retirement case for testing staff resolution and independent verification.
export function legacyCapacityFixture(signal:CapacitySignal,at:string){
 const sourceRef=signal.id+":cycle:1",subjectId="capacity:"+signal.date;
 const propertyId="8335835769864192",execution=standard.execution!;
 const record:CapacityControlRecord={id:signal.id+":control:1",cycle:1,signalId:signal.id,requirementSourceRef:sourceRef,status:"OPEN",createdAt:at,updatedAt:at,firstSignal:signal,latestSignal:signal,sourceActive:true,requiredResolutionUnits:signal.excessUnits,resolutionItems:[],
  reservationUniverse:signal.reservations.map(r=>({reservationID:r.reservationID,guestName:r.guestName,maxResolvableUnits:r.scopeUnits}))};
 const scope=signal.scope==="PROPERTY"?"PROPERTY":signal.roomTypeName||signal.roomTypeID||"ROOM TYPE";
 const requirement:Requirement={id:randomUUID(),propertyId,source:"CLOUDBEDS",sourceRef,subjectType:"HOUSE",subjectId,
  key:requirementKey({propertyId,source:"CLOUDBEDS",sourceRef,subjectType:"HOUSE",subjectId,standardId:standard.id}),
  observation:`CONFIRMED OVERBOOKING · ${signal.date} · ${scope} · demand ${signal.demandUnits} / capacity ${signal.capacity} · original governed excess ${signal.excessUnits}`,
  requiredOutcome:execution.requiredOutcome,ownerFunction:execution.ownerFunction,priority:"HIGH",status:"OPEN",
  createdAt:at,updatedAt:at,evidenceIds:[],policy:{source:"PUBLISHED_STANDARD",standardId:standard.id,standardVersion:standard.version,
   standardTitle:standard.title,checklistId:execution.checklistId,evidencePolicy:execution.evidencePolicy,verificationPolicy:execution.verificationPolicy,
   independentVerification:execution.independentVerification,deadlinePolicy:execution.deadline.source,escalationPolicy:execution.escalation}};
 return {record,requirement};
}
