import {hasPermission,hasPropertyAccess,type AccessProfile,type Permission} from '@/config/access/permissions';

export type ClearanceDomain='GUEST_SERVICE'|'MONEY'|'ROOM'|'BAR_INVENTORY'|'MAINTENANCE'|'EVENT'|'LODGING_INVENTORY'|'SAFETY'|'SECURITY'|'DAMAGE'|'LEGAL';
// No Owner/GM role-name override and no generic clearance permission. Domains
// without a defined existing authority cannot be cleared through this contract.
export const clearanceAuthority:Record<ClearanceDomain,Permission|null>={GUEST_SERVICE:'GUEST_CASE_CLOSE',MONEY:'MONEY_CONTROL',ROOM:'BED_READY_VERIFY',BAR_INVENTORY:'BAR_STOCK_ADJUST',MAINTENANCE:'MAINTENANCE_VERIFY',EVENT:'EVENT_CLOSE',LODGING_INVENTORY:'LODGING_INVENTORY_CLEARANCE',SAFETY:null,SECURITY:null,DAMAGE:null,LEGAL:null};
export type ClearanceResult='NO_CURRENT_OPERATIONAL_OBLIGATION'|'NO_CURRENT_LODGING_INVENTORY_OBLIGATION';
export const clearanceResult=(domain:ClearanceDomain):ClearanceResult=>domain==='LODGING_INVENTORY'?'NO_CURRENT_LODGING_INVENTORY_OBLIGATION':'NO_CURRENT_OPERATIONAL_OBLIGATION';
export type ClearanceContext={propertyId:string;sourceRef:string;requirementId:string|null;sourceFingerprint:string;terminal:boolean;activity:'ACTIVE'|'INACTIVE'|'UNKNOWN';activityEvidenceRef:string|null;missingVerification:'HISTORICAL_ONLY'|'CURRENT'|'UNKNOWN';standardProtection:'CURRENT'|'NOT_CURRENT'|'UNKNOWN';standardEvidenceRef:string|null;requiredDomains:ClearanceDomain[]};
/** Server-resolved current evidence only. Never accept this object from a POST. */
export type ClearanceEvidence={ref:string;version:string;propertyId:string;sourceRef:string;domain:ClearanceDomain;result:ClearanceResult;authoritative:boolean;current:boolean};
export type HistoricalClearanceAttestation={id:string;result:ClearanceResult;propertyId:string;sourceRef:string;requirementId:string|null;sourceFingerprint:string;domain:ClearanceDomain;actorId:string;capability:Permission;at:string;reason:string;evidence:ClearanceEvidence[];activityEvidenceRef:string;standardEvidenceRef:string};
export class ClearanceDenied extends Error{constructor(message:string,public status=409){super(message);}}
export function validateClearance(context:ClearanceContext,domain:ClearanceDomain,profile:AccessProfile,evidence:ClearanceEvidence[],reason:string){
 const capability=clearanceAuthority[domain];
 if(!capability||!hasPropertyAccess(profile,context.propertyId)||!hasPermission(profile,capability))throw new ClearanceDenied('Domain authority is required; generic clearance is not permitted.',403);
 if(!context.sourceRef||!context.sourceFingerprint||!context.requiredDomains.length||!context.requiredDomains.includes(domain))throw new ClearanceDenied('Canonical source and obligation scope are required.');
 if(!context.terminal||context.activity!=='INACTIVE'||!context.activityEvidenceRef||context.missingVerification!=='HISTORICAL_ONLY'||context.standardProtection!=='NOT_CURRENT'||!context.standardEvidenceRef)throw new ClearanceDenied('Current activity, historical-only verification and Standard protection must be established from canonical evidence.');
 if(reason.trim().length<10||reason.length>2000)throw new ClearanceDenied('A specific clearance reason is required.',400);
 if(!evidence.length||evidence.some(e=>!e.ref||!e.version||e.propertyId!==context.propertyId||e.sourceRef!==context.sourceRef||e.domain!==domain||e.result!==clearanceResult(domain)||!e.authoritative||!e.current))throw new ClearanceDenied('Current authoritative domain evidence is required. Missing evidence is not clearance.');
 return capability;
}
/** Derived display/queue eligibility, never a mutation of original status. */
export function historicalClearanceProjection(context:ClearanceContext,attestations:HistoricalClearanceAttestation[],currentEvidence:ClearanceEvidence[]){
 const domains=new Set<ClearanceDomain>();
 if(context.terminal&&context.activity==='INACTIVE'&&context.activityEvidenceRef&&context.missingVerification==='HISTORICAL_ONLY'&&context.standardProtection==='NOT_CURRENT'&&context.standardEvidenceRef){
  for(const a of attestations){
   if(a.result!==clearanceResult(a.domain)||a.propertyId!==context.propertyId||a.sourceRef!==context.sourceRef||a.requirementId!==context.requirementId||a.sourceFingerprint!==context.sourceFingerprint||a.activityEvidenceRef!==context.activityEvidenceRef||a.standardEvidenceRef!==context.standardEvidenceRef||!clearanceAuthority[a.domain]||a.capability!==clearanceAuthority[a.domain]||!a.evidence.length)continue;
   if(a.evidence.every(e=>currentEvidence.some(c=>c.ref===e.ref&&c.version===e.version&&c.propertyId===a.propertyId&&c.sourceRef===a.sourceRef&&c.domain===a.domain&&c.result===clearanceResult(a.domain)&&c.authoritative&&c.current)))domains.add(a.domain);
  }
 }
 const cleared=context.requiredDomains.length>0&&context.requiredDomains.every(d=>domains.has(d));
 return {cleared,missingDomains:context.requiredDomains.filter(d=>!domains.has(d)),label:cleared?'LEGACY · UNVERIFIED · CURRENT OBLIGATION CLEARED':null,excludeFromCurrentWork:cleared,excludeFromTimingConsequences:cleared};
}

