'use client';

import {useEffect,useState} from 'react';
import styles from './SidebarCollapse.module.css';

export const SIDEBAR_PREFERENCE_KEY='houseos:sidebar-collapsed:v1';
export const SIDEBAR_ID='houseos-primary-navigation';
export const sidebarFrameClassName=styles.frame;

/** A browser-only layout preference, shared by the two independently authorized shells. */
export function useSidebarCollapse(tabletOverview=false){
 const [collapsed,setCollapsed]=useState(false);
 useEffect(()=>{
  const tablet=tabletOverview?window.matchMedia?.('(min-width:781px) and (max-width:1366px) and (any-pointer:coarse)'):undefined;
  const sync=()=>{
   try{
    const saved=window.localStorage.getItem(SIDEBAR_PREFERENCE_KEY);
    setCollapsed(saved===null?Boolean(tablet?.matches):saved==='true');
   }catch{/* Storage may be disabled; navigation remains usable. */}
  };
  sync();
  const onStorage=(event:StorageEvent)=>{
   if(event.key===SIDEBAR_PREFERENCE_KEY||event.key===null)setCollapsed(event.newValue===null?Boolean(tablet?.matches):event.newValue==='true');
  };
  tablet?.addEventListener('change',sync);
  window.addEventListener('storage',onStorage);
  return()=>{window.removeEventListener('storage',onStorage);tablet?.removeEventListener('change',sync)};
 },[tabletOverview]);
 const toggle=()=>{
  const next=!collapsed;
  setCollapsed(next);
  try{window.localStorage.setItem(SIDEBAR_PREFERENCE_KEY,String(next))}catch{/* Keep the control usable without persistence. */}
 };
 return{collapsed,toggle};
}

export function SidebarToggle({collapsed,onToggle}:{collapsed:boolean;onToggle:()=>void}){
 const label=collapsed?'Open navigation':'Collapse navigation';
 return <button type="button" className={styles.toggle} aria-label={label} title={label} aria-controls={SIDEBAR_ID} aria-expanded={!collapsed} onClick={onToggle}>
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d={collapsed?'M3 4h10M3 8h10M3 12h10':'m10 3-5 5 5 5'}/></svg>
  {collapsed&&<span>Menu</span>}
 </button>;
}
