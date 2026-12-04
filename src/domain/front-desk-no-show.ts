import type {CloudbedsStay} from "@/server/cloudbeds";

export type NoShowDetectionKind="EXPLICIT_NO_SHOW"|"OVERDUE_NON_ARRIVAL";
export type NoShowPath="ONE_NIGHT"|"MULTI_NIGHT"|"UNDETERMINED";
export type NoShowContactOutcome="NOT_RECORDED"|"CONTACTED"|"ATTEMPTED_NO_RESPONSE"|"NOT_REQUIRED";
export type NoShowPaymentOutcome="NOT_RECORDED"|"NO_CHARGE"|"APPROVED_CHARGE_SUCCEEDED"|"APPROVED_CHARGE_FAILED";
export type NoShowInventoryOutcome="NOT_RECORDED"|"HELD"|"RELEASED"|"GUEST_ARRIVED"|"NOT_APPLICABLE";
export type NoShowReservationOutcome="NOT_RECORDED"|"NO_SHOW_CONFIRMED"|"CANCELLED_CONFIRMED"|"ARRIVED_LATE"|"OTHER_TRUTHFUL_STATUS";

export type NoShowSourceObservation={
 reservationID:string;
 guestName:string;
 detectionKind:NoShowDetectionKind;
 path:NoShowPath;
 nights:number|null;
 checkIn:string|null;
 checkOut:string|null;
 sourceStatus:string;
 operatingDate:string;
 observedAt:string;
};

export type NoShowResolutionInput={
 contactOutcome:NoShowContactOutcome;
 contactNote?:string;
 paymentOutcome:NoShowPaymentOutcome;
 paymentNote?:string;
 inventoryOutcome:NoShowInventoryOutcome;
 inventoryNote?:string;
 reservationOutcome:NoShowReservationOutcome;
 resolutionNote:string;
};

export type NoShowCaseControl=NoShowSourceObservation&{
 detectedAt:string;
 lastObservedAt:string;
 contactOutcome:NoShowContactOutcome;
 contactNote?:string;
 paymentOutcome:NoShowPaymentOutcome;
 paymentNote?:string;
 inventoryOutcome:NoShowInventoryOutcome;
 inventoryNote?:string;
 reservationOutcome:NoShowReservationOutcome;
 resolutionNote?:string;
 resolutionSubmittedAt?:string;
 resolutionSubmittedBy?:string;
 resolutionAuditId?:string;
};

const clean=(value:string|null|undefined)=>value?.trim()||"";
const status=(value:string)=>clean(value).toLowerCase().replace(/\s+/g,"_");
const dateOnly=(value:string|null)=>value?.match(/^\d{4}-\d{2}-\d{2}/)?.[0]??null;
const cancelled=new Set(["cancelled","canceled"]);
const arrived=new Set(["checked_in","checked_out"]);

export function reservationNights(checkIn:string|null,checkOut:string|null){
 const start=dateOnly(checkIn),end=dateOnly(checkOut);if(!start||!end)return null;
 const from=Date.parse(`${start}T00:00:00Z`),to=Date.parse(`${end}T00:00:00Z`);if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from)return null;
 const nights=Math.round((to-from)/86_400_000);return nights>0?nights:null;
}

export function noShowPath(checkIn:string|null,checkOut:string|null):NoShowPath{
 const nights=reservationNights(checkIn,checkOut);return nights===null?"UNDETERMINED":nights===1?"ONE_NIGHT":"MULTI_NIGHT";
}

export function noShowSourceObservation(stay:CloudbedsStay,operatingDate:string,observedAt=new Date().toISOString()):NoShowSourceObservation|null{
 const current=status(stay.status);if(cancelled.has(current)||arrived.has(current))return null;
 const explicit=current==="no_show"||current==="no-show"||current==="noshow";
 const checkIn=dateOnly(stay.checkIn);if(!explicit&&(!checkIn||checkIn>=operatingDate))return null;
 const nights=reservationNights(stay.checkIn,stay.checkOut);
 return{reservationID:stay.reservationID,guestName:stay.guestName,detectionKind:explicit?"EXPLICIT_NO_SHOW":"OVERDUE_NON_ARRIVAL",path:nights===null?"UNDETERMINED":nights===1?"ONE_NIGHT":"MULTI_NIGHT",nights,checkIn:dateOnly(stay.checkIn),checkOut:dateOnly(stay.checkOut),sourceStatus:stay.status,operatingDate,observedAt};
}

