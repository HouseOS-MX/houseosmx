'use client';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import type {CloudbedsWorkQueue,CloudbedsWorkState} from '@/domain/cloudbeds-work';
import {roomMoveDestinationExceptions} from '@/domain/room-move-handoff';

export function FrontDeskRoomMoveDestinations({queue,work,current,blocked,roomControls,rooms={}}:{queue:CloudbedsWorkQueue|null;work:Record<string,CloudbedsWorkState>;current:boolean;blocked:ReadonlySet<string>;roomControls:Record<string,{status?:string}>;rooms?:Record<string,string>}){
 const {profile,verification}=useAccessSession();
 if(verification!=='AUTHENTICATED'||!profile||!hasPropertyAccess(profile,'8335835769864192')||!hasPermission(profile,'FRONT_DESK_VIEW')||!hasPermission(profile,'GUEST_VIEW'))return null;
 const exceptions=queue?roomMoveDestinationExceptions(queue,work,blocked,roomControls,rooms):null;
 if(exceptions===null||!current&&!exceptions.length)return <section className="card" aria-label="Room-move destination source"><p role="status">Room-move destination evidence is unconfirmed. No empty result or bed readiness is inferred.</p></section>;
 if(!exceptions.length)return null;
 return <section className="card" aria-label="Room-move destination exceptions"><div className="cardhead"><h3>Destination bed exceptions</h3><span>{current?exceptions.length:'UNCONFIRMED'}</span></div>{!current&&<p role="alert">Current source is unavailable. These retained exceptions do not confirm present occupancy or readiness.</p>}{exceptions.map(row=><div className="fd-guest-row311" key={`${row.moveId}:${row.unitId}`}><div><b>{row.label} · {row.guestName}</b><p>{row.reason}</p><small>Cloudbeds assignment change · {row.changedAt} · destination, not vacated-bed Cleaning work</small></div></div>)}<a className="fd-link311" href="/operations/housekeeping">Open current bed work →</a></section>;
}
