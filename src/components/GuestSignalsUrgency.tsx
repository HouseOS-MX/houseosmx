"use client";

import Link from 'next/link';
import {useAccessSession} from './AccessGate';
import {hasPropertyAccess} from '@/config/access/permissions';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import type {GuestSignalSummary} from '@/domain/guest-experience-pulse';
import styles from './GuestSignalsUrgency.module.css';

export function GuestSignalsUrgency({count,attention,current,propertyId='8335835769864192'}:{count:number|null|undefined;attention?:number|null;items:readonly GuestSignalSummary[];current:boolean;propertyId?:string}){
  const {user,profile,verification}=useAccessSession();
  const authorized=verification==='AUTHENTICATED'&&Boolean(user?.id&&profile?.properties&&hasPropertyAccess(profile,propertyId));
  // The canonical attention aggregate covers all open records, including rows
  // beyond the four visible tiles. WATCH/INFO alone never earns Action Required.
  const visible=authorized&&current&&Number.isSafeInteger(count)&&Number.isSafeInteger(attention)&&Number(attention)>0&&Number(attention)<=Number(count);
  if(!visible)return null;
  return <div className={styles.urgency} data-guest-signals-urgency aria-label={`Action required · ${attention} guest ${attention===1?'signal needs':'signals need'} attention`}>
    <span className={styles.dot} data-guest-signals-dot aria-hidden="true"/>
    <strong className={styles.action}>ACTION REQUIRED</strong><span className={styles.separator} aria-hidden="true">·</span>
    <span>{attention} guest {attention===1?'signal needs':'signals need'} attention</span>
    {profile&&canAccessProductionPath(profile,'/operations/signals',propertyId)&&<Link className={styles.review} href="/operations/signals" prefetch={false}>Review →</Link>}
  </div>;
}
