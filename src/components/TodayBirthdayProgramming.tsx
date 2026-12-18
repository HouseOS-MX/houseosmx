import {BookedStayBirthdays,BookedBirthdayConfirmations} from './BookedStayBirthdays';
import type {BookedBirthday} from '@/domain/booked-birthdays';
import styles from './BirthdayPresentation.module.css';
export const birthdayHistoryLabel=(reason:string)=>reason==='CHECKED_OUT'?'Checked out · no longer staying':reason==='OUTSIDE_STAY'?'Outside the current stay':'Cancelled · not an active stay';
/** Authorized, already-projected facts only. No reader or timer. */
export function TodayBirthdayProgramming({date,count,verifiedEmptyToday,lastConfirmedCount=null,names=[],state,confirmedAt,history=[],bookedBirthdays,bookedBirthdayFailed=false,evidenceMessage}:{date:string;count:number|null;verifiedEmptyToday?:boolean;lastConfirmedCount?:number|null;names?:string[];state:string;confirmedAt?:string|null;history?:Array<{name:string;reason:string}>;bookedBirthdays?:BookedBirthday[];bookedBirthdayFailed?:boolean;evidenceMessage?:string}){
 const retained=state==='EXPIRED'||state==='LAST_CONFIRMED';
 const currentCount=retained?null:count,previousCount=lastConfirmedCount??(retained?count:null);
 return <section className={styles.programming} data-today-birthdays>
  <div className={styles.heading}><strong>Today · birthdays</strong><time dateTime={date}>{date}</time></div>
  <b>{currentCount===0&&state==='CURRENT'&&verifiedEmptyToday?'No birthdays today':bookedBirthdays||retained?`In-house birthdays today: ${currentCount??'unknown'}`:currentCount==null?'Current birthday count unavailable':currentCount===0?'No confirmed birthdays today.':`${currentCount} birthday${currentCount===1?'':'s'} today`}</b>
  {retained&&previousCount!=null&&<small data-birthday-last-confirmed-count>Last confirmed in-house birthdays today: {previousCount}</small>}
  {bookedBirthdays&&<BookedStayBirthdays rows={bookedBirthdays} date={date} failed={bookedBirthdayFailed} showDetails={false}/>}
  {!bookedBirthdays&&!!names.length&&<p className={styles.names}>{names.join(' · ')}</p>}
  {state!=='CURRENT'&&<small>{retained?'Last confirmed · current count unconfirmed':state.replaceAll('_',' ')}</small>}
  <details className={styles.details}><summary>Birthday details</summary><small>{state.replaceAll('_',' ')}{retained?' · current count unconfirmed':''}{confirmedAt?<> · confirmed <time dateTime={confirmedAt}>{new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(confirmedAt))}</time></>:''}{/partial.*coverage/i.test(evidenceMessage??'')?' · Partial DOB coverage':''}</small>{evidenceMessage&&<p>{evidenceMessage}</p>}{bookedBirthdays&&<><p>Birthdays during booked stays · in-house counts are separate. Missing or unavailable DOBs remain unknown.</p><BookedBirthdayConfirmations rows={bookedBirthdays} date={date} failed={bookedBirthdayFailed}/></>}{history.map((h,i)=><p key={i}>Historical birthday · {h.name} · {birthdayHistoryLabel(h.reason)}</p>)}</details>
 </section>;
}
