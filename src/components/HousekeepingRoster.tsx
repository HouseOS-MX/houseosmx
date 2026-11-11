'use client';
import type {ScheduleAssignment} from '@/domain/tools';
import {StaffAvatar} from './StaffAvatar';
import styles from './HousekeepingRoster.module.css';

/** Display only: the caller supplies the existing authorized published roster. */
export function HousekeepingRoster({assignments}:{assignments:readonly ScheduleAssignment[]}){
 const groups=new Map<string,ScheduleAssignment[]>();
 for(const row of assignments){const key=row.personId||'legacy:'+row.person;groups.set(key,[...(groups.get(key)||[]),row]);}
 return <ul className={styles.roster}>{[...groups].map(([key,rows])=>{const row=rows[0];return <li key={key} className={styles.person} data-housekeeping-person={row.personId||undefined}><StaffAvatar personId={row.personId} name={row.person} surface="COVERAGE" context={row.id}/><div><b>{row.person}</b><small>{rows.map(shift=>shift.start+'–'+shift.end).join(' · ')}</small></div></li>})}</ul>;
}
