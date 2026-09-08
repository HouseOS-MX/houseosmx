import type {Requirement} from './requirement';
import type {OperatingMode} from './operating-mode';
import {operatingDateFor} from './operating-day';

/** Current authoritative demand can outlive its creation date. This changes only
 * DEVELOPMENT visibility, never chronology, verification or operating policy. */
export function currentRequirementProjection(input:Requirement[],mode:OperatingMode,date:string|null,currentCloudbedsRefs:ReadonlySet<string>){
 return input.filter(row=>{
  if(row.policy.creationIssue)return false;
  if(mode!=='DEVELOPMENT'||!date)return true;
  if(row.source==='CLOUDBEDS'&&currentCloudbedsRefs.has(row.sourceRef))return true;
  const created=Date.parse(row.createdAt);
  return Number.isFinite(created)&&operatingDateFor(new Date(created))===date;
 });
}
