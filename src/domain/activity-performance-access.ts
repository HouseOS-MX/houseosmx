import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';
import {BAR_REPORT_PROPERTY} from './bar-performance-access';

export function canReadActivityPerformance(profile:AccessProfile|null|undefined){
 return Boolean(profile && !profile.frontDeskOnly && hasPropertyAccess(profile,BAR_REPORT_PROPERTY) &&
  hasPermission(profile,'TOOLS_REPORTS') && hasPermission(profile,'REPORT_EVENT_VIEW') &&
  hasPermission(profile,'REPORT_FINANCE_VIEW'));
}

export function canReadActivityOutcomes(profile:AccessProfile|null|undefined){
 return Boolean(profile && !profile.frontDeskOnly && hasPropertyAccess(profile,BAR_REPORT_PROPERTY) &&
  hasPermission(profile,'TOOLS_REPORTS') && hasPermission(profile,'REPORT_EVENT_VIEW') &&
  hasPermission(profile,'EVENTS_VIEW'));
}
