import {hasPermission,type AccessProfile} from '@/config/access/permissions';
import {canReadHouseScorecard} from './house-scorecard-access';

export function canReadOwnerEom(role:string|undefined,profile:AccessProfile|null){
  return !!profile && role==='Owner' && !profile.frontDeskOnly && canReadHouseScorecard(profile)
    && hasPermission(profile,'MONEY_CONTROL') && hasPermission(profile,'EVENTS_VIEW')
    && hasPermission(profile,'OWNER_FINANCIAL_HEALTH') && hasPermission(profile,'REPORT_MAINTENANCE_VIEW')
    && hasPermission(profile,'REPORT_HOUSEKEEPING_VIEW');
}
