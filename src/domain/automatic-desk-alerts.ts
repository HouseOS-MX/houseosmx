import {noShowObservationDetail,noShowPathLabel} from "./front-desk-no-show";
import {noShowCurrentObligation} from "./no-show-current";
import type {GuestCase} from "./types";
import type {Requirement} from "./requirement";

export const routineArrivalOrDeparture = (sourceRef:string) =>
  /^(arrival-ready-|departure-reconcile-)/.test(sourceRef);

export function retiredDeskAlert(row:Pick<Requirement,"source"|"sourceRef"|"policy">){
  if(row.source==="CLOUDBEDS")return routineArrivalOrDeparture(row.sourceRef)||row.sourceRef.startsWith("capacity:");
  if(row.source!=="GUEST"||row.policy.guestOperationalHandoff)return false;
  if(row.policy.standardId)return ["std-frontdesk-late-checkout","std-frontdesk-noshow"].includes(row.policy.standardId);
  return /^FD-AUTO-(NOSHOW|LATE)-/.test(row.sourceRef);
}

export function retiredDeskCase(row:GuestCase){
  if(row.immediateAction!==`AUTO_DETECTED · ${row.category}`||row.operationalHandoff)return false;
  if(row.status!=="RESOLVED"){
    if(noShowCurrentObligation(row)||row.followUpNote||row.operationalOutcomeNote||row.lifecycleHistory?.length)return false;
    if(row.category==="Late checkout"&&row.detail!=="Cloudbeds shows the scheduled departure still checked in after the effective checkout time. Confirm extension/override truth, contact the guest, and protect physical turnover before release.")return false;
    const stay=row.noShow;
    if(stay&&row.detail!==noShowObservationDetail(stay)&&row.detail!==`The Cloudbeds check-in date has passed and the guest is not checked in, checked out or cancelled · ${noShowPathLabel(stay)}. Confirm the non-arrival, then explicitly resolve guest contact, payment, inventory and reservation outcomes.`)return false;
    if(stay&&(stay.contactOutcome!=="NOT_RECORDED"||stay.paymentOutcome!=="NOT_RECORDED"||stay.inventoryOutcome!=="NOT_RECORDED"||stay.reservationOutcome!=="NOT_RECORDED"||stay.resolutionNote))return false;
  }
  return row.id.startsWith("FD-AUTO-NOSHOW-")&&row.category==="No-show"
    ||row.id.startsWith("FD-AUTO-LATE-")&&row.category==="Late checkout";
}

/** Staff queues omit retired alerts across all service dates. Canonical history is retained. */
export function retiredDeskRecord(row:Pick<Requirement,"source"|"sourceRef"|"policy">){
  return retiredDeskAlert(row)&&(row.source==="CLOUDBEDS"||/^FD-AUTO-(NOSHOW|LATE)-/.test(row.sourceRef));
}
