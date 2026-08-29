"use client";

import {useLayoutEffect} from "react";

const STORAGE_KEY="houseos-v0.1-runtime";
const TOOLS_STORAGE_KEY="houseos-tools-v3";
const MIGRATION_KEY="houseos-truth-migration-v2";
const legacyExceptionIds=new Set(["EX-ROOM-room-23","EX-EVENT-sound","EX-GUEST-gi-101","EX-CASH-cr-018"]);
const legacyPaymentIds=new Set(["PR-042","PR-043"]);
const legacyCashIds=new Set(["CR-018"]);
const legacyGuestIds=new Set(["GI-101"]);
const legacyAuditIds=new Set(["AU-001","AU-002","AU-003","AU-004","AU-005","AU-006"]);
const legacyAuditCheckIds=new Set(["SA-23","SA-B3","SA-SND","SA-C18"]);
const legacyCalendarIds=new Set(["friday-party","quiet-hours"]);
const legacyPlanIds=new Set(["plan-friday-party"]);
const legacyMarketingIds=new Set(["mk-friday-brief","mk-friday-reminder","mk-friday-capture"]);

type Row={id?:string;source?:string};

function filterArray(parsed:Record<string,unknown>,key:string,test:(row:Row)=>boolean){
  const rows=parsed[key];
  if(Array.isArray(rows))parsed[key]=rows.filter(row=>!test((row??{}) as Row));
}

export function TruthMigration(){
  useLayoutEffect(()=>{
    if(window.localStorage.getItem(MIGRATION_KEY))return;

    try{
      const raw=window.localStorage.getItem(STORAGE_KEY);
      if(raw){
        const parsed=JSON.parse(raw) as Record<string,unknown>;
        const legacyDate=parsed.operatingDate==="2026-08-14";
        filterArray(parsed,"tasks",row=>row.source==="SEED");
        filterArray(parsed,"exceptions",row=>Boolean(row.id&&legacyExceptionIds.has(row.id)));
        filterArray(parsed,"payments",row=>Boolean(row.id&&legacyPaymentIds.has(row.id)));
        filterArray(parsed,"cashRequests",row=>Boolean(row.id&&legacyCashIds.has(row.id)));
        filterArray(parsed,"guestCases",row=>Boolean(row.id&&legacyGuestIds.has(row.id)));
        filterArray(parsed,"auditTrail",row=>Boolean(row.id&&legacyAuditIds.has(row.id)));
        filterArray(parsed,"standardAudits",row=>Boolean(row.id&&legacyAuditCheckIds.has(row.id)));
        if(legacyDate){
          delete parsed.operatingDate;
          parsed.simulation={minute:0,playing:false,scenario:"NORMAL",occupiedBeds:0,turnoverUnits:0,cleaningRequiredHours:0,cleaningAvailableHours:0,generatedPlan:false,populatedChecklists:false};
          parsed.simulationRoomSignals={};
          parsed.simulationEventSignals={};
          parsed.eventItems=[];
          parsed.eventPreflight={};
          parsed.cashSources={RECEPTION_DRAWER:0,BAR_DRAWER:0,PETTY_CASH:0};
          parsed.rooms={};
        }
        window.localStorage.setItem(STORAGE_KEY,JSON.stringify(parsed));
      }
    }catch{
      // A corrupt legacy prototype cache is safer to discard than to display as truth.
      window.localStorage.removeItem(STORAGE_KEY);
    }

    try{
      const raw=window.localStorage.getItem(TOOLS_STORAGE_KEY);
      if(raw){
        const parsed=JSON.parse(raw) as Record<string,unknown>;
        // Keep records created through the tools (SCH/EVT/MK/MT/EXP generated IDs),
        // while removing known prototype transactions that shipped as if current.
        filterArray(parsed,"scheduleAssignments",row=>Boolean(row.id&&!row.id.startsWith("SCH-")));
        filterArray(parsed,"calendarEvents",row=>Boolean(row.id&&(row.id.startsWith("activity-")||legacyCalendarIds.has(row.id))));
        filterArray(parsed,"eventPlans",row=>Boolean(row.id&&legacyPlanIds.has(row.id)));
        filterArray(parsed,"marketingItems",row=>Boolean(row.id&&legacyMarketingIds.has(row.id)));
        filterArray(parsed,"maintenanceTickets",row=>Boolean(row.id&&/^MT-\d{3}$/.test(row.id)));
        parsed.scheduleStatus="DRAFT";
        window.localStorage.setItem(TOOLS_STORAGE_KEY,JSON.stringify(parsed));
      }
    }catch{
      window.localStorage.removeItem(TOOLS_STORAGE_KEY);
    }

    window.localStorage.setItem(MIGRATION_KEY,new Date().toISOString());
  },[]);
  return null;
}
