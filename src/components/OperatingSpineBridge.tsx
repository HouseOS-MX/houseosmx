"use client";

import {useEffect,useMemo,useRef,useState} from "react";
import {usePathname} from 'next/navigation';
import {getClientSecuritySnapshot} from '@/lib/client-security-context';
import {useAccessSession} from '@/components/AccessGate';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {useHouseRuntime} from "@/components/HouseRuntime";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import type {OperatingRosterAssignment} from "@/domain/types";

const rosterSignature=(rows:OperatingRosterAssignment[])=>rows
  .map(a=>JSON.stringify([a.id,a.date,a.function,a.position,a.person,a.personId??null,a.start,a.end,a.endDate??null,a.location,a.notes??null]))
  .sort()
  .join("~");

export function OperatingSpineBridge(){
  // The Bar dashboard consumes published staffing. Its independent edits never
  // require mirroring Schedule into House. Leave passive revision polling active.
  const path=usePathname();
  const barDashboard=path==='/operations/bar'||path==='/operations/bar/';
  const {profile}=useAccessSession();
  const {state:tools,sync:toolsSync}=useToolsRuntime();
  const {state:house,sync:houseSync,publishRoster}=useHouseRuntime();
  const [hydrated,setHydrated]=useState(false);
  const attemptedIntent=useRef<string|null>(null);

  const publishedAssignments=useMemo<OperatingRosterAssignment[]>(()=>tools.scheduleAssignments
    .filter(a=>a.status==="PUBLISHED")
    .map(a=>({id:a.id,date:a.date,function:a.function,position:a.position,person:a.person,personId:a.personId,start:a.start,end:a.end,endDate:a.endDate,location:a.location,notes:a.notes})),[tools.scheduleAssignments]);

  const toolsSignature=useMemo(()=>rosterSignature(publishedAssignments),[publishedAssignments]);
  const houseSignature=useMemo(()=>rosterSignature(house.publishedRoster?.assignments??[]),[house.publishedRoster]);
  const publicationSignature=JSON.stringify(Object.entries(tools.schedulePublications??{}).map(([week,row])=>[week,row.status,row.publishedAt??null,row.publishedBy??null]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
  const security=getClientSecuritySnapshot();
  const intent=JSON.stringify([security.identity,security.resetVersion,toolsSignature,publicationSignature]);
  // Own/department Schedule projections are not whole-House roster truth.
  // Match the existing full-property read grants and House roster write grants;
  // this suppresses a derived write, without granting or changing any authority.
  const wholeRosterSource=Boolean(profile&&hasPropertyAccess(profile,'8335835769864192')
    &&(['TOOLS','TOOLS_SCHEDULE','SCHEDULE_PROPERTY_VIEW'] as const).some(permission=>hasPermission(profile,permission))
    &&(['OPERATIONS_VIEW','SHIFT_EXECUTION'] as const).some(permission=>hasPermission(profile,permission)));

  // Both providers restore local state in mount effects. Waiting one committed render
  // prevents the bridge from treating their initial seed values as authoritative and
  // republishing the roster before saved execution state has hydrated.
  useEffect(()=>{setHydrated(true)},[]);

  useEffect(()=>{
    if(barDashboard||!hydrated||!wholeRosterSource||security.phase!=='VERIFIED'||toolsSync.status!=='SYNCED'||houseSync.status!=='SYNCED'||tools.scheduleStatus!=="PUBLISHED"||!publishedAssignments.length||toolsSignature===houseSignature||attemptedIntent.current===intent)return;
    // Fence before calling the writer: sync feedback/callback identity changes
    // cannot replay the same rejected or ambiguous automatic intent. Genuine
    // assignment/publication or verified account changes produce a new intent.
    attemptedIntent.current=intent;
    const dates=publishedAssignments.map(a=>a.date).sort();
    publishRoster({weekStart:dates[0]??house.operatingDate,publishedAt:new Date().toISOString(),assignments:publishedAssignments});
  },[barDashboard,hydrated,wholeRosterSource,security.phase,toolsSync.status,houseSync.status,tools.scheduleStatus,publishedAssignments,toolsSignature,houseSignature,publicationSignature,intent,house.operatingDate,publishRoster]);

  return null;
}
