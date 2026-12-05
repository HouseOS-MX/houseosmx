import type {Requirement} from "./requirement";

export const routineArrivalOrDeparture = (sourceRef:string) =>
  /^(arrival-ready-|departure-reconcile-)/.test(sourceRef);

export function retiredDeskAlert(row:Pick<Requirement,"source"|"sourceRef"|"policy">){
  if(row.source==="CLOUDBEDS")return routineArrivalOrDeparture(row.sourceRef)||row.sourceRef.startsWith("capacity:");
  if(row.source!=="GUEST"||row.policy.guestOperationalHandoff)return false;
  if(row.policy.standardId)return ["std-frontdesk-late-checkout","std-frontdesk-noshow"].includes(row.policy.standardId);
  return /^FD-AUTO-(NOSHOW|LATE)-/.test(row.sourceRef);
}
