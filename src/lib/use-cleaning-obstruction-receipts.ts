'use client';
import {useCallback,useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {RuntimeState} from '@/domain/types';
import type {AccessProfile} from '@/config/access/permissions';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {readCleaningObstructionReceipt,assertNewCleaningReceipt,canonicalObstructionCatchesUp,overlayCleaningObstructionReceipts,type CleaningObstructionReceipt} from '@/domain/cleaning-obstruction-receipt';
import {clientSecurityIdentity,getClientSecuritySnapshot,getServerSecuritySnapshot,isClientSecurityCurrent,subscribeClientSecurity,type ClientSecuritySnapshot} from './client-security-context';
/** Selected-record display receipts never replace a full House snapshot or advance its revision. */
export function useCleaningObstructionReceipts(state:RuntimeState,revision:number,profile:AccessProfile|null,user:{id:string;role:string}){
 const security=useSyncExternalStore(subscribeClientSecurity,getClientSecuritySnapshot,getServerSecuritySnapshot);
 const canRead=Boolean(profile&&(profile.properties==='ALL'||Array.isArray(profile.properties))&&hasPropertyAccess(profile,'8335835769864192')&&(hasPermission(profile,'HOUSEKEEPING_VIEW')||hasPermission(profile,'FRONT_DESK_VIEW')));
 const scope=canRead&&security.phase==='VERIFIED'&&security.identity===clientSecurityIdentity(user,profile)?security.generation:null;
 const [saved,setSaved]=useState<{generation:number;rows:CleaningObstructionReceipt[]}>({generation:-1,rows:[]}),ref=useRef(saved),base=useRef({state,revision});base.current={state,revision};
 const visible=scope===saved.generation?saved.rows.filter(r=>!canonicalObstructionCatchesUp(state,r)):[];
 useEffect(()=>{const current=ref.current,rows=scope===current.generation?current.rows.filter(r=>!canonicalObstructionCatchesUp(state,r)):[];if((scope??-1)!==current.generation||rows.length!==current.rows.length){const next={generation:scope??-1,rows};ref.current=next;setSaved(next);}},[scope,state.cleaningObstructions]);
 const acceptReceipt=useCallback((value:unknown,captured:ClientSecuritySnapshot)=>{
  if(scope===null||scope!==captured.generation||!isClientSecurityCurrent(captured))throw Error('Access changed. Saved receipt was not applied.');
  const receipt=readCleaningObstructionReceipt(value),previous=ref.current.generation===scope?ref.current.rows:[];
  assertNewCleaningReceipt(receipt,base.current.state,base.current.revision,previous);
  if(canonicalObstructionCatchesUp(base.current.state,receipt))return;
  const next={generation:scope,rows:[...previous.filter(r=>r.obstruction.id!==receipt.obstruction.id),receipt]};ref.current=next;setSaved(next);
 },[scope]);
 return{state:overlayCleaningObstructionReceipts(state,visible),acceptReceipt};
}
