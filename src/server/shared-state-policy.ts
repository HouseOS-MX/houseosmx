import {moneyWriteAllowed} from "@/server/money-write-policy";
import {frontDeskProgrammingScope} from "@/domain/frontdesk-programming";
import {serverOwnedHouseFields} from "@/server/shared-write-boundary";
import {hasPermission,type AccessProfile,type Permission} from "@/config/access/permissions";

const readPolicy:Record<string,Permission[]>={
  operatingDate:["OPERATIONS_VIEW","SHIFT_EXECUTION"],
  publishedRoster:["OPERATIONS_VIEW","SHIFT_EXECUTION"],
  rooms:["OPERATIONS_VIEW","HOUSEKEEPING_VIEW"],
  roomControls:["OPERATIONS_VIEW","HOUSEKEEPING_VIEW"],
  eventControls:["EVENTS_VIEW"],
  exceptions:["OPERATIONS_VIEW","SHIFT_EXECUTION"],
  tasks:["SHIFT_EXECUTION"],
  eventItems:["EVENTS_VIEW"],
  eventPreflight:["EVENTS_VIEW"],
  cashRequests:["MONEY_CONTROL"],
  cashSources:["MONEY_CONTROL"],
  payments:["MONEY_CONTROL"],
  guestCases:["GUEST_VIEW"],
  auditTrail:["SYSTEM_MEMORY"],
  handovers:["SHIFT_EXECUTION"],
  standardAudits:["SYSTEM_MEMORY"],
  developmentTaskArchive:["SYSTEM_MEMORY"],
};
const writePolicy:Record<string,Permission[]>={
  operatingDate:["SYSTEM_CONFIG_EDIT"],publishedRoster:["SCHEDULE_PUBLISH"],
  rooms:["ROOM_STATE_CHANGE"],roomControls:["ROOM_STATE_CHANGE"],eventControls:["EVENT_READINESS_CHANGE"],
  exceptions:["RESPONSIBLE_PERSON_SET"],tasks:[],eventItems:["EVENT_READINESS_CHANGE"],eventPreflight:["EVENT_READINESS_CHANGE"],
  cashRequests:["PAYMENT_RESOLUTION_RECORD"],cashSources:["PAYMENT_RESOLUTION_RECORD"],payments:["PAYMENT_REQUEST_APPROVE"],
  handovers:[],standardAudits:["STANDARD_APPROVE"],
  auditTrail:[],
  // Guest recovery transitions are server-owned through /api/guest-care so a
  // client cannot equate an operational fix, a failed follow-up, or a copied
  // browser state with verified guest recovery.
  guestCases:[],
  // Decision 60 archive is server-owned history. Clients may read it with
  // SYSTEM_MEMORY but may not rewrite or delete it through the generic House state API.
  developmentTaskArchive:[],
};

const fixedSharedScopes=new Set(["house","tools","control","access","bar-inventory-standard","guest-moments"]);
const housekeepingScope=/^housekeeping-\d{4}-\d{2}-\d{2}$/;
const frontDeskLateCheckoutScope=/^frontdesk-late-checkout-\d{4}-\d{2}-\d{2}$/;

const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const canAny=(profile:AccessProfile,permissions:Permission[])=>permissions.some(permission=>hasPermission(profile,permission));

/**
 * Canonical registry for generic /api/shared scopes. Keep validity and
 * permission routing together so a client hook cannot be accepted locally but
 * rejected by the server because two registries drift apart.
 */
export function isAllowedSharedScope(scope:string){
  return fixedSharedScopes.has(scope)||housekeepingScope.test(scope)||frontDeskLateCheckoutScope.test(scope)||frontDeskProgrammingScope.test(scope);
}

export function canReadHousekeepingWork(scope:string,profile:AccessProfile){
 return housekeepingScope.test(scope)&&canAny(profile,["HOUSEKEEPING_VIEW","TURNOVER_VIEW","BED_READY_VERIFY","BED_READY_REJECT","INSPECTION_QUEUE_VIEW"]);
}

export function projectHouseState(value:unknown,profile:AccessProfile){
  if(profile.permissions==="ALL")return value;
  const source=object(value),projected:Record<string,unknown>={};
  for(const [key,permissions] of Object.entries(readPolicy))if(key in source&&canAny(profile,permissions))projected[key]=source[key];
  return projected;
}

export function mergeAuthorizedHouseState(currentValue:unknown,submittedValue:unknown,profile:AccessProfile){
  const current=object(currentValue),submitted=object(submittedValue),next={...current};const accepted:string[]=[];const denied:string[]=[];
  for(const [key,value] of Object.entries(submitted)){
    if(serverOwnedHouseFields.has(key)){if(JSON.stringify(current[key]??[])!==JSON.stringify(value??[]))denied.push(key);continue;}
    if(key==="payments"||key==="cashRequests"){if(moneyWriteAllowed(key,current[key],value,profile)){next[key]=value;if(JSON.stringify(current[key])!==JSON.stringify(value))accepted.push(key);}else if(JSON.stringify(current[key])!==JSON.stringify(value))denied.push(key);continue;}
    const permissions=writePolicy[key];
    if(!permissions){if(JSON.stringify(current[key])!==JSON.stringify(value))denied.push(key);continue;}
    if(canAny(profile,permissions)){if(JSON.stringify(current[key])!==JSON.stringify(value)){next[key]=value;accepted.push(key);}}
    else if(JSON.stringify(current[key])!==JSON.stringify(value))denied.push(key);
  }
  return{state:next,changedKeys:accepted.sort(),deniedKeys:denied.sort()};
}

export function changedKeys(before:unknown,after:unknown){
  const a=object(before),b=object(after),keys=new Set([...Object.keys(a),...Object.keys(b)]);return [...keys].filter(key=>JSON.stringify(a[key])!==JSON.stringify(b[key])).sort();
}

export function scopePermission(scope:string,mode:"READ"|"WRITE"="READ"):Permission|null{
  if(scope==="tools")return"TOOLS";
  if(scope==="control")return"OPERATIONS_VIEW";
  if(scope==="access")return mode==="READ"?"USER_VIEW":"USER_PERMISSION_CHANGE";
  if(scope==="bar-inventory-standard")return mode==="WRITE"?"BAR_STANDARDS_EDIT":"BAR_STOCK_VIEW";
  if(scope==="guest-moments")return"GUEST_MOMENTS_VIEW";
  if(housekeepingScope.test(scope))return"HOUSEKEEPING_VIEW";
  if(frontDeskLateCheckoutScope.test(scope))return mode==="WRITE"?"LATE_CHECKOUT_APPROVE":"DEPARTURES_VIEW";
  if(frontDeskProgrammingScope.test(scope))return mode==="WRITE"?"EVENT_CHECKLIST_EXECUTE":"EVENTS_VIEW";
  return null;
}
