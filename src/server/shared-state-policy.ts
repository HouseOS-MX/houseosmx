import {operationalHouseState} from "@/domain/house-transport";
import {isProgrammingScope} from "@/domain/frontdesk-programming";
import {hasPermission,type AccessProfile,type Permission} from "@/config/access/permissions";

import {projectPayments} from '@/domain/money-data-access';
import {cleaningObstructionViews} from '@/domain/cleaning-obstruction';
import {projectAssignedTasks} from '@/server/assigned-task-access';
import type {PaymentRecord} from '@/domain/types';
const readPolicy:Record<string,Permission[]>={
  operatingDate:["OPERATIONS_VIEW","SHIFT_EXECUTION"],
  publishedRoster:["OPERATIONS_VIEW","SHIFT_EXECUTION"],
  rooms:["OPERATIONS_VIEW","HOUSEKEEPING_VIEW","ROOM_STATE_CHANGE"],
  roomControls:["OPERATIONS_VIEW","HOUSEKEEPING_VIEW","ROOM_STATE_CHANGE"],
  eventControls:["EVENTS_VIEW"],
  exceptions:["OPERATIONS_VIEW","SHIFT_EXECUTION"],
  tasks:["SHIFT_EXECUTION"],
  eventItems:["EVENTS_VIEW"],
  eventPreflight:["EVENTS_VIEW"],
  cashRequests:["MONEY_CONTROL"],
  cashSources:["MONEY_CONTROL"],
  payments:["MONEY_CONTROL","PAYMENT_REQUEST_CREATE","PAYMENT_REQUEST_EDIT","PAYMENT_REQUEST_APPROVE","PAYMENT_REQUEST_REJECT","PAYMENT_RESOLUTION_RECORD"],
  paymentBudgets:["MONEY_CONTROL","PAYMENT_REQUEST_EDIT","PAYMENT_REQUEST_APPROVE","PAYMENT_RESOLUTION_RECORD"],
  guestCases:["GUEST_VIEW"],
  auditTrail:["SYSTEM_MEMORY"],
  handovers:["SHIFT_EXECUTION"],
  standardAudits:["SYSTEM_MEMORY"],
  developmentTaskArchive:["SYSTEM_MEMORY"],
};
const writePolicy:Record<string,Permission[]>={
  ...readPolicy,
  rooms:["ROOM_STATE_CHANGE"],
  roomControls:["ROOM_STATE_CHANGE"],
  cashRequests:["MONEY_CONTROL"],
  cashSources:["MONEY_CONTROL"],
  payments:[],
  paymentBudgets:[],
  auditTrail:["OPERATIONS_VIEW","SHIFT_EXECUTION","GUEST_VIEW","EVENTS_VIEW","MONEY_CONTROL","SYSTEM_MEMORY","HOUSEKEEPING_VIEW"],
  // Guest recovery transitions are server-owned through /api/guest-care so a
  // client cannot equate an operational fix, a failed follow-up, or a copied
  // browser state with verified guest recovery.
  guestCases:[],
  // Decision 60 archive is server-owned history. Clients may read it with
  // SYSTEM_MEMORY but may not rewrite or delete it through the generic House state API.
  developmentTaskArchive:[],
};

// Inventory uses property-scoped actions with independent edit/publish checks.
const fixedSharedScopes=new Set(["house","tools","control","access","guest-moments"]);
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
  return isProgrammingScope(scope)||fixedSharedScopes.has(scope)||housekeepingScope.test(scope)||frontDeskLateCheckoutScope.test(scope);
}

