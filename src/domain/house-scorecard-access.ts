import {hasPermission,type AccessProfile} from '@/config/access/permissions';
import {canReadBarPerformance} from './bar-performance-access';

export function canReadHouseScorecard(profile:AccessProfile|null){
  return Boolean(profile && canReadBarPerformance(profile) &&
    hasPermission(profile,'OWNER_FINANCIAL_PULSE') && hasPermission(profile,'HOUSE_OVERVIEW_VIEW') &&
    hasPermission(profile,'GUEST_CASE_VIEW'));
}
