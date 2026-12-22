import {birthdayReady} from '@/domain/house-preflights';
import {guestMomentKey} from '@/domain/guest-moments';
import type {BookedBirthday} from '@/domain/booked-birthdays';
import type {RuntimeState} from '@/domain/types';
import {readGuestMoments} from './guest-moment-store';
import {readSharedDocumentFields} from './house-store';

/** Project only the boolean onto already-authorized birthday rows. No plan or task details leave the server. */
export async function withBirthdayReadiness(rows:BookedBirthday[]|undefined,date:string,existingTasks?:RuntimeState['tasks']){
 if(!rows?.some(g=>g.birthdayDate===date))return rows;
 try{
  const {state}=await readGuestMoments();
  const record=(g:BookedBirthday)=>state[guestMomentKey(g.reservationID,g.guestID,g.guestName)];
  const needsTasks=rows.some(g=>g.birthdayDate===date&&record(g)?.status==='AUTHORIZED');
  const tasks=existingTasks??(needsTasks?(await readSharedDocumentFields('house',['tasks']))?.state as Partial<RuntimeState>|undefined:undefined)?.tasks??[];
  return rows.map(g=>g.birthdayDate===date?{...g,preflightReady:birthdayReady(g,record(g),tasks)}:g);
 }catch{return rows.map(g=>({...g,preflightReady:false}))}
}
