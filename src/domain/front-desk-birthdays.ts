import type {CloudbedsGuestIntelligence} from '@/server/cloudbeds-guest-intelligence';
import type {GuestDataCoverage} from '@/server/guest-data-completeness-control';
import type {BirthdayPartyContext} from '@/server/cloudbeds-travel-party';
export const BIRTHDAY_FRESH_MS=600_000;
export type BirthdaySnapshot=Pick<CloudbedsGuestIntelligence,'ok'|'date'|'birthdays'|'upcomingBirthdays'|'birthdayHorizonDays'> & Partial<Pick<CloudbedsGuestIntelligence,'guests'|'birthdayHorizonEnd'>> & {
 birthdayPlanning?:Record<string,BirthdayPartyContext>;
 retained?:boolean;
 dobSync?:{status:'COMPLETE'|'PARTIAL'|'FAILED';lastConfirmedAt:string|null;quality?:{birthdays:{status:string;populationComplete:boolean;unresolved:number}}};
 guestDataCoverage?:Partial<GuestDataCoverage>;
};
export type BirthdayPhase='LOADING'|'CURRENT'|'LAST_CONFIRMED'|'INCOMPLETE'|'UNAVAILABLE'|'EXPIRED'|'RESTRICTED';
export type BirthdayView={phase:BirthdayPhase;value:BirthdaySnapshot|null;message:string;confirmedAt:string|null};
export function birthdayView(snapshot:BirthdaySnapshot|null,date:string,now:number,attempt:'PENDING'|'SUCCESS'|'FAILED',error=''):BirthdayView{
 const empty=(phase:BirthdayPhase,message:string):BirthdayView=>({phase,value:null,message,confirmedAt:null});
 if(!snapshot)return empty(attempt==='PENDING'?'LOADING':'UNAVAILABLE',error||(attempt==='PENDING'?'Checking canonical birthday evidence':'Birthday source unavailable.'));
 if(snapshot.date!==date)return empty('UNAVAILABLE','Birthday source calendar date does not match. No other date is shown.');
 const confirmedAt=snapshot.dobSync?.lastConfirmedAt??null,age=now-Date.parse(confirmedAt??'');
 if(!Number.isFinite(age)||age<0)return empty('INCOMPLETE','Birthday confirmation time is missing or invalid.');
 if(age>BIRTHDAY_FRESH_MS)return{...empty('EXPIRED','Birthday confirmation expired after 10 minutes. Current birthdays are unavailable.'),confirmedAt};
 const rows=Array.isArray(snapshot.birthdays)&&Array.isArray(snapshot.upcomingBirthdays);
 const quality=snapshot.dobSync?.quality?.birthdays;
 const complete=snapshot.dobSync?.status==='COMPLETE'&&(!quality||quality.status==='COMPLETE'&&quality.populationComplete&&quality.unresolved===0)&&snapshot.guestDataCoverage?.birthdayAlertsComplete===true&&snapshot.guestDataCoverage.populationComplete!==false;
 const positive=rows&&(snapshot.birthdays.length>0||snapshot.upcomingBirthdays.length>0);
 if(!rows||!complete&&!positive)return{...empty('INCOMPLETE','Incomplete birthday evidence cannot establish a confirmed zero.'),confirmedAt};
 const phase=!complete?'INCOMPLETE':attempt==='FAILED'||snapshot.retained?'LAST_CONFIRMED':'CURRENT';
 const message=!complete?'Confirmed birthdays only; additional birthdays may be unconfirmed.':attempt==='FAILED'?'Last confirmed · latest birthday refresh unavailable.':snapshot.retained?'Last confirmed · refreshing':'Confirmed birthday evidence complete.';
 return{phase,value:snapshot,confirmedAt,message:error?message+' '+error:message};
}
/** Never let a delayed retained read replace newer evidence from the same birthday calendar date. */
export function newerBirthday(current:BirthdaySnapshot|null,incoming:BirthdaySnapshot,date:string){
 if(incoming.date!==date)return current;
 if(current?.date===date){const a=Date.parse(current.dobSync?.lastConfirmedAt??''),b=Date.parse(incoming.dobSync?.lastConfirmedAt??'');if(Number.isFinite(a)&&(!Number.isFinite(b)||b<a))return current;}
 return incoming;
}

