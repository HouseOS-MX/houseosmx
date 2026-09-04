export type BirthdayContinuityGuest={
 reservationID:string;
 guestID:string|null;
 guestName:string;
 checkIn:string|null;
 checkOut:string|null;
 birthDate?:string|null;
 birthdayDate:string|null;
 birthdayInDays:number|null;
 birthdayToday?:boolean;
};

const dayMs=86_400_000;
const dateOnly=(value:string|null|undefined)=>value?.slice(0,10)||null;
const daysBetween=(from:string,to:string)=>Math.round((new Date(`${to}T00:00:00Z`).getTime()-new Date(`${from}T00:00:00Z`).getTime())/dayMs);

export const birthdayGuestKey=(guest:Pick<BirthdayContinuityGuest,"reservationID"|"guestID"|"guestName">)=>`${guest.reservationID}:${guest.guestID||guest.guestName}`;

export function birthdayHorizonEnd(date:string,days:number|null|undefined){
 const parsed=new Date(`${date}T00:00:00Z`);
 if(Number.isNaN(parsed.getTime()))return date;
 parsed.setUTCDate(parsed.getUTCDate()+Math.max(0,Number(days??7)-1));
 return parsed.toISOString().slice(0,10);
}

/**
 * Preserve a previously confirmed birthday when a newer enrichment pass is merely
 * incomplete. We only carry the prior fact forward when the same reservation is
 * still present, the fresh row has no DOB, and the confirmed birthday is still
 * inside both the current stay and the active birthday horizon.
 *
 * A fresh explicit DOB always wins: if current.birthDate is present and no birthday
 * is produced from it, the prior birthday is not restored.
 */
export function mergeBirthdayContinuity<T extends BirthdayContinuityGuest>(input:{
 liveBirthdays:T[];
 liveGuests:Array<BirthdayContinuityGuest>;
 priorBirthdays:T[];
 operatingDate:string;
 horizonEnd?:string|null;
}){
 const {liveBirthdays,liveGuests,priorBirthdays,operatingDate}=input;
 const horizonEnd=dateOnly(input.horizonEnd)||birthdayHorizonEnd(operatingDate,7);
 const merged=new Map<string,T>();
 for(const guest of liveBirthdays)merged.set(birthdayGuestKey(guest),guest);
 const currentGuests=new Map(liveGuests.map(guest=>[birthdayGuestKey(guest),guest] as const));

 for(const prior of priorBirthdays){
  const key=birthdayGuestKey(prior);
  if(merged.has(key))continue;
  const birthdayDate=dateOnly(prior.birthdayDate);
  const current=currentGuests.get(key);
  if(!birthdayDate||!current)continue;
  if(current.birthDate)continue;
  if(birthdayDate<operatingDate||birthdayDate>horizonEnd)continue;
  const checkIn=dateOnly(current.checkIn),checkOut=dateOnly(current.checkOut);
  if(!checkIn||checkIn>birthdayDate||Boolean(checkOut&&checkOut<birthdayDate))continue;

  merged.set(key,{
   ...prior,
   ...current,
   birthDate:prior.birthDate??null,
   birthdayDate,
   birthdayToday:birthdayDate===operatingDate,
   birthdayInDays:daysBetween(operatingDate,birthdayDate),
  } as T);
 }

 return[...merged.values()].sort((a,b)=>(a.birthdayDate||"").localeCompare(b.birthdayDate||"")||a.guestName.localeCompare(b.guestName));
}

export function mergeBirthdayPlanning<T>(input:{
 live?:Record<string,T>;
 prior?:Record<string,T>;
 birthdays:Array<Pick<BirthdayContinuityGuest,"reservationID"|"guestID"|"guestName">>;
}){
 const out:Record<string,T>={};
 for(const guest of input.birthdays){
  const key=birthdayGuestKey(guest);
  const value=input.live?.[key]??input.prior?.[key];
  if(value!==undefined)out[key]=value;
 }
 return out;
}
