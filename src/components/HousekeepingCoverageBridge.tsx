"use client";

import {useEffect,useMemo,useState} from "react";
import {createPortal} from "react-dom";
import {usePathname} from "next/navigation";
import {useHouseRuntime} from "@/components/HouseRuntime";
import {useToolsRuntime} from "@/components/ToolsRuntime";

const timeMinutes=(value:string)=>{const [hour,minute]=value.split(":").map(Number);return Number.isFinite(hour)&&Number.isFinite(minute)?hour*60+minute:0};

export function HousekeepingCoverageBridge(){
  const pathname=usePathname();
  const {state}=useHouseRuntime();
  const {state:tools}=useToolsRuntime();
  const [host,setHost]=useState<HTMLElement|null>(null);

  useEffect(()=>{
    if(pathname!=="/operations/housekeeping"){setHost(null);return;}
    let disposed=false;
    let frame=0;
    const mount=()=>{
      if(disposed)return;
      const page=document.querySelector(".housekeeping311");
      const workbench=page?.querySelector(".hk-workbench311");
      if(!page||!workbench){frame=window.requestAnimationFrame(mount);return;}
      const existing=page.querySelector<HTMLElement>(".hk-coverage-host311");
      if(existing){setHost(existing);return;}
      const node=document.createElement("div");
      node.className="hk-coverage-host311";
      workbench.parentNode?.insertBefore(node,workbench);
      setHost(node);
    };
    mount();
    return()=>{disposed=true;if(frame)window.cancelAnimationFrame(frame);setHost(current=>{current?.remove();return null})};
  },[pathname]);

  const operatingDate=state.operatingDate;
  const cleaningAssignments=useMemo(()=>tools.scheduleAssignments.filter(assignment=>assignment.date===operatingDate&&assignment.status==="PUBLISHED"&&assignment.function==="Cleaning").sort((a,b)=>a.start.localeCompare(b.start)),[tools.scheduleAssignments,operatingDate]);
  const nowParts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Mexico_City",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
  const nowMinutes=(Number(nowParts.find(part=>part.type==="hour")?.value||0)*60)+Number(nowParts.find(part=>part.type==="minute")?.value||0);
  const assignmentIsActive=(assignment:(typeof cleaningAssignments)[number])=>{const start=timeMinutes(assignment.start);const end=timeMinutes(assignment.end);return end>start?nowMinutes>=start&&nowMinutes<end:nowMinutes>=start||nowMinutes<end};
  const activeAssignments=cleaningAssignments.filter(assignmentIsActive);
  const leadAssignments=cleaningAssignments.filter(assignment=>/(lead|supervisor|manager|head)/i.test(assignment.position));
  const activeLead=leadAssignments.find(assignmentIsActive);
  const scheduledLead=activeLead||leadAssignments[0];
  const activeTeam=[...new Set(activeAssignments.map(assignment=>assignment.person))];
  const todayTeam=[...new Set(cleaningAssignments.map(assignment=>assignment.person))];

  if(pathname!=="/operations/housekeeping"||!host)return null;

  return createPortal(
    <section className="card hk-coverage311">
      <div className="cardhead"><h3>Housekeeping coverage</h3><span>{tools.scheduleStatus==="PUBLISHED"?`TODAY · PUBLISHED SCHEDULE · ${operatingDate}`:`TODAY · SCHEDULE ${tools.scheduleStatus}`}</span></div>
      <div className="hk-coverage-grid311">
        <div className="hk-coverage-cell311 hk-coverage-lead311"><span>Responsible for housekeeping</span><b>{scheduledLead?scheduledLead.person:"Not assigned"}</b><small>{scheduledLead?`${scheduledLead.position} · ${scheduledLead.start}–${scheduledLead.end}${activeLead?" · on shift now":" · not on shift now"}`:"No published Cleaning lead / supervisor assignment yet"}</small></div>
        <div className="hk-coverage-cell311"><span>Team on shift now</span><b>{activeTeam.length?activeTeam.join(" · "):"No team on shift"}</b><small>{activeAssignments.length?activeAssignments.map(assignment=>`${assignment.person} ${assignment.start}–${assignment.end}`).join(" · "):"No published Cleaning assignment is active at this time"}</small></div>
        <div className="hk-coverage-cell311"><span>Cleaning team today</span><b>{todayTeam.length?todayTeam.join(" · "):"Not assigned"}</b><small>{cleaningAssignments.length?`${cleaningAssignments.length} published Cleaning assignment${cleaningAssignments.length===1?"":"s"} today`:`No published Cleaning assignments for ${operatingDate}`}</small></div>
      </div>
      <div className="hk-coverage-footer311"><span>{activeAssignments.length?`${activeAssignments.length} Cleaning assignment${activeAssignments.length===1?"":"s"} active now`:`Coverage not currently active`}</span><a href="/tools/schedule">Open Schedule →</a></div>
    </section>,
    host
  );
}
