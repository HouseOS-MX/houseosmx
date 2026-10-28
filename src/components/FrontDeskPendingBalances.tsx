'use client';
import {useEffect,useRef,useState} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import styles from './FrontDeskCommand311.module.css';
import layout from './FrontDeskToday.module.css';

type Balance={reservationID:string;guestName:string;balance:number;currency:string|null;checkOut:string|null};
type Pulse={ok:true;date:string|null;asOf:string;currency:string;guestBalancesAvailable:boolean;pendingInHouseCount:number|null;pendingInHouse:Balance[];inHouseOutstanding:number|null};
const money=(value:number|null,currency:string)=>value===null?'—':new Intl.NumberFormat('en-US',{style:'currency',currency,maximumFractionDigits:0}).format(value);
export function FrontDeskPendingBalances({operatingDate}:{operatingDate:string}){
 const {user,profile,verification}=useAccessSession();
 const allowed=verification==='AUTHENTICATED'&&profile&&hasPropertyAccess(profile,'8335835769864192')&&(hasPermission(profile,'FRONT_DESK_VIEW')||hasPermission(profile,'GUEST_BALANCE_VIEW'));
 if(!allowed)return null;
 return <PendingBalances key={clientSecurityIdentity(user,profile)+operatingDate} operatingDate={operatingDate}/>;
}
function PendingBalances({operatingDate}:{operatingDate:string}){
 const [pulse,setPulse]=useState<Pulse|null>(null),[error,setError]=useState(''),[open,setOpen]=useState(false),trigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{
  let active=true,sequence=0;const controllers=new Set<AbortController>();
  const load=async()=>{
   const request=++sequence,controller=new AbortController();controllers.add(controller);
   try{
    const response=await fetch('/api/integrations/cloudbeds/front-desk',{cache:'no-store',signal:controller.signal}),data=await response.json();
    if(!response.ok)throw Error('Pending guest balances unavailable. Access or source could not be confirmed.');
    if(data.ok!==true||data.guestBalancesAvailable!==true||data.date!==operatingDate||!Array.isArray(data.pendingInHouse)||!Number.isSafeInteger(data.pendingInHouseCount)||data.pendingInHouseCount!==data.pendingInHouse.length||typeof data.asOf!=='string'||!Number.isFinite(Date.parse(data.asOf))||!Number.isFinite(data.inHouseOutstanding))throw Error('Pending guest balances unavailable for this operating date.');
    if(active&&request===sequence){setPulse(data);setError('');}
   }catch(e){if(active&&request===sequence){setPulse(null);setOpen(false);setError(e instanceof Error?e.message:'Pending guest balances unavailable.');}}
   finally{controllers.delete(controller);}
  };
  void load();const timer=window.setInterval(()=>void load(),60000);
  return()=>{active=false;sequence++;window.clearInterval(timer);controllers.forEach(c=>c.abort());};
 },[operatingDate]);
 useEffect(()=>{if(!open)return;const close=(e:KeyboardEvent)=>{if(e.key==='Escape'){setOpen(false);trigger.current?.focus();}};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close);},[open]);
 const close=()=>{setOpen(false);trigger.current?.focus();};
 return <div className={layout.balanceControl}>
  <button ref={trigger} type="button" className={styles.balanceButton} disabled={!pulse} aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)} title={pulse?`Balance response received ${pulse.asOf}`:error||'Connecting to guest balances'}>Pending guest balances · {pulse?pulse.pendingInHouseCount:error?'Unavailable':'Connecting'}</button>
  {error&&<small role="alert">{error}</small>}
  {open&&pulse&&<div className={styles.modalBackdrop} onMouseDown={e=>{if(e.target===e.currentTarget)close();}}><section className={styles.balanceModal} role="dialog" aria-modal="true" aria-label="Pending balances for guests in house"><div className={styles.modalHead}><div><span>Front Desk · pending in-house</span><h2>{money(pulse.inHouseOutstanding,pulse.currency)} outstanding</h2></div><button type="button" autoFocus aria-label="Close pending guest balances" onClick={close} onKeyDown={e=>{if(e.key==='Tab')e.preventDefault();}}>×</button></div><div className={styles.balanceRows}>{pulse.pendingInHouse.map(row=><div className={styles.balanceRow} key={row.reservationID}><div><b>{row.guestName}</b><small>RESERVATION {row.reservationID} · CHECKOUT {row.checkOut||'—'}</small></div><strong>{money(row.balance,row.currency||pulse.currency)}</strong></div>)}</div>{pulse.pendingInHouseCount===0&&<p className="policy">No positive balance is currently reported for checked-in reservations.</p>}<p className="policy">Balance response received <time dateTime={pulse.asOf}>{pulse.asOf}</time>.</p></section></div>}
 </div>;
}

