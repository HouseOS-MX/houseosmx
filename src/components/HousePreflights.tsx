import {birthdayCalendarDate} from '@/domain/birthday-activation';
import {operatingDateFor} from '@/domain/operating-day';
import type {PreflightList} from '@/domain/house-preflights';
import styles from './HousePreflights.module.css';

/** Status only. A tile cannot complete or override the underlying checks. */
export function HousePreflights({list,failed=false}:{list?:PreflightList;failed?:boolean}){
 const now=new Date(),date=birthdayCalendarDate(now.toISOString()),day=operatingDateFor(now);
 const items=list?.items.filter(row=>row.kind==='BIRTHDAY'?list.calendarDate===date:list.operatingDate===day)??[];
 const partial=failed||!list||list.partial||items.length!==list.items.length;
 const readyNow=items.map(i=>!failed&&i.ready&&(i.expiresAt===undefined||i.expiresAt>=now.getTime()));
 const count=readyNow.filter(Boolean).length;
 return <section className={styles.strip} aria-label="Today’s preflights" data-house-preflights>
  <div className={styles.content}>
   <div className={styles.label}><b>Today’s preflights</b>
    <span aria-live="polite">{items.length?`${count} / ${items.length} ready`:partial?'Unconfirmed':'None today'}{items.length>0&&partial?' · Partial':''}</span>
   </div>
   {items.length>0&&<ul className={styles.keys}>{items.map(({name,kind},index)=>
    <li key={index} data-ready={readyNow[index]}>
     <span>{kind}</span><b>{name}</b><span>{readyNow[index]?'Ready':'Incomplete'}</span>
    </li>)}</ul>}
  </div>
 </section>;
}
