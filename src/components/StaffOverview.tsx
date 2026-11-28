'use client';
import {useEffect,useState} from 'react';
import {useAccessSession} from './AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {clientSecurityIdentity} from '@/lib/client-security-context';
import {useDobDetails} from '@/lib/use-dob-details';
import {DobDetailDialog} from './BirthdayCoverageBridge';
import ContextualHandover from './ContextualHandover';
import {PageHeader} from './Primitives';
import {HouseGuestExperienceSnapshotProvider} from './HouseGuestExperiencePulse';
import {OverviewOperationalSurface,useOperationalOverview} from './OverviewOperationalSurface';
import {teamExperienceShiftState,useTeamExperienceScreen} from '@/lib/use-team-experience-screen';

export function StaffOverviewPage(){
 const {source,weather,allowed,calendarDate}=useOperationalOverview('staff'),data=source.value??undefined;
 const {user,profile,verification}=useAccessSession();
 // Staff admission permits aggregates, not private guest identities. Reuse the
 // existing DOB endpoint's property and GUEST_VIEW authority for this action.
 const detailAllowed=allowed&&verification==='AUTHENTICATED'&&!!profile&&hasPropertyAccess(profile,'8335835769864192')&&hasPermission(profile,'GUEST_VIEW');
 const detailScope=JSON.stringify([clientSecurityIdentity(user,profile),calendarDate,detailAllowed]);
 const [openScope,setOpenScope]=useState<string|null>(null),open=detailAllowed&&openScope===detailScope;
 const details=useDobDetails({open,enabled:detailAllowed,scope:detailScope,date:calendarDate,referenceCoverage:{dobCoverage:data?.context.data?.dobCoverage}});
 useEffect(()=>{setOpenScope(null)},[detailScope]);
 useEffect(()=>{
  if(!open)return;
  const previous=document.activeElement as HTMLElement|null;
  const panel=document.getElementById('dob-gap-title')?.closest('[role="dialog"]');
  panel?.querySelector<HTMLButtonElement>('[aria-label="Close DOB data gaps"]')?.focus();
  const key=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){event.preventDefault();setOpenScope(null);return;}
   if(event.key!=='Tab'||!panel)return;
   const controls=Array.from(panel.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input,select,textarea,summary,[tabindex="0"]')).filter(node=>node.getClientRects().length>0);
   const first=controls[0],last=controls[controls.length-1];
   if(first&&(!panel.contains(document.activeElement)||event.shiftKey&&document.activeElement===first)){event.preventDefault();(event.shiftKey?last:first).focus();}
   else if(last&&!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  };
  window.addEventListener('keydown',key);
  return()=>{window.removeEventListener('keydown',key);if(previous?.isConnected)previous.focus()};
 },[open]);
 const timing=teamExperienceShiftState(allowed,data,source.latestAttempt);useTeamExperienceScreen('SHIFT',timing.usable,timing.unavailable);
 if(!allowed)return <div className="page"><section className="card"><h1>Staff overview</h1><p role="status">Protected information cleared. Current property authorization must be verified.</p></section></div>;
 return <HouseGuestExperienceSnapshotProvider section={data?.pendingSections?.includes('experience')?undefined:data?.experience}><div className="page overview311"><PageHeader eyebrow="House command · live context + closed comparison" title="Staff overview" right={<>TODAY = OPERATE · YESTERDAY = LEARN<br/>Cloudbeds + House OS + House Calendar · {data?.operatingDateConfirmed?data.operatingDate:source.latestAttempt===null?'Loading operating date…':'Operating date unavailable'}</>}/><ContextualHandover context="personal"/><OverviewOperationalSurface surface="staff" data={data} source={source} weather={weather} onOpenDobDetails={detailAllowed?()=>setOpenScope(detailScope):undefined}/>{open&&<DobDetailDialog detail={details.detail} loading={details.loading} error={details.error} refreshDisabled={details.denied} onClose={()=>setOpenScope(null)} onRefresh={details.refresh}/>}</div></HouseGuestExperienceSnapshotProvider>;
}
