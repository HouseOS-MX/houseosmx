import styles from './BirthdayPresentation.module.css';
import {bookedBirthdayRows,type BookedBirthday} from '@/domain/booked-birthdays';
import type {BirthdayPresenceEvidence} from '@/domain/birthday-presence';
type Props={rows:BookedBirthday[];date:string;failed?:boolean;presence?:BirthdayPresenceEvidence};
const timing=(g:BookedBirthday)=>g.birthdayInDays===0?'Today':g.birthdayInDays===1?'Tomorrow':new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',month:'short',day:'numeric'}).format(new Date(`${g.birthdayDate}T12:00:00-06:00`));
const savedDate=(value:string)=>{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
 const at=Date.parse(`${value}T12:00:00Z`);
 return Number.isFinite(at)&&new Date(at).toISOString().slice(0,10)===value?value:null;
};
const dateCell=(value:string)=>{const date=savedDate(value);return date?<time dateTime={date}>{date}</time>:'Unavailable'};

/** Original evidence timestamps stay available without expanding every default row. */
export function BookedBirthdayConfirmations({rows,date,failed=false,presence}:Props){
 const shown=bookedBirthdayRows(rows,date,Date.now(),failed,presence);
 return <div data-booked-birthday-confirmations>{!!shown.length&&<div className={styles.datesRegion} role="region" aria-label="Birthday dates" tabIndex={0}><table className={styles.datesTable} aria-label="Birthday and stay dates"><thead><tr><th scope="col">Guest name</th><th scope="col">Birthday date</th><th scope="col">Check-in date</th><th scope="col">Check-out date</th></tr></thead><tbody>{shown.map(g=><tr key={JSON.stringify([g.reservationID,g.guestID,g.birthdayDate])}><td><b>{g.guestName}</b><small>{g.stayStatus}</small><small>Confirmed <time dateTime={g.confirmedAt}>{new Intl.DateTimeFormat('en-US',{timeZone:'America/Mexico_City',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(g.confirmedAt))}</time>{g.phase==='LAST_CONFIRMED'?' · Last confirmed; current status unconfirmed':''}</small></td><td>{dateCell(g.birthdayDate)}</td><td>{dateCell(g.checkIn)}</td><td>{dateCell(g.checkOut)}</td></tr>)}</tbody></table></div>}{!!shown.length&&<small className={styles.datesHint}>Scroll horizontally to see all four columns.</small>}</div>;
}

/** Shared named awareness; never part of the current in-house denominator. No reads. */
export function BookedStayBirthdays({rows,date,failed=false,presence,showDetails=true,arrivalFirst=false}:Props&{showDetails?:boolean;arrivalFirst?:boolean}){
 const shown=bookedBirthdayRows(rows,date,Date.now(),failed,presence),current=shown.filter(g=>g.phase==='CURRENT'),retained=shown.filter(g=>g.phase==='LAST_CONFIRMED');
 const render=(items:typeof shown)=>{const seen=new Set<string>();return items.filter(g=>{const key=JSON.stringify([g.guestID,g.birthdayDate,g.stayStatus]);if(seen.has(key))return false;seen.add(key);return true}).map(g=><p className={styles.row} data-booked-birthday-row key={JSON.stringify([g.reservationID,g.guestID,g.birthdayDate])}><b>{g.guestName}</b><span className={styles.guestMeta}> · {arrivalFirst&&g.stayStatus==='Arriving'&&g.checkIn===date?<>Arrives today · <time dateTime={g.birthdayDate}>birthday {g.birthdayInDays<2?timing(g).toLowerCase():timing(g)}</time></>:<><time dateTime={g.birthdayDate}>{timing(g)}</time> · <span className={styles.stayStatus}>{g.stayStatus}</span></>}</span></p>)};
 return <div data-booked-birthdays>{render(current)}{!!retained.length&&<><small className={styles.retained}>Last confirmed · current status unconfirmed</small>{render(retained)}</>}{showDetails&&!shown.length&&<small>Confirmed booked-stay birthdays only; missing or unavailable DOBs remain unknown.</small>}{showDetails&&!!shown.length&&<details className={styles.details}><summary>Birthday details</summary><p>Birthdays during booked stays · in-house counts are separate. Missing or unavailable DOBs remain unknown.</p><BookedBirthdayConfirmations rows={rows} date={date} failed={failed} presence={presence}/></details>}</div>;
}
