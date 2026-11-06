import styles from './BirthdayPresentation.module.css';
import {bookedBirthdayRows,type BookedBirthday} from '@/domain/booked-birthdays';
import type {BirthdayPresenceEvidence} from '@/domain/birthday-presence';
/** Shared named awareness; never part of the current in-house denominator. */
export function BookedStayBirthdays({rows,date,failed=false,presence}:{rows:BookedBirthday[];date:string;failed?:boolean;presence?:BirthdayPresenceEvidence}){
 const shown=bookedBirthdayRows(rows,date,Date.now(),failed,presence),current=shown.filter(g=>g.phase==='CURRENT'),retained=shown.filter(g=>g.phase==='LAST_CONFIRMED');
 const render=(items:typeof shown)=>items.map(g=><p className={styles.names} key={JSON.stringify([g.reservationID,g.guestID,g.birthdayDate])}><b>{g.guestName}</b> · {g.birthdayInDays===0?'Today':g.birthdayInDays===1?'Tomorrow':g.birthdayDate} · <time dateTime={g.birthdayDate}>{g.birthdayDate}</time> · {g.stayStatus}<small style={{display:'block'}}>Confirmed <time dateTime={g.confirmedAt}>{new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(g.confirmedAt))}</time>{g.phase==='LAST_CONFIRMED'?' · current status unconfirmed':''}</small></p>);
 return <div data-booked-birthdays>{!!current.length&&<><small>Birthdays during booked stays · in-house counts are separate</small>{render(current)}</>}{!!retained.length&&<details className={styles.details}><summary>Last confirmed booked-stay birthdays</summary>{render(retained)}</details>}{!shown.length&&<small>Confirmed booked-stay birthdays only; missing or unavailable DOBs remain unknown.</small>}</div>;
}