export function newNoShowCaseControl(observation:NoShowSourceObservation):NoShowCaseControl{
 return{...observation,detectedAt:observation.observedAt,lastObservedAt:observation.observedAt,contactOutcome:"NOT_RECORDED",paymentOutcome:"NOT_RECORDED",inventoryOutcome:"NOT_RECORDED",reservationOutcome:"NOT_RECORDED"};
}

export function mergeNoShowSource(existing:NoShowCaseControl|undefined,observation:NoShowSourceObservation):NoShowCaseControl{
 if(!existing)return newNoShowCaseControl(observation);
 return{...existing,...observation,detectedAt:existing.detectedAt,lastObservedAt:observation.observedAt};
}

function note(value:string|undefined){return clean(value);}
export function assertNoShowResolution(control:NoShowCaseControl,input:NoShowResolutionInput){
 if(control.path==="UNDETERMINED"||control.nights===null)throw new Error("Reservation length is unavailable. Confirm Cloudbeds check-in/check-out dates before resolving the no-show.");
 if(input.contactOutcome==="NOT_RECORDED")throw new Error("Record the guest-contact outcome.");
 if((input.contactOutcome==="CONTACTED"||input.contactOutcome==="ATTEMPTED_NO_RESPONSE")&&note(input.contactNote).length<3)throw new Error("Contacted / attempted contact requires a concrete contact note.");
 if(input.paymentOutcome==="NOT_RECORDED")throw new Error("Record the payment outcome. House OS does not assume a charge.");
 if((input.paymentOutcome==="APPROVED_CHARGE_SUCCEEDED"||input.paymentOutcome==="APPROVED_CHARGE_FAILED")&&note(input.paymentNote).length<5)throw new Error("An approved charge attempt requires a concrete authorization/payment outcome note.");
 if(input.inventoryOutcome==="NOT_RECORDED")throw new Error("Record the inventory consequence explicitly.");
 if(input.reservationOutcome==="NOT_RECORDED")throw new Error("Record the truthful reservation outcome explicitly.");
 if(input.reservationOutcome==="OTHER_TRUTHFUL_STATUS"&&note(input.resolutionNote).length<5)throw new Error("Other reservation status requires a concrete resolution note.");
 if(note(input.resolutionNote).length<5)throw new Error("No-show resolution requires a concrete final note.");
}

export function applyNoShowResolution(control:NoShowCaseControl,input:NoShowResolutionInput,actor:string,at:string):NoShowCaseControl{
 assertNoShowResolution(control,input);
 return{...control,contactOutcome:input.contactOutcome,contactNote:note(input.contactNote)||undefined,paymentOutcome:input.paymentOutcome,paymentNote:note(input.paymentNote)||undefined,inventoryOutcome:input.inventoryOutcome,inventoryNote:note(input.inventoryNote)||undefined,reservationOutcome:input.reservationOutcome,resolutionNote:note(input.resolutionNote),resolutionSubmittedAt:at,resolutionSubmittedBy:actor};
}

export function noShowResolutionComplete(control:NoShowCaseControl){
 try{assertNoShowResolution(control,{contactOutcome:control.contactOutcome,contactNote:control.contactNote,paymentOutcome:control.paymentOutcome,paymentNote:control.paymentNote,inventoryOutcome:control.inventoryOutcome,inventoryNote:control.inventoryNote,reservationOutcome:control.reservationOutcome,resolutionNote:control.resolutionNote||""});return true}catch{return false}
}

export function noShowResolutionSummary(control:NoShowCaseControl){
 return`${control.path.replaceAll("_"," ")} · contact ${control.contactOutcome.replaceAll("_"," ")} · payment ${control.paymentOutcome.replaceAll("_"," ")} · inventory ${control.inventoryOutcome.replaceAll("_"," ")} · reservation ${control.reservationOutcome.replaceAll("_"," ")}${control.resolutionNote?` · ${control.resolutionNote}`:""}`;
}

export function noShowPathLabel(control:NoShowSourceObservation){return control.path==="UNDETERMINED"?"reservation length unavailable":control.path==="ONE_NIGHT"?"one-night booking":`${control.nights} nights`;}

export function noShowObservationDetail(control:NoShowSourceObservation){
 const pathLabel=noShowPathLabel(control);
 return control.detectionKind==="EXPLICIT_NO_SHOW"?`Cloudbeds explicitly reports this reservation as no-show · ${pathLabel}. Resolve guest contact, payment, inventory and truthful reservation outcomes under the published No-show Standard. House OS never charges or mutates the PMS automatically.`:`The Cloudbeds check-in date has passed and the recorded reservation status is not checked in, checked out or cancelled · ${pathLabel}. This is not proof of physical absence. Review arrival or extension history, then explicitly resolve guest contact, payment, inventory and reservation outcomes.`;
}
