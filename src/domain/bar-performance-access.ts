import type {Permission,AccessProfile} from '@/config/access/permissions';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';

export const BAR_REPORT_PROPERTY='8335835769864192';
// Keep this small predicate separate from report calculations: navigation on
// unrelated screens must not download the report's calculation module.
export const BAR_REPORT_PERMISSIONS:readonly Permission[]=['TOOLS_REPORTS','REPORT_FINANCE_VIEW','REPORT_GUEST_VIEW','REPORT_OPERATIONS_VIEW','REPORT_EVENT_VIEW'];
export const canReadBarPerformance=(profile:AccessProfile|null)=>Boolean(profile&&hasPropertyAccess(profile,BAR_REPORT_PROPERTY)&&BAR_REPORT_PERMISSIONS.every(p=>hasPermission(profile,p)));
