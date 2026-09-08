import {createHash} from 'node:crypto';
import {hasPermission,type AccessProfile} from '@/config/access/permissions';
import type {GuestCase,RuntimeState} from '@/domain/types';
import type {ToolsState} from '@/domain/tools';
import {isExecutablePublishedStandard,standardMatchesContext} from '@/domain/standard-execution';
import {ClearanceDenied,type ClearanceContext,type ClearanceEvidence} from '@/domain/historical-clearance';
import {getSharedDocument,type StoredUser} from '@/server/house-store';
import {listRequirements} from '@/server/binding-store';
import {getCloudbedsFrontDeskArrivalWindow} from '@/server/cloudbeds-front-desk-source';
import {readHistoricalClearances} from '@/server/historical-clearance-store';
import {recoveryVerificationPolicyDenial} from '@/server/recovery-checklist-verification';
export const clearanceProperty=process.env.CLOUDBEDS_PROPERTY_ID||'8335835769864192';
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');

/** Narrow first authoritative adapter: cancelled no-show reservation plus its
 * recorded inventory release. Absence from a list, no_show status, empty room
 * assignment and zero financial balance are deliberately NOT release evidence.
 * Unsupported source families remain explicit evidence gaps. */
export async function lodgingClearanceAssessment(sourceRef:string,user:StoredUser,profile:AccessProfile){
 const [houseDoc,toolsDoc,requirements,history]=await Promise.all([getSharedDocument('house'),getSharedDocument('tools'),listRequirements({propertyId:clearanceProperty,limit:1000}),readHistoricalClearances(clearanceProperty,sourceRef)]);
 const row=(houseDoc?.state as RuntimeState|undefined)?.guestCases?.find(x=>x.id===sourceRef);
 if(!row)throw new ClearanceDenied('Canonical guest source not found.',404);
 const tools=toolsDoc?.state as Partial<ToolsState>|undefined;
 const standards=(tools?.standards||[]).filter(s=>isExecutablePublishedStandard(s)&&s.execution.trigger==='GUEST_CASE'&&standardMatchesContext(s,{...row}));
 const linked=requirements.filter(r=>r.sourceRef===sourceRef);
 if(linked.length>1)throw new ClearanceDenied('Multiple governing Requirements require separate review.');
 const warnings:string[]=[];
 if(!hasPermission(profile,'LODGING_INVENTORY_CLEARANCE'))warnings.push('LODGING_INVENTORY_CLEARANCE is required to attest.');
 if(row.status!=='RESOLVED')warnings.push('Source is not terminal/resolved.');
 const supported=row.category==='No-show'&&Boolean(row.reservationID);
 if(!supported)warnings.push('This source family has no complete authoritative lodging-inventory evidence adapter yet. No clearance is inferred.');
 // Fetch only the existing bounded authoritative arrival window. Old sources
 // absent from it stay unresolved; do not invent a historical PMS response.
 const window=supported?await getCloudbedsFrontDeskArrivalWindow():null;
 const stay=window?.arrivals.find(s=>s.reservationID===row.reservationID);
 const inactive=Boolean(stay&&['cancelled','canceled'].includes(stay.status.toLowerCase()));
 if(!inactive)warnings.push('A current authoritative PMS cancellation is required; absence or no-show status is insufficient.');
 const control=row.noShow;
 const release=control?.inventoryOutcome==='RELEASED'&&Boolean(control.resolutionSubmittedBy)&&Boolean(control.resolutionSubmittedAt&&/^\d{4}-\d{2}-\d{2}T/.test(control.resolutionSubmittedAt)&&Number.isFinite(Date.parse(control.resolutionSubmittedAt)));
 if(!release)warnings.push('Canonical inventory release with actor and timestamp is missing.');
 if(row.blockedUnitIds?.length)warnings.push('Source retains blocked physical units; room obligations must remain protected.');
 // Preserve the same governing authority as recovery verification, including
 // dedicated MOD authority, functional leads and fail-closed unknown policies.
 const policies=[...standards.map(s=>({policy:s.execution!.verificationPolicy,ownerFunction:s.execution!.ownerFunction})),...linked.map(r=>({policy:r.policy.verificationPolicy,ownerFunction:r.ownerFunction}))];
 const strict=policies.some(p=>Boolean(recoveryVerificationPolicyDenial(p.policy,user.role,p.ownerFunction)));
 const independence=standards.some(s=>s.execution!.independentVerification)||linked.some(r=>r.policy.independentVerification);
 if(strict||independence)warnings.push('Governing Standard requires stricter or independent review; this adapter does not bypass it.');
 const sourceFingerprint=hash({row,standards,pms:stay?{id:stay.reservationID,status:stay.status,checkIn:stay.checkIn,checkOut:stay.checkOut}:null,requirements:linked.map(r=>({id:r.id,policy:r.policy,status:r.status}))});
 const pmsRef=`cloudbeds:reservation:${row.reservationID}:cancellation`;
 const standardRef=`standards:${hash(standards)}`;
 const context:ClearanceContext={propertyId:clearanceProperty,sourceRef,requirementId:linked[0]?.id||null,sourceFingerprint,terminal:row.status==='RESOLVED',activity:inactive?'INACTIVE':'UNKNOWN',activityEvidenceRef:inactive?pmsRef:null,missingVerification:inactive&&release?'HISTORICAL_ONLY':'UNKNOWN',standardProtection:strict||independence?'CURRENT':inactive&&release?'NOT_CURRENT':'UNKNOWN',standardEvidenceRef:standardRef,requiredDomains:['LODGING_INVENTORY','MONEY','GUEST_SERVICE']};
 const evidence:ClearanceEvidence[]=inactive&&release&&!row.blockedUnitIds?.length?[{ref:pmsRef,version:hash({reservationID:stay!.reservationID,status:stay!.status,checkIn:stay!.checkIn,checkOut:stay!.checkOut}),propertyId:clearanceProperty,sourceRef,domain:'LODGING_INVENTORY',result:'NO_CURRENT_LODGING_INVENTORY_OBLIGATION',authoritative:true,current:true},{ref:`house:guest-case:${sourceRef}:inventory-release`,version:hash(control),propertyId:clearanceProperty,sourceRef,domain:'LODGING_INVENTORY',result:'NO_CURRENT_LODGING_INVENTORY_OBLIGATION',authoritative:true,current:true}]:[];
 return{context,evidence,history,warnings,canAttest:warnings.length===0,original:{status:row.status,guestOutcome:row.guestOutcome||'UNKNOWN',rawCreation:row.time},message:'This attests lodging inventory only. Original missing verification, money, room, safety and other obligations remain unchanged.'};
}


