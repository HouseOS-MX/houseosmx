import type {StoredUser} from "@/server/house-store";
import {userHasPermissionResolved} from "@/server/access-control";
import {getOverviewFinancialPulse} from "@/server/overview-financial-pulse";
import {readHostelworldReputation} from "@/server/hostelworld-reputation";
import {getRetainedControlQueue} from "@/server/control-engine";
import {mergeManagementAlertProjections,projectFinancialManagementAlerts,projectSecondaryManagementAlerts} from "@/domain/management-alerts";

export async function getSecondaryManagementAlerts(user:StoredUser){
  const permissions=await Promise.all([
    userHasPermissionResolved(user,"SYSTEM_AUDIT_VIEW"),
    userHasPermissionResolved(user,"OPERATIONAL_EXCEPTIONS_VIEW"),
  ]);
  const canAudit=permissions[0],canExceptions=permissions[1];
  const canOperational=canAudit||canExceptions;
  const [reputationResult,controlResult]=await Promise.allSettled([
    readHostelworldReputation(),
    canOperational?getRetainedControlQueue({forManagementAlerts:true}):Promise.resolve(null),
  ]),reputation=reputationResult.status==="fulfilled"?reputationResult.value:null,control=controlResult.status==="fulfilled"?controlResult.value:null;
  const projection=projectSecondaryManagementAlerts({
    asOf:new Date().toISOString(),
    reputation:{propertyId:reputation?.state.propertyId??"8335835769864192",freshness:reputation?.freshness??"UNAVAILABLE",observedDate:reputation?.latest?.observedDate??null,rating:reputation?.latest?.rating??null,reviewCount:reputation?.latest?.reviewCount??null},
    controls:control?.items??[],
    guestConduct:control?.guestConduct??[],
    visibility:{operational:canOperational},
  });
  if(reputationResult.status==="rejected"){const item=projection.conditions.find(row=>row.source==="HOSTELWORLD_REPUTATION");if(item)item.reason="Canonical reputation storage could not be read; no rating is inferred.";}
  if(canOperational&&controlResult.status==="rejected")projection.conditions.push({id:"requirements:projection-unavailable",source:"REQUIREMENT",label:"Operational alert projection unavailable",reason:"Retained Control Queue truth could not be read; no operating alert is inferred.",href:"/operations/automation",freshness:"UNAVAILABLE"},{id:"guest-conduct:projection-unavailable",source:"GUEST_CONDUCT",label:"Guest conduct alert projection unavailable",reason:"Canonical Guest Care truth could not be read; no conduct alert is inferred.",href:"/operations/guest-care",freshness:"UNAVAILABLE"});
  return{ok:true,...projection};
}

export async function getManagementAlerts(user:StoredUser){
  const permissions=await Promise.all([
    userHasPermissionResolved(user,"ROOM_REVENUE_VIEW"),
    userHasPermissionResolved(user,"FINANCIAL_HISTORY"),
    userHasPermissionResolved(user,"OWNER_FINANCIAL_PULSE"),
    userHasPermissionResolved(user,"BAR_VIEW"),
    userHasPermissionResolved(user,"BAR_PERFORMANCE_VIEW"),
    userHasPermissionResolved(user,"REPORT_FINANCE_VIEW"),
  ]),financial=await getOverviewFinancialPulse(user),secondary=await getSecondaryManagementAlerts(user),projection=mergeManagementAlertProjections(financial.asOf,[projectFinancialManagementAlerts({asOf:financial.asOf,bed:financial.bed,bar:financial.bar,weekly:financial.weeklyRevenuePerformance,discountReview:financial.discountReview,visibility:{bed:permissions.slice(0,3).some(Boolean),bar:permissions.slice(3).some(Boolean)}}),secondary]);
  return{ok:true,...projection};
}
