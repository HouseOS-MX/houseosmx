import {datedOperatingControlIdentity} from './dated-requirement-control-rollover';
import {HANDOVER_PROPERTY} from './handover-context';
import {validNationalityDate} from './nationality-history';
import type {Requirement} from './requirement';
import type {RequirementCurrentContext} from './requirement-current-demand';

/** Match the saved producer contract. Each capture evaluation supplies exactly
 * one SHA-256 source fingerprint; any extra evidence belongs in Handover. */
function profileMonitor(row:Requirement){
 const {policy}=row;
 if(row.propertyId!==HANDOVER_PROPERTY||row.source!=='SYSTEM'||row.subjectType!=='HOUSE'||
  row.subjectId!==row.sourceRef||row.ownerFunction!=='Front Desk'||policy.verificationPolicy!=='SYSTEM · CLOUDBEDS')return false;
 const dated=datedOperatingControlIdentity(row);
 if(dated){
  return validNationalityDate(dated.operatingDate)&&policy.source==='SOURCE_TRUTH'&&!policy.standardId&&policy.evidencePolicy?.length===0&&row.evidenceIds?.length===0;
 }
 const capture=row.sourceRef==='dob-capture-current'?'dob':row.sourceRef==='nationality-capture-current'?'nationality':null;
 if(!capture)return false;
 const country=capture==='nationality'&&policy.standardVersion===2;
 const evidence=country?'CLOUDBEDS_PMS_GUEST_COUNTRY_STATE':capture==='dob'?'CLOUDBEDS_PMS_GUEST_PROFILE_STATE':'CLOUDBEDS_PMS_GUEST_NATIONALITY_STATE';
 return policy.source==='PUBLISHED_STANDARD'&&policy.standardId===`std-frontdesk-${capture}-capture`&&(country||policy.standardVersion===1)&&
  policy.signalKey===`${capture}-capture-coverage`&&policy.evidencePolicy?.length===1&&policy.evidencePolicy[0]===evidence&&
  row.evidenceIds?.length===1&&/^[0-9a-f]{64}$/.test(row.evidenceIds[0]);
}

/** Presentation only. The canonical Requirements, guest details and reports
 * remain available to their usual readers. Keep rows if work evidence is missing. */
export function passiveProfileMonitor(row:Requirement,context:RequirementCurrentContext,acknowledged:boolean|undefined){
 if(!profileMonitor(row)||acknowledged!==false||!context.controls||!context.tasks)return false;
 if(row.status!=='OPEN'&&row.status!=='WAITING_DEPENDENCY')return false;
 if(row.priority!=='NORMAL'||row.assignedPersonId||row.deadline||row.verification||row.satisfiedAt||
  row.guestCaseId||row.roomId||row.eventId||row.maintenanceId||row.relatedRequirementIds?.length||
  row.policy.independentVerification!==false||row.policy.deadlinePolicy!=='NONE'||row.policy.escalationPolicy?.length!==0||
  row.policy.checklistId||row.policy.creationIssue||row.policy.deadlineIssue||context.controls[row.id])return false;
 return !context.tasks.some(task=>task.requirementId===row.id||task.sourceRef===row.id);
}
