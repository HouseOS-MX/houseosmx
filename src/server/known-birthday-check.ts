import {readSharedDocumentFieldsMany} from './house-store';
import {birthdayDateWithinStay,type GuestSignal} from './cloudbeds-guest-intelligence';
import {dobGuestKey,enrichCloudbedsGuestDobs} from './cloudbeds-dob';
import type {BirthdaySlice,DobSlice} from './cloudbeds-dob-snapshot';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {terminalBirthdayStay} from '@/domain/booked-birthdays';

const field='data.guests.upcomingBirthdays';
const link=(g:GuestSignal)=>JSON.stringify([g.reservationID,g.guestID]);
const fields=['version','date','generatedAt','data.today.property.id','data.guests.date',field];

// The published Brief already completed a separate Cloudbeds profile pass.
// A matching reservation still has to exist in the current horizon.
export async function publishedBirthdaySource(date:string,property:string){
 const scope='published-daily-house-brief:'+date;
 const doc=(await readSharedDocumentFieldsMany([scope],fields)).get(scope);
 const s=doc?.state as Record<string,unknown>|undefined,at=s?.generatedAt;
 if(s?.version!==1||s.date!==date||s['data.today.property.id']!==property||s['data.guests.date']!==date||
    typeof at!=='string'||!Number.isFinite(Date.parse(at))||Date.parse(at)>Date.now()||birthdayCalendarDate(at)!==date||
    !Array.isArray(s[field]))return null;
 return {at,rows:s[field] as GuestSignal[]};
}

// Run after the current roster, within the same Cloudbeds request budget.
// Keep stale positives on their own observation clock. Never change attendance,
// today's verified check, or the completeness of the full horizon.
export async function checkKnownBirthdays(date:string,end:string,source:BirthdaySlice,roster:DobSlice,
 brief:Awaited<ReturnType<typeof publishedBirthdaySource>>){
 const saved=new Map<string,GuestSignal>();
 for(const g of brief?.rows??[]){
  if(!g?.guestID||!g.reservationID||typeof g.checkIn!=='string'||typeof g.checkOut!=='string'||typeof g.birthDate!=='string'||typeof g.status!=='string'||terminalBirthdayStay(g.status)||
     !g.birthdayDate||g.birthdayDate!==birthdayDateWithinStay(g.birthDate,g.checkIn,g.checkOut,date,end))continue;
  saved.set(link(g),g);
 }
 const candidates=source.guests.filter(g=>{
  const key=dobGuestKey(g);
  if(!g.guestID||!g.reservationID||g.reservationID==='unknown'||!g.checkIn||!g.checkOut||terminalBirthdayStay(g.status)||
     source.evidence?.[key]==='DOB_ABSENT_CONFIRMED'||roster.evidence?.[key]==='DOB_ABSENT_CONFIRMED'||
     roster.excludedMembershipGuestKeys?.includes(JSON.stringify([g.reservationID,key]))||
     roster.guests.some(r=>r.guestID===g.guestID&&r.birthDate&&roster.evidence?.[key]==='DOB_PRESENT'))return false;
  if(g.birthDate&&source.observedAtByGuest?.[key]&&Date.now()-Date.parse(source.observedAtByGuest[key])<300000)return false;
  const prior=saved.get(link(g));
  if(!g.birthDate&&(!prior||prior.checkIn?.slice(0,10)!==g.checkIn.slice(0,10)||prior.checkOut?.slice(0,10)!==g.checkOut.slice(0,10)))return false;
  const dob=g.birthDate??prior?.birthDate;
  return !!dob&&!!birthdayDateWithinStay(dob,g.checkIn,g.checkOut,date,end);
 });
 if(!candidates.length)return source;
 const checked=await enrichCloudbedsGuestDobs(candidates.map(g=>({...g,birthDate:null})),{date,revalidateCurrent:true,prior:{
  guests:source.guests,evidence:source.evidence,observedAt:source.observedAtByGuest
 }});
 const evidence={...source.evidence},observedAtByGuest={...source.observedAtByGuest};
 const updates=new Map<string,GuestSignal>();
 for(const g of checked.guests){
  const key=dobGuestKey(g),at=checked.observedAt?.[key],state=checked.evidence[key];
  const old=source.observedAtByGuest?.[key],prior=saved.get(link(g));
  if(at&&state&&state!=='UNCONFIRMED'&&(!old||Date.parse(at)>=Date.parse(old))){
   evidence[key]=state;
   observedAtByGuest[key]=at;
   updates.set(link(g),g);
  }else if(!g.birthDate&&brief&&prior?.birthDate&&!old&&source.evidence?.[key]==='UNCONFIRMED'){
   evidence[key]='DOB_PRESENT';
   observedAtByGuest[key]=brief.at;
   updates.set(link(g),{...g,birthDate:prior.birthDate});
  }
 }
 if(!updates.size)return source;
 const guests=source.guests.map(g=>{
  const row=updates.get(link(g));
  if(!row)return g;
  const birthdayDate=birthdayDateWithinStay(row.birthDate,row.checkIn,row.checkOut,date,end);
  return {...row,birthdayDate,birthdayToday:birthdayDate===date,birthdayInDays:birthdayDate?(Date.parse(birthdayDate)-Date.parse(date))/86400000:null};
 });
 return {...source,guests,evidence,observedAtByGuest,
  upcomingBirthdays:guests.filter(g=>g.birthdayDate).sort((a,b)=>a.birthdayDate!.localeCompare(b.birthdayDate!))};
}
