import type {StoredUser} from '@/server/house-store';
import {getSharedDocumentsRaw,storageMode} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {getCloudbedsTodaySnapshot} from '@/server/cloudbeds';
import {reconcileCloudbedsTodaySnapshot} from '@/server/cloudbeds-departures';
import {buildCloudbedsOperationsQueue} from '@/server/cloudbeds-operations';
import {reconcileRoomMoveLedger,roomMovesForOperatingDate} from '@/domain/room-move';
import {identityAuditFields} from '@/server/identity-audit';
import {readC503OriginalRequirementRow,commitC503OriginalRequirement} from '@/server/binding-store';
import {C503,c503ReconciliationEvidence} from '@/domain/c503-reconciliation';

export async function authorizeC503Correction(user:StoredUser){
 const profile=await resolvedAccessProfileForUser(user);
 if(!user.active||user.role!=='Owner'||!profile||!hasPropertyAccess(profile,C503.propertyId)||!hasPermission(profile,'SYSTEM_CONFIG_EDIT')||!hasPermission(profile,'SYSTEM_AUDIT_VIEW'))throw new Error('Only an active Owner with property, configuration and audit authority may request this fixed correction.');
}
export async function reconcileC503OriginalRequirement(user:StoredUser,reason:string){
 await authorizeC503Correction(user);
 if(process.env.HOUSEOS_C503_RECONCILIATION_ENABLED!=='true')throw new Error('C503 correction is disabled pending separate Control release and execution approval.');
 if(storageMode()!=='supabase')throw new Error('C503 requires the reviewed managed transaction; no local persistence fallback.');
 if(typeof reason!=='string'||reason.trim().length<20||reason.length>2000)throw new Error('A specific correction reason of 20–2000 characters is required.');
 const [documents,row,actor]=await Promise.all([getSharedDocumentsRaw([...C503.scopes]),readC503OriginalRequirementRow(),identityAuditFields(user)]);
 if(!row)throw new Error('Original Requirement is unavailable.');
 // Read-only provider refresh, with no canonical cache, room-move or work save.
 const snapshot=reconcileCloudbedsTodaySnapshot(await getCloudbedsTodaySnapshot());
 const ledger=reconcileRoomMoveLedger(documents.get('cloudbeds-room-move-ledger-v1')?.state,snapshot);
 const queue={...buildCloudbedsOperationsQueue(snapshot,{lateCheckoutState:documents.get(`frontdesk-late-checkout-${C503.date}`)?.state,roomMoves:roomMovesForOperatingDate(ledger,snapshot.date)}),sourceFreshness:'LIVE'};
 await authorizeC503Correction(user);
 const evidence=c503ReconciliationEvidence({row,queue,documents,at:new Date()});
 // Cloudbeds and other writers are not locked. Freshness and revision assertions
 // reduce, but cannot erase, the external-source race.
 return commitC503OriginalRequirement({expected:row,actor,reason:reason.trim(),evidence});
}
