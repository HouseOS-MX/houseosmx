"use client";
import {useEffect,useMemo} from "react";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {useToolsRuntime} from "@/components/ToolsRuntime";
import {publishedRosterView} from "@/domain/published-roster-view";

export function OperatingSpineBridge(){
 const {state:tools,sync:toolsSync}=useToolsRuntime();
 const {state:house,sync:houseSync,setRosterView}=useHouseRuntime();
 const roster=useMemo(()=>publishedRosterView(tools,toolsSync.updatedAt),[tools,toolsSync.updatedAt]);
 useEffect(()=>{
  if(toolsSync.status!=="SYNCED"||houseSync.status!=="SYNCED")return;
  if(JSON.stringify(roster)!==JSON.stringify(house.publishedRoster))setRosterView(roster);
 },[roster,house.publishedRoster,toolsSync.status,houseSync.status,setRosterView]);
 return null;
}