export function projectHouseState(value:unknown,profile:AccessProfile,actor?:{id:string;personId?:string|null}){
  const obstructionProjection=Array.isArray(object(value).guestCases)&&canAny(profile,['HOUSEKEEPING_VIEW','FRONT_DESK_VIEW'])?{cleaningObstructions:cleaningObstructionViews((object(value).guestCases||[]) as import('@/domain/types').GuestCase[])}:{};
  if(profile.permissions==="ALL")return {...object(operationalHouseState(value)),...obstructionProjection};
  const source=object(value),projected:Record<string,unknown>={};
  for(const [key,permissions] of Object.entries(readPolicy))if(key!=="developmentTaskArchive"&&key in source&&canAny(profile,permissions))projected[key]=source[key];
  if(Array.isArray(projected.tasks))projected.tasks=projectAssignedTasks(projected.tasks,profile,actor?.personId);
  if(Array.isArray(projected.payments))projected.payments=projectPayments(projected.payments as PaymentRecord[],profile,actor?.id);
  return {...projected,...obstructionProjection};
}

/** Fetch only inputs to the existing authorized House projection. */
export function houseReadFields(profile:AccessProfile):string[]|null{
 if(profile.permissions==='ALL')return null;
 const fields=Object.entries(readPolicy).filter(([key,permissions])=>key!=='developmentTaskArchive'&&canAny(profile,permissions)).map(([key])=>key);
 if(canAny(profile,['HOUSEKEEPING_VIEW','FRONT_DESK_VIEW'])&&!fields.includes('guestCases'))fields.push('guestCases');
 return [...new Set(['operatingDate',...fields])];
}

/** Client snapshots must not resubmit display defaults for fields they cannot write.
 * Server authorization still validates every submitted field independently. */
export function prepareHouseStateForWrite(value:unknown,profile:AccessProfile,previous?:unknown){
  if(profile.permissions==="ALL"){const {payments:_,guestCases:__,paymentBudgets:___,developmentTaskArchive:____,cleaningObstructions:_____,...rest}=object(value);return rest;}
  const source=object(value),submitted:Record<string,unknown>={};
  for(const [key,permissions] of Object.entries(writePolicy))if(key in source&&canAny(profile,permissions)&&(previous===undefined||JSON.stringify(source[key])!==JSON.stringify(object(previous)[key])))submitted[key]=source[key];
  return submitted;
}

export function mergeAuthorizedHouseState(currentValue:unknown,submittedValue:unknown,profile:AccessProfile){
  if(profile.permissions==="ALL"&&"guestCases" in object(submittedValue)&&JSON.stringify(object(submittedValue).guestCases)!==JSON.stringify(object(currentValue).guestCases))return{state:object(currentValue),changedKeys:[],deniedKeys:["guestCases"]};
  if(profile.permissions==="ALL")return{state:{...object(operationalHouseState(submittedValue)),...("developmentTaskArchive" in object(currentValue)?{developmentTaskArchive:object(currentValue).developmentTaskArchive}:{}),...("guestCases" in object(currentValue)?{guestCases:object(currentValue).guestCases}:{}),...("payments" in object(currentValue)?{payments:object(currentValue).payments}:{}),...("paymentBudgets" in object(currentValue)?{paymentBudgets:object(currentValue).paymentBudgets}:{})},changedKeys:changedKeys(operationalHouseState(currentValue),operationalHouseState(submittedValue)),deniedKeys:[] as string[]};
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

export function scopePermission(scope:string,mode:"READ"|"WRITE"="READ"):Permission|null{
  if(isProgrammingScope(scope))return mode==="WRITE"?"SHIFT_EXECUTION":"EVENTS_VIEW";
  if(scope==="tools")return"TOOLS";
  if(scope==="control")return"OPERATIONS_VIEW";
  if(scope==="access")return"USER_ADMIN";
  if(scope==="bar-inventory-standard")return mode==="WRITE"?"BAR_STANDARDS_EDIT":"BAR_STOCK_VIEW";
  if(scope==="guest-moments")return"GUEST_MOMENTS_VIEW";
  if(housekeepingScope.test(scope))return"HOUSEKEEPING_VIEW";
  if(frontDeskLateCheckoutScope.test(scope))return mode==="WRITE"?"LATE_CHECKOUT_APPROVE":"DEPARTURES_VIEW";
  return null;
}
