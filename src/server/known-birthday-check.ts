import {readSharedDocumentFieldsMany} from './house-store';
import {birthdayDateWithinStay,type GuestSignal} from './cloudbeds-guest-intelligence';
import {dobGuestKey,enrichCloudbedsGuestDobs} from './cloudbeds-dob';
import type {BirthdaySlice,DobSlice} from './cloudbeds-dob-snapshot';
import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {terminalBirthdayStay} from '@/domain/booked-birthdays';

const field='data.guests.upcomingBirthdays';
const link=(g:GuestSignal)=>JSON.stringify([g.reservationID,g.guestID]);
const fields=['version','date','generatedAt','data.today.property.id','data.guests.date',field,
 'schemaVersion','birthdays.upcomingBirthdays','birthdays.observedAtByGuest','birthdays.evidence'];
type Source={at:string;rows:GuestSignal[];previous?:{guest:GuestSignal;at:string}[]};

// The published Brief already completed a separate Cloudbeds profile pass.
// A matching reservation still has to exist in the current horizon.
export async function publishedBirthdaySource(date:string,property:string):Promise<Source|null>{
 const scope='published-daily-house-brief:'+date;
 const yesterday=new Date(Date.parse(date+'T00:00:00Z')-86400000).toISOString().slice(0,10);
 const history='canonical:'+property+':guest-dob-birthdays-'+yesterday+'-v1';
 const docs=await readSharedDocumentFieldsMany([scope,history],fields);
 const doc=docs.get(scope);
 const s=doc?.state as Record<string,unknown>|undefined,at=s?.generatedAt;
 const prior=docs.get(history)?.state as Record<string,unknown>|undefined;
 const previous:NonNullable<Source['previous']>=[];
 if(prior?.schemaVersion===1&&prior.date===yesterday&&Array.isArray(prior['birthdays.upcomingBirthdays'])){
  for(const guest of prior['birthdays.upcomingBirthdays'] as GuestSignal[]){
   if(!guest?.guestID||!guest.reservationID||!guest.birthDate||!guest.status||terminalBirthdayStay(guest.status))continue;
   const key=dobGuestKey(guest),stamp=(prior['birthdays.observedAtByGuest'] as Record<string,string>)?.[key];
   if((prior['birthdays.evidence'] as DobSlice['evidence'])?.[key]==='DOB_PRESENT'&&typeof stamp==='string'&&
     Number.isFinite(Date.parse(stamp))&&Date.parse(stamp)<=Date.now()&&birthdayCalendarDate(stamp)===yesterday)
    previous.push({guest,at:stamp});
  }
 }
 if(s?.version!==1||s.date!==date||s['data.today.property.id']!==property||s['data.guests.date']!==date||
    typeof at!=='string'||!Number.isFinite(Date.parse(at))||Date.parse(at)>Date.now()||birthdayCalendarDate(at)!==date||
    !Array.isArray(s[field]))return previous.length?{at:previous[0].at,rows:[],previous}:null;
 return {at,rows:s[field] as GuestSignal[],...(previous.length?{previous}:{})};
}

// Run after the current roster, within the same Cloudbeds request budget.
// Keep stale positives on their own observation clock. Never change attendance,
// today's verified check, or the completeness of the full horizon.
export async function checkKnownBirthdays(date:string,end:string,source:BirthdaySlice,roster:DobSlice,
 brief:Awaited<ReturnType<typeof publishedBirthdaySource>>){
 const saved=new Map<string,GuestSignal>();
 // The prior day can only restore the exact observation still referenced by
 // today's snapshot. A newer removal or correction supersedes that reference.
 const restoredAt=new Map<string,string>();
 for(const {guest,at} of brief?.previous??[]){
  const key=dobGuestKey(guest);
  if(source.observedAtByGuest?.[key]!==at||source.evidence?.[key]!=='UNCONFIRMED'||
     !guest.birthdayDate||guest.birthdayDate!==birthdayDateWithinStay(guest.birthDate,guest.checkIn,guest.checkOut,date,end))continue;
  saved.set(link(guest),guest);
  restoredAt.set(link(guest),at);
 }
 for(const g of brief?.rows??[]){
  if(!g?.guestID||!g.reservationID||typeof g.checkIn!=='string'||typeof g.checkOut!=='string'||typeof g.birthDate!=='string'||typeof g.status!=='string'||terminalBirthdayStay(g.status)||
     !g.birthdayDate||g.birthdayDate!==birthdayDateWithinStay(g.birthDate,g.checkIn,g.checkOut,date,end))continue;
  if(!restoredAt.has(link(g)))saved.set(link(g),g);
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
  }else if(!g.birthDate&&brief&&prior?.birthDate&&(!old||restoredAt.get(link(g))===old)&&source.evidence?.[key]==='UNCONFIRMED'){
   evidence[key]='DOB_PRESENT';
   observedAtByGuest[key]=restoredAt.get(link(g))??brief.at;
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
