import styles from './BirthdayPresentation.module.css';
import {bookedBirthdayRows,type BookedBirthday} from '@/domain/booked-birthdays';
import type {BirthdayPresenceEvidence} from '@/domain/birthday-presence';
type Props={rows:BookedBirthday[];date:string;failed?:boolean;presence?:BirthdayPresenceEvidence};
const timing=(g:BookedBirthday)=>g.birthdayInDays===0?'Today':g.birthdayInDays===1?'Tomorrow':new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',month:'short',day:'numeric'}).format(new Date(`${g.birthdayDate}T12:00:00-06:00`));

/** Original evidence timestamps stay available without expanding every default row. */
export function BookedBirthdayConfirmations({rows,date,failed=false,presence}:Props){
 const shown=bookedBirthdayRows(rows,date,Date.now(),failed,presence);
 return <div data-booked-birthday-confirmations>{shown.map(g=><p key={JSON.stringify([g.reservationID,g.guestID,g.birthdayDate])}><b>{g.guestName}</b> · <time dateTime={g.birthdayDate}>{g.birthdayDate}</time> · {g.stayStatus}<small>Confirmed <time dateTime={g.confirmedAt}>{new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(g.confirmedAt))}</time>{g.phase==='LAST_CONFIRMED'?' · Last confirmed; current status unconfirmed':''}</small></p>)}</div>;
}

/** Shared named awareness; never part of the current in-house denominator. No reads. */
export function BookedStayBirthdays({rows,date,failed=false,presence,showDetails=true}:Props&{showDetails?:boolean}){
 const shown=bookedBirthdayRows(rows,date,Date.now(),failed,presence),current=shown.filter(g=>g.phase==='CURRENT'),retained=shown.filter(g=>g.phase==='LAST_CONFIRMED');
 const render=(items:typeof shown)=>{const seen=new Set<string>();return items.filter(g=>{const key=JSON.stringify([g.guestID,g.birthdayDate,g.stayStatus]);if(seen.has(key))return false;seen.add(key);return true}).map(g=><p className={styles.row} data-booked-birthday-row key={JSON.stringify([g.reservationID,g.guestID,g.birthdayDate])}><b>{g.guestName}</b><span className={styles.guestMeta}> · <time dateTime={g.birthdayDate}>{timing(g)}</time> · <span className={styles.stayStatus}>{g.stayStatus}</span></span></p>)};
 return <div data-booked-birthdays>{render(current)}{!!retained.length&&<><small className={styles.retained}>Last confirmed · current status unconfirmed</small>{render(retained)}</>}{!shown.length&&<small>Confirmed booked-stay birthdays only; missing or unavailable DOBs remain unknown.</small>}{showDetails&&!!shown.length&&<details className={styles.details}><summary>Birthday details</summary><p>Birthdays during booked stays · in-house counts are separate. Missing or unavailable DOBs remain unknown.</p><BookedBirthdayConfirmations rows={rows} date={date} failed={failed} presence={presence}/></details>}</div>;
}
