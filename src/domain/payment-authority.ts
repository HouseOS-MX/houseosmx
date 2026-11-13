import {hasPermission,type AccessProfile} from '@/config/access/permissions';
/** Existing granular capabilities and the legacy Money Control grant are local
 * to payment commands. ALL does not confer Owner exception or explicit budget delegation. */
export function paymentAuthority(profile:AccessProfile,isOwner=false){
 const control=hasPermission(profile,'MONEY_CONTROL');
 const approve=control||hasPermission(profile,'PAYMENT_REQUEST_APPROVE');
 const delegatedBudget=profile.permissions!=='ALL'&&profile.permissions.includes('PAYMENT_BUDGET_MANAGE');
 return {create:control||hasPermission(profile,'PAYMENT_REQUEST_CREATE'),classify:control||hasPermission(profile,'PAYMENT_REQUEST_EDIT'),approve,
  schedule:control||hasPermission(profile,'PAYMENT_RESOLUTION_RECORD'),pay:control||hasPermission(profile,'PAYMENT_RESOLUTION_RECORD'),evidence:control||hasPermission(profile,'PAYMENT_RESOLUTION_RECORD'),
  ownerException:isOwner&&approve,manageBudget:(isOwner||delegatedBudget)&&approve};
}
