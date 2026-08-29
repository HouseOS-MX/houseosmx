"use client";

import {useEffect,useMemo} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import type {OperatingRosterAssignment} from "@/domain/types";

const rosterSignature=(rows:OperatingRosterAssignment[])=>rows
  .map(a=>`${a.id}|${a.date}|${a.function}|${a.position}|${a.person}|${a.start}|${a.end}|${a.location}`)
  .sort()
  .join("~");

export function OperatingSpineBridge(){
  const {state:tools}=useToolsRuntime();
  const {state:house,publishRoster}=useHouseRuntime();

  const publishedAssignments=useMemo<OperatingRosterAssignment[]>(()=>tools.scheduleAssignments
    .filter(a=>a.status==="PUBLISHED")
    .map(a=>({id:a.id,date:a.date,function:a.function,position:a.position,person:a.person,personId:a.personId,start:a.start,end:a.end,location:a.location,notes:a.notes})),[tools.scheduleAssignments]);

  const toolsSignature=useMemo(()=>rosterSignature(publishedAssignments),[publishedAssignments]);
  const houseSignature=useMemo(()=>rosterSignature(house.publishedRoster?.assignments??[]),[house.publishedRoster]);

  useEffect(()=>{
    if(tools.scheduleStatus!=="PUBLISHED"||!publishedAssignments.length||toolsSignature===houseSignature)return;
    const dates=publishedAssignments.map(a=>a.date).sort();
    publishRoster({weekStart:dates[0]??house.operatingDate,publishedAt:new Date().toISOString(),assignments:publishedAssignments});
  },[tools.scheduleStatus,publishedAssignments,toolsSignature,houseSignature,house.operatingDate,publishRoster]);

  return null;
}
