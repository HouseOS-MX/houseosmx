import {bookedBirthdayRows,type BookedBirthday} from './booked-birthdays';
/** Presentation reconciliation only: the canonical DOB/archive is never rewritten. */
export type BirthdayPresenceGuest={reservationID?:string;guestID?:string|null;guestName?:string;status?:string;checkIn?:string|null;checkOut?:string|null;birthdayDate?:string|null};
export type BirthdayPresenceEvidence={date:string;asOf:string;stays:Array<{reservationID:string;status:string;checkIn:string|null;checkOut:string|null}>};
export type BirthdayHistory<R>={guest:R;reason:'CHECKED_OUT'|'CANCELLED'|'OUTSIDE_STAY';membershipConfirmedAt:string|null};
type Projection<R>={date?:string;birthdays?:R[];upcomingBirthdays?:R[];birthdayPresence?:BirthdayPresenceEvidence;birthdayHistory?:BirthdayHistory<R>[];bookedBirthdays?:BookedBirthday[]};
const normalized=(status:string|undefined)=>(status||'').toLowerCase().replace(/[ -]/g,'_');
const terminal=(status:string|undefined)=>['checked_out','canceled','cancelled','no_show'].includes(normalized(status));
const active=(status:string)=>['checked_in','in_house'].includes(normalized(status));
export function latestBirthdayPresence(a:BirthdayPresenceEvidence|undefined,b:BirthdayPresenceEvidence|undefined){
 if(!a||!Number.isFinite(Date.parse(a.asOf)))return b;if(!b||!Number.isFinite(Date.parse(b.asOf)))return a;return Date.parse(b.asOf)>Date.parse(a.asOf)?b:a;
}
export function projectBirthdayPresence<R extends BirthdayPresenceGuest,T extends Projection<R>>(source:T,evidence=source.birthdayPresence):T&{birthdayHistory?:BirthdayHistory<R>[]}{
 evidence=latestBirthdayPresence(source.birthdayPresence,evidence);
 if((source.birthdays!==undefined&&!Array.isArray(source.birthdays))||(source.upcomingBirthdays!==undefined&&!Array.isArray(source.upcomingBirthdays))||(source.birthdayHistory!==undefined&&!Array.isArray(source.birthdayHistory))||evidence&&!Array.isArray(evidence.stays))return source;
 if(!evidence||evidence.date!==source.date||(!Number.isFinite(Date.parse(evidence.asOf))||Date.parse(evidence.asOf)>Date.now()))return source;
 if([...(source.birthdays||[]),...(source.upcomingBirthdays||[])].some(g=>!g||typeof g!=='object'))return source;
 const stays=new Map<string,BirthdayPresenceEvidence['stays'][number]>();
 for(const stay of evidence.stays){const prior=stays.get(stay.reservationID);if(!prior||active(stay.status)||!active(prior.status))stays.set(stay.reservationID,stay)}
 const key=(g:R)=>JSON.stringify([g.reservationID,g.guestID||g.guestName,g.birthdayDate]);
 const rows=[...new Map([...(source.upcomingBirthdays||[]),...(source.birthdays||[]),...(source.birthdayHistory||[]).map(h=>h.guest)].map(g=>[key(g),g])).values()];
 const history:BirthdayHistory<R>[]=[],present=new Map<string,R>();
 for(const guest of rows){
  const stay=guest.reservationID?stays.get(guest.reservationID):undefined,status=stay?.status||guest.status;
  const reason=terminal(status)?normalized(status)==='checked_out'?'CHECKED_OUT':'CANCELLED':stay&&guest.birthdayDate&&(stay.checkIn&&guest.birthdayDate<stay.checkIn.slice(0,10)||stay.checkOut&&guest.birthdayDate>stay.checkOut.slice(0,10))?'OUTSIDE_STAY':null;
  if(reason){history.push({guest,reason,membershipConfirmedAt:evidence.asOf});continue}
  present.set(key(guest),stay?{...guest,status:stay.status,checkIn:stay.checkIn??guest.checkIn,checkOut:stay.checkOut??guest.checkOut}:guest);
 }
 // Restored presence may use a retained DOB row; it never renews its DOB confirmation.
 const upcoming=[...present.values()],birthdays=upcoming.filter(g=>g.birthdayDate===source.date);
 return {...source,...(source.bookedBirthdays?{bookedBirthdays:bookedBirthdayRows(source.bookedBirthdays,source.date??'',Date.now(),false,evidence)}:{}),birthdays:source.birthdays?birthdays:undefined,upcomingBirthdays:source.upcomingBirthdays?upcoming:undefined,birthdayPresence:evidence,birthdayHistory:history};
}

export function birthdayPresenceEvidence(snapshot:{date:string;property?:{id?:string};inHouse:Array<{reservationID:string;status:string;checkIn:string|null;checkOut:string|null}>;arrivals:Array<{reservationID:string;status:string;checkIn:string|null;checkOut:string|null}>;departures:Array<{reservationID:string;status:string;checkIn:string|null;checkOut:string|null}>},asOf:string):BirthdayPresenceEvidence{
 return {date:snapshot.date,asOf,stays:[...(snapshot.departures||[]),...(snapshot.arrivals||[]),...(snapshot.inHouse||[])].map(s=>({reservationID:s.reservationID,status:s.status,checkIn:s.checkIn,checkOut:s.checkOut}))};
}
