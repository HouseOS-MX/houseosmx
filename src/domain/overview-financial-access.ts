import {hasPermission,hasPropertyAccess,type AccessProfile} from '@/config/access/permissions';

/** Mirrors the existing server read gates; never grants a capability or changes role defaults. */
export function overviewFinancialAccess(profile:AccessProfile|null,propertyId='8335835769864192'){
 const has=(...permissions:Parameters<typeof hasPermission>[1][])=>Boolean(profile&&hasPropertyAccess(profile,propertyId)&&permissions.some(p=>hasPermission(profile,p)));
 const finance=has('OWNER_FINANCIAL_PULSE'),management=has('OWNER_FINANCIAL_HEALTH'),closedBar=has('BAR_SALES_VIEW'),liveBar=has('BAR_VIEW');
 const bed=has('ROOM_REVENUE_VIEW','FINANCIAL_HISTORY','OWNER_FINANCIAL_PULSE'),bar=has('BAR_VIEW','BAR_PERFORMANCE_VIEW','REPORT_FINANCE_VIEW');
 return{finance,management,closedBar,liveBar,bed,bar,any:finance||management||closedBar||liveBar||bed||bar};
}
