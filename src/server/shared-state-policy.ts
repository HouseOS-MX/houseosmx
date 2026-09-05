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
};
const writePolicy:Record<string,Permission[]>={...readPolicy,auditTrail:["OPERATIONS_VIEW","SHIFT_EXECUTION","GUEST_VIEW","EVENTS_VIEW","MONEY_CONTROL","SYSTEM_MEMORY","HOUSEKEEPING_VIEW"]};

const object=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{};
const canAny=(profile:AccessProfile,permissions:Permission[])=>permissions.some(permission=>hasPermission(profile,permission));

export function projectHouseState(value:unknown,profile:AccessProfile){
  if(profile.permissions==="ALL")return value;
  const source=object(value),projected:Record<string,unknown>={};
  for(const [key,permissions] of Object.entries(readPolicy))if(key in source&&canAny(profile,permissions))projected[key]=source[key];
  return projected;
}

export function mergeAuthorizedHouseState(currentValue:unknown,submittedValue:unknown,profile:AccessProfile){
  if(profile.permissions==="ALL")return{state:submittedValue,changedKeys:changedKeys(currentValue,submittedValue),deniedKeys:[] as string[]};
  const current=object(currentValue),submitted=object(submittedValue),next={...current};const accepted:string[]=[];const denied:string[]=[];
  for(const [key,value] of Object.entries(submitted)){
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

export function scopePermission(scope:string):Permission|null{
  if(scope==="tools")return"TOOLS";
  if(scope==="control")return"OPERATIONS_VIEW";
  if(scope==="access")return"USER_ADMIN";
  if(scope==="guest-moments")return"GUEST_MOMENTS_VIEW";
  if(scope.startsWith("housekeeping-"))return"HOUSEKEEPING_VIEW";
  return null;
}
