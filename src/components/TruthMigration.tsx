"use client";

import {useLayoutEffect} from "react";

const STORAGE_KEY="houseos-v0.1-runtime";
const MIGRATION_KEY="houseos-truth-migration-v1";
const legacyExceptionIds=new Set(["EX-ROOM-room-23","EX-EVENT-sound","EX-GUEST-gi-101","EX-CASH-cr-018"]);
const legacyPaymentIds=new Set(["PR-042","PR-043"]);
const legacyCashIds=new Set(["CR-018"]);
const legacyGuestIds=new Set(["GI-101"]);
const legacyAuditIds=new Set(["AU-001","AU-002","AU-003","AU-004","AU-005","AU-006"]);
const legacyAuditCheckIds=new Set(["SA-23","SA-B3","SA-SND","SA-C18"]);

type Row={id?:string;source?:string};

export function TruthMigration(){
  useLayoutEffect(()=>{
    if(window.localStorage.getItem(MIGRATION_KEY))return;
    try{
      const raw=window.localStorage.getItem(STORAGE_KEY);
      if(raw){
        const parsed=JSON.parse(raw) as Record<string,unknown>;
        const legacyDate=parsed.operatingDate==="2026-08-14";
        const filterRows=(key:string,test:(row:Row)=>boolean)=>{const rows=parsed[key];if(Array.isArray(rows))parsed[key]=rows.filter(row=>!test((row??{}) as Row))};
        filterRows("tasks",row=>row.source==="SEED");
        filterRows("exceptions",row=>Boolean(row.id&&legacyExceptionIds.has(row.id)));
        filterRows("payments",row=>Boolean(row.id&&legacyPaymentIds.has(row.id)));
        filterRows("cashRequests",row=>Boolean(row.id&&legacyCashIds.has(row.id)));
        filterRows("guestCases",row=>Boolean(row.id&&legacyGuestIds.has(row.id)));
        filterRows("auditTrail",row=>Boolean(row.id&&legacyAuditIds.has(row.id)));
        filterRows("standardAudits",row=>Boolean(row.id&&legacyAuditCheckIds.has(row.id)));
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
    window.localStorage.setItem(MIGRATION_KEY,new Date().toISOString());
  },[]);
  return null;
}
