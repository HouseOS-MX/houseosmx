import {humanAttributionOf,type HumanAttributed} from './human-attribution';
export type LateCheckoutControlRecord=HumanAttributed&{
  reservationID:string;
  guestName:string;
  checkoutMinute?:number;
  checkoutTime?:string;
  approvedBy?:string;
  approvedAt?:string;
  note?:string;
  contactAt?:string;
  contactBy?:string;
  contactNote?:string;
};

export type LateCheckoutRecord=LateCheckoutControlRecord&{
  checkoutMinute:number;
  checkoutTime:string;
  approvedBy:string;
  approvedAt:string;
};

export type LateCheckoutControlState=Record<string,LateCheckoutControlRecord>;
export type LateCheckoutState=Record<string,LateCheckoutRecord>;
export type LateCheckoutDisposition="ACTIVE"|"EXPIRED";

const object=(value:unknown):Record<string,unknown>|null=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
const text=(value:unknown)=>typeof value==="string"&&value.trim()?value.trim():null;

export function parseLateCheckoutMinute(value:unknown){
  if(typeof value==="number"&&Number.isInteger(value)&&value>=0&&value<1440)return value;
  if(typeof value!=="string")return null;
  const match=value.trim().match(/^(\d{1,2}):(\d{2})$/);if(!match)return null;
  const hour=Number(match[1]),minute=Number(match[2]);
  if(hour<0||hour>23||minute<0||minute>59)return null;
  return hour*60+minute;
}

export function formatLateCheckoutMinute(value:number){
  const safe=Math.max(0,Math.min(1439,Math.trunc(value)));
  return `${String(Math.floor(safe/60)).padStart(2,"0")}:${String(safe%60).padStart(2,"0")}`;
}

export function normalizeLateCheckoutControlRecord(value:unknown,reservationID?:string):LateCheckoutControlRecord|null{
  const row=object(value);if(!row)return null;
  const id=text(row.reservationID)||reservationID||null,guestName=text(row.guestName);
  if(!id||!guestName)return null;
  const checkoutMinute=parseLateCheckoutMinute(row.checkoutMinute)??parseLateCheckoutMinute(row.checkoutTime);
  return{
    ...humanAttributionOf(row),
    reservationID:id,
    guestName,
    checkoutMinute:checkoutMinute??undefined,
    checkoutTime:checkoutMinute===null?undefined:formatLateCheckoutMinute(checkoutMinute),
    approvedBy:text(row.approvedBy)||undefined,
    approvedAt:text(row.approvedAt)||undefined,
    note:text(row.note)||undefined,
    contactAt:text(row.contactAt)||undefined,
    contactBy:text(row.contactBy)||undefined,
    contactNote:text(row.contactNote)||undefined,
  };
}

export function normalizeLateCheckoutControlState(value:unknown):LateCheckoutControlState{
  const source=object(value);if(!source)return{};
  const out:LateCheckoutControlState={};
  for(const [reservationID,candidate] of Object.entries(source)){
    const record=normalizeLateCheckoutControlRecord(candidate,reservationID);
    if(record)out[reservationID]=record;
  }
  return out;
}

export function normalizeLateCheckoutRecord(value:unknown,reservationID?:string):LateCheckoutRecord|null{
  const control=normalizeLateCheckoutControlRecord(value,reservationID);if(!control)return null;
  const approvedBy=control.approvedBy,approvedAt=control.approvedAt,checkoutMinute=control.checkoutMinute,checkoutTime=control.checkoutTime;
  if(!approvedBy||!approvedAt||checkoutMinute===undefined||!checkoutTime||!Number.isFinite(Date.parse(approvedAt)))return null;
  return{...control,checkoutMinute,checkoutTime,approvedBy,approvedAt};
}

export function normalizeLateCheckoutState(value:unknown):LateCheckoutState{
  const controls=normalizeLateCheckoutControlState(value),out:LateCheckoutState={};
  for(const [reservationID,candidate] of Object.entries(controls)){
    const record=normalizeLateCheckoutRecord(candidate,reservationID);
    if(record)out[reservationID]=record;
  }
  return out;
}

export function lateCheckoutForReservation(value:unknown,reservationID:string){return normalizeLateCheckoutState(value)[reservationID]??null;}
export function lateCheckoutDisposition(record:LateCheckoutRecord,nowMinute:number):LateCheckoutDisposition{return nowMinute<record.checkoutMinute?"ACTIVE":"EXPIRED";}
export function lateCheckoutScope(date:string){return `frontdesk-late-checkout-${date}`;}

export function mexicoCityClock(){
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
  const hour=Number(parts.find(part=>part.type==="hour")?.value||0),minute=Number(parts.find(part=>part.type==="minute")?.value||0);
  return{minute:hour*60+minute,time:formatLateCheckoutMinute(hour*60+minute)};
}
