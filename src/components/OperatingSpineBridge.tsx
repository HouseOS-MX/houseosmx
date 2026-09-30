"use client";

import {useEffect,useMemo,useState} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import type {OperatingRosterAssignment} from "@/domain/types";

const rosterSignature=(rows:OperatingRosterAssignment[])=>rows
  .map(a=>`${a.id}|${a.date}|${a.function}|${a.position}|${a.person}|${a.start}|${a.end}|${a.endDate||""}|${a.location}`)
  .sort()
  .join("~");

export function OperatingSpineBridge(){
  const {state:tools}=useToolsRuntime();
  const {state:house,publishRoster}=useHouseRuntime();
  const [hydrated,setHydrated]=useState(false);

  const publishedAssignments=useMemo<OperatingRosterAssignment[]>(()=>tools.scheduleAssignments
    .filter(a=>a.status==="PUBLISHED")
    .map(a=>({id:a.id,date:a.date,function:a.function,position:a.position,person:a.person,personId:a.personId,start:a.start,end:a.end,endDate:a.endDate,location:a.location,notes:a.notes})),[tools.scheduleAssignments]);

  const toolsSignature=useMemo(()=>rosterSignature(publishedAssignments),[publishedAssignments]);
  const houseSignature=useMemo(()=>rosterSignature(house.publishedRoster?.assignments??[]),[house.publishedRoster]);

  // Both providers restore local state in mount effects. Waiting one committed render
  // prevents the bridge from treating their initial seed values as authoritative and
  // republishing the roster before saved execution state has hydrated.
  useEffect(()=>{setHydrated(true)},[]);

  useEffect(()=>{
    if(!hydrated||tools.scheduleStatus!=="PUBLISHED"||!publishedAssignments.length||toolsSignature===houseSignature)return;
    const dates=publishedAssignments.map(a=>a.date).sort();
    publishRoster({weekStart:dates[0]??house.operatingDate,publishedAt:new Date().toISOString(),assignments:publishedAssignments});
  },[hydrated,tools.scheduleStatus,publishedAssignments,toolsSignature,houseSignature,house.operatingDate,publishRoster]);

  return null;
}
