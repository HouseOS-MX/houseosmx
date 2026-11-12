import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {operatingDateFor} from '@/domain/operating-day';
import {readCanonicalData} from './canonical-data';
import type {CloudbedsTodaySnapshot} from './cloudbeds';
const property=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
/** Existing Cleaning readers retain their scope. A verifier without that role
 * can read only the current canonical dated work, never arbitrary history or
 * generic writes. Reads do not refresh the PMS source or establish readiness. */
export async function canReadHousekeepingWork(profile:AccessProfile,date:string,at=new Date()){
 if(!hasPropertyAccess(profile,property))return false;
 if(hasPermission(profile,'HOUSEKEEPING_VIEW'))return true;
 if(!hasPermission(profile,'FRONT_DESK_VIEW')||!hasPermission(profile,'BED_READY_VERIFY')||!Number.isFinite(at.getTime()))return false;
 const calendar=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).format(at);
 if(date!==calendar&&date!==operatingDateFor(at))return false;
 try{const source=await readCanonicalData<CloudbedsTodaySnapshot>('pms-today',property);return source?.data.property.id===property&&source.data.date===date;}catch{return false;}
}
