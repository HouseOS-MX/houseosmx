import {retiredDeskRecord} from './automatic-desk-alerts';
import {activeRequirement,type Requirement} from './requirement';
import type {OperatingMode} from './operating-mode';
import type {GuestCase} from './types';
import {guestCareQueueTreatment} from './guest-care-queue';

/** Current authoritative demand can outlive its creation date. Source-backed
 * projections change visibility only, never chronology, verification or policy. */
export function currentRequirementProjection(input:Requirement[],mode:OperatingMode,date:string|null,currentCloudbedsRefs:ReadonlySet<string>|null,guestCases:GuestCase[]=[],currentBirthdayRefs:ReadonlySet<string>=new Set()){
 return input.filter(row=>{
  if(retiredDeskRecord(row)||!activeRequirement(row)||row.policy.creationIssue)return false;
  // Cloudbeds requirements are current-state projections in every operating
  // mode. A successfully read current queue resolves rows absent from it while
  // preserving their stored history. A null set means the source was unreadable.
  if(row.source==='CLOUDBEDS'&&currentCloudbedsRefs)return currentCloudbedsRefs.has(row.sourceRef);
  if(mode!=='DEVELOPMENT'||!date)return true;
  // Dated source snapshots require current source coverage, not a recent creation.
  // Exclusion is a projection only; it never clears or verifies the source.
  if(row.source==='CLOUDBEDS')return true;
  if(row.source==='SYSTEM'&&row.sourceRef.startsWith('guest-data-completeness:'))return row.sourceRef===`guest-data-completeness:${date}`;
  if(row.source==='GUEST'&&row.sourceRef.startsWith('birthday-preparation:'))return currentBirthdayRefs.has(row.sourceRef);
  if(row.source==='GUEST'&&row.subjectType==='GUEST_CASE'){
   const source=guestCases.find(item=>item.id===row.sourceRef||item.id===row.guestCaseId);
   return Boolean(source&&guestCareQueueTreatment(source,input.filter(item=>item.sourceRef===source.id||item.guestCaseId===source.id)).treatment==='ACTIVE');
  }
  // A governed, still-open canonical obligation does not expire at midnight or 07:00.
  // Unbound legacy records are not evidence of current work.
  return row.policy.source!=='LEGACY_UNBOUND';
 });
}
