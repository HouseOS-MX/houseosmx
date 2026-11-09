"use client";

import Link from 'next/link';
import {useEffect,useState} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPropertyAccess} from '@/config/access/permissions';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import type {GuestSignalSummary} from '@/domain/guest-experience-pulse';
import {claimGuestSignalAttention,guestSignalAttentionKey} from '@/lib/guest-signals-attention';
import styles from './GuestSignalsUrgency.module.css';

export function GuestSignalsUrgency({count,items,current,propertyId='8335835769864192'}:{count:number|null|undefined;items:readonly GuestSignalSummary[];current:boolean;propertyId?:string}){
  const {user,profile,verification}=useAccessSession();
  const authorized=verification==='AUTHENTICATED'&&Boolean(user?.id&&profile?.properties&&hasPropertyAccess(profile,propertyId));
  const visible=authorized&&current&&Number.isSafeInteger(count)&&Number(count)>0;
  const scope=authorized?guestSignalAttentionKey(user.id,propertyId):'';
  const ids=JSON.stringify([...new Set(items.flatMap(item=>item.id?[item.id]:[]))].sort());
  const [burst,setBurst]=useState<{scope:string;ids:string}|null>(null);
  useEffect(()=>{
    if(!visible||!scope){setBurst(null);return;}
    try{
      const fresh=claimGuestSignalAttention(window.localStorage,scope,JSON.parse(ids));
      if(fresh&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)setBurst({scope,ids});
    }catch{/* Storage access itself may be denied. Keep the dot steady. */}
  },[scope,ids,visible]);
  useEffect(()=>{
    const media=window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const stop=()=>{if(media?.matches)setBurst(null)};
    media?.addEventListener('change',stop);
    return()=>media?.removeEventListener('change',stop);
  },[]);
  if(!visible)return null;
  const pulsing=burst?.scope===scope;
  return <div className={styles.urgency} data-guest-signals-urgency aria-label={`Action required · ${count} active guest ${count===1?'concern':'concerns'}`}>
    <span key={pulsing?burst?.ids:'steady'} className={`${styles.dot}${pulsing?` ${styles.pulsing}`:''}`} data-guest-signals-dot data-pulsing={pulsing} aria-hidden="true" onAnimationEnd={()=>setBurst(null)}/>
    <strong className={styles.action}>ACTION REQUIRED</strong><span className={styles.separator} aria-hidden="true">·</span>
    <span>{count} active guest {count===1?'concern':'concerns'}</span>
    {profile&&canAccessProductionPath(profile,'/operations/signals',propertyId)&&<Link className={styles.review} href="/operations/signals" prefetch={false}>Review →</Link>}
  </div>;
}
