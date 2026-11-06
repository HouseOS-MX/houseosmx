import {BookedStayBirthdays} from './BookedStayBirthdays';
import type {BookedBirthday} from '@/domain/booked-birthdays';
import styles from './BirthdayPresentation.module.css';
export const birthdayHistoryLabel=(reason:string)=>reason==='CHECKED_OUT'?'Checked out · no longer staying':reason==='OUTSIDE_STAY'?'Outside the current stay':'Cancelled · not an active stay';
/** Authorized, already-projected facts only. No reader or timer. */
export function TodayBirthdayProgramming({date,count,names=[],state,confirmedAt,history=[],bookedBirthdays,bookedBirthdayFailed=false}:{date:string;count:number|null;names?:string[];state:string;confirmedAt?:string|null;history?:Array<{name:string;reason:string}>;bookedBirthdays?:BookedBirthday[];bookedBirthdayFailed?:boolean}){
 const retained=state==='EXPIRED'||state==='LAST_CONFIRMED';
 return <section className={styles.programming} data-today-birthdays>
  <div className={styles.heading}><strong>Today · birthdays</strong><time dateTime={date}>{date}</time></div>
  <b>{bookedBirthdays?`In-house birthdays today: ${count??'unknown'}`:count==null?'Current birthday count unavailable':count===0&&!retained?'No confirmed birthdays today.':`${count} ${retained?'last-confirmed ':''}birthday${count===1?'':'s'} today`}</b>
  {bookedBirthdays&&<BookedStayBirthdays rows={bookedBirthdays} date={date} failed={bookedBirthdayFailed}/>}
  {!bookedBirthdays&&!!names.length&&<p className={styles.names}>{names.join(' · ')}</p>}
  <small>{state.replaceAll('_',' ')}{retained?' · current count unconfirmed':''}{confirmedAt?<> · confirmed <time dateTime={confirmedAt}>{new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(confirmedAt))}</time></>:''}</small>
  {!!history.length&&<details className={styles.details}><summary>Historical birthday details</summary>{history.map((h,i)=><p key={i}>{h.name} · {birthdayHistoryLabel(h.reason)}</p>)}</details>}
 </section>;
}
