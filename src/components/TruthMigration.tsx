"use client";

import {useLayoutEffect} from "react";

const STORAGE_KEY="houseos-v0.1-runtime";
const TOOLS_STORAGE_KEY="houseos-tools-v3";
const MIGRATION_KEY="houseos-truth-migration-v3";
const legacyExceptionIds=new Set(["EX-ROOM-room-23","EX-EVENT-sound","EX-GUEST-gi-101","EX-CASH-cr-018"]);
const legacyPaymentIds=new Set(["PR-042","PR-043"]);
const legacyCashIds=new Set(["CR-018"]);
const legacyGuestIds=new Set(["GI-101"]);
const legacyAuditIds=new Set(["AU-001","AU-002","AU-003","AU-004","AU-005","AU-006"]);
const legacyAuditCheckIds=new Set(["SA-23","SA-B3","SA-SND","SA-C18"]);
const legacyCalendarIds=new Set(["friday-party","quiet-hours"]);
const legacyPlanIds=new Set(["plan-friday-party"]);
const legacyMarketingIds=new Set(["mk-friday-brief","mk-friday-reminder","mk-friday-capture"]);
const knownPeople:Record<string,{name:string;userCode:string}>={
 "person-jair":{name:"Jair",userCode:"04"},"person-cassius":{name:"Cassius",userCode:"05"},"person-ivanna":{name:"Ivanna",userCode:"06"},"person-ellie":{name:"Ellie",userCode:"07"},"person-tanya":{name:"Tanya",userCode:"08"},"person-lucas":{name:"Lucas",userCode:"09"},"person-riva":{name:"Riva",userCode:"10"},"person-kath":{name:"Kath",userCode:"11"},"person-shamed":{name:"Shamed",userCode:"12"},"person-sham":{name:"Sham",userCode:"13"},"person-yoann":{name:"Yoann",userCode:"14"},"person-lucas-b":{name:"Lucas B",userCode:"15"},"person-michael":{name:"Michael",userCode:"16"},"person-victoria":{name:"Victoria",userCode:"17"},"person-huichi":{name:"Huichi",userCode:"18"},"person-arianna":{name:"Arianna",userCode:"19"},"person-nils":{name:"Nils",userCode:"20"},
};

type Row={id?:string;source?:string;name?:string;userCode?:string};

function filterArray(parsed:Record<string,unknown>,key:string,test:(row:Row)=>boolean){
  const rows=parsed[key];
  if(Array.isArray(rows))parsed[key]=rows.filter(row=>!test((row??{}) as Row));
}
function repairPeople(parsed:Record<string,unknown>){
 const people=parsed.people;if(Array.isArray(people))parsed.people=people.map(raw=>{const row=(raw&&typeof raw==="object"&&!Array.isArray(raw)?raw:{}) as Row&Record<string,unknown>,known=row.id?knownPeople[row.id]:undefined;if(!known)return row;return{...row,name:typeof row.name==="string"&&row.name.trim()?row.name:known.name,userCode:typeof row.userCode==="string"&&/^\d{2}$/.test(row.userCode)?row.userCode:known.userCode};});
 if(!Array.isArray(parsed.retiredUserCodes))parsed.retiredUserCodes=[];
}
function repairToolsCache(key:string){
 try{const raw=window.localStorage.getItem(key);if(!raw)return;const parsed=JSON.parse(raw) as Record<string,unknown>;repairPeople(parsed);window.localStorage.setItem(key,JSON.stringify(parsed));}catch{window.localStorage.removeItem(key);}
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
      window.localStorage.removeItem(STORAGE_KEY);
    }

    try{
      const raw=window.localStorage.getItem(TOOLS_STORAGE_KEY);
      if(raw){
        const parsed=JSON.parse(raw) as Record<string,unknown>;
        filterArray(parsed,"scheduleAssignments",row=>Boolean(row.id&&!row.id.startsWith("SCH-")));
        filterArray(parsed,"calendarEvents",row=>Boolean(row.id&&(row.id.startsWith("activity-")||legacyCalendarIds.has(row.id))));
        filterArray(parsed,"eventPlans",row=>Boolean(row.id&&legacyPlanIds.has(row.id)));
        filterArray(parsed,"marketingItems",row=>Boolean(row.id&&legacyMarketingIds.has(row.id)));
        filterArray(parsed,"maintenanceTickets",row=>Boolean(row.id&&/^MT-\d{3}$/.test(row.id)));
        parsed.scheduleStatus="DRAFT";
        repairPeople(parsed);
        window.localStorage.setItem(TOOLS_STORAGE_KEY,JSON.stringify(parsed));
      }
    }catch{
      window.localStorage.removeItem(TOOLS_STORAGE_KEY);
    }

    repairToolsCache(`${TOOLS_STORAGE_KEY}:pending:tools`);
    window.localStorage.setItem(MIGRATION_KEY,new Date().toISOString());
  },[]);
  return null;
}
