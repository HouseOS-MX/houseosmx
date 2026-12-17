'use client';
import {useState} from 'react';
import {useAccessSession} from '@/components/AccessGate';
import PersonalHandover from '@/components/PersonalHandover';
import {StaffOverviewPage} from '@/components/StaffOverview';
import {personalHandoverAccess} from '@/domain/handover-context';

export default function PersonalHandoverPage(){
 const {profile}=useAccessSession();
 const [expanded,setExpanded]=useState(false);
 // View-only accounts retain their existing read-only context without shift execution.
 if(!personalHandoverAccess(profile))return <StaffOverviewPage/>;
 return <>
  <PersonalHandover/>
  <div className="page">
   <details className="card" onToggle={event=>setExpanded(event.currentTarget.open)}>
    <summary>Shift details</summary>
    {expanded&&<StaffOverviewPage/>}
   </details>
  </div>
 </>;
}
