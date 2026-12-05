import {bookedBirthdayRows,type BookedBirthday} from './booked-birthdays';
import {projectBirthdayPresence,latestBirthdayPresence,type BirthdayPresenceEvidence,type BirthdayHistory} from './birthday-presence';
import type {CloudbedsGuestIntelligence} from '@/server/cloudbeds-guest-intelligence';
import type {BirthdayPartyContext} from '@/server/cloudbeds-travel-party';
import type {GuestDataCoverage} from '@/server/guest-data-completeness-control';
import {assessBirthdaySource,hasNewerBirthdayCheck,BIRTHDAY_CONFIRMATION_MS,type TodayBirthdayEvidence} from './birthday-source';
export const BIRTHDAY_FRESH_MS=BIRTHDAY_CONFIRMATION_MS;
export type BirthdaySnapshot=Pick<CloudbedsGuestIntelligence,'ok'|'date'|'birthdays'|'upcomingBirthdays'|'birthdayHorizonDays'> & {
 birthdayVerification?:string[]|null;bookedBirthdays?:BookedBirthday[];
 guests?:CloudbedsGuestIntelligence['guests'];
 birthdayHorizonEnd?:string;
 birthdayPlanning?:Record<string,BirthdayPartyContext>;
 retained?:boolean;birthdayPresence?:BirthdayPresenceEvidence;birthdayHistory?:BirthdayHistory<CloudbedsGuestIntelligence['birthdays'][number]>[];
 dobSync?:{status:'COMPLETE'|'PARTIAL'|'FAILED';lastConfirmedAt:string|null;todayCheck?:TodayBirthdayEvidence;horizonConfirmedAt?:string|null;quality?:{birthdays:{status:string;populationComplete:boolean;unresolved:number};roster?:{status:string}}};
 guestDataCoverage?:Partial<GuestDataCoverage>;
};
export type BirthdayPhase='LOADING'|'CURRENT'|'LAST_CONFIRMED'|'INCOMPLETE'|'UNAVAILABLE'|'EXPIRED'|'RESTRICTED';
export type BirthdayView={phase:BirthdayPhase;value:BirthdaySnapshot|null;lastConfirmed?:BirthdaySnapshot|null;message:string;confirmedAt:string|null};
export function birthdayView(snapshot:BirthdaySnapshot|null,date:string,now:number,attempt:'PENDING'|'SUCCESS'|'FAILED',error=''):BirthdayView{
 const empty=(phase:BirthdayPhase,message:string):BirthdayView=>({phase,value:null,message,confirmedAt:null});
 if(!snapshot)return empty(attempt==='PENDING'?'LOADING':'UNAVAILABLE',error||(attempt==='PENDING'?'Checking canonical birthday evidence':'Birthday source unavailable.'));
 if(snapshot.date!==date)return empty('UNAVAILABLE','Birthday source calendar date does not match. No other date is shown.');
 const evidence=assessBirthdaySource(snapshot,date,now,attempt==='FAILED');
 const booked=bookedBirthdayRows(snapshot.bookedBirthdays,date,now,attempt==='FAILED'||snapshot.dobSync?.status==='FAILED',snapshot.birthdayPresence),currentBooked=booked.some(g=>g.phase==='CURRENT');
 const eligible=evidence.counts.today!==null||evidence.counts.upcoming!==null||currentBooked;
 return{phase:currentBooked&&evidence.phase==='UNAVAILABLE'?'INCOMPLETE':evidence.phase,value:eligible?snapshot:null,lastConfirmed:(evidence.phase==='EXPIRED'||evidence.phase==='LAST_CONFIRMED'||!eligible)&& (evidence.lastConfirmed||booked.length||snapshot.birthdayVerification?.length)?snapshot:null,confirmedAt:evidence.asOf??booked.map(g=>g.confirmedAt).sort()[0]??null,message:evidence.message+(currentBooked?' Known birthdays during booked stays are available; in-house counts remain separate.':'')+(error?' '+error:'')};
}
/** Never let a delayed retained read replace newer evidence from the same birthday calendar date. */
export function newerBirthday(current:BirthdaySnapshot|null,incoming:BirthdaySnapshot,date:string){
 if(incoming.date!==date)return current;
 const a=Date.parse(current?.dobSync?.lastConfirmedAt??''),b=Date.parse(incoming.dobSync?.lastConfirmedAt??'');
 const newerCheck=hasNewerBirthdayCheck(current,incoming);
 const olderCheck=current&&hasNewerBirthdayCheck(incoming,current);
 const chosen=olderCheck||!newerCheck&&current?.date===date&&Number.isFinite(a)&&(!Number.isFinite(b)||b<a||a===b&&!current.retained&&incoming.retained)?current!:incoming;
 return projectBirthdayPresence(chosen,latestBirthdayPresence(current?.birthdayPresence,incoming.birthdayPresence));
}
