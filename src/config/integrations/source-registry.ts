export type SourceState="LIVE"|"PARTIAL"|"NOT_AVAILABLE_YET";
export type FreshnessState="LIVE"|"STALE"|"PARTIAL"|"UNAVAILABLE";

export type SourceKey=
  |"CLOUDBEDS_PMS"
  |"CLOUDBEDS_REPORTING"
  |"CLOUDBEDS_ACCOUNTING"
  |"HOUSE_OS_USER_INPUT"
  |"HOUSE_OS_DATABASE"
  |"PARROT"
  |"WHATSAPP"
  |"DIAMO";

export type SourceDefinition={
  key:SourceKey;
  label:string;
  state:SourceState;
  authoritativeFor:string[];
  notes:string;
  expectedFreshnessSeconds?:number;
};

export type DataProvenance={
  source:SourceKey;
  retrievedAt:string|null;
  serviceDate?:string|null;
  status:FreshnessState;
  ageSeconds:number|null;
  note?:string;
};

export const NOT_AVAILABLE_YET="Not available yet";

export const sourceRegistry:Record<SourceKey,SourceDefinition>={
  CLOUDBEDS_PMS:{key:"CLOUDBEDS_PMS",label:"Cloudbeds PMS",state:"LIVE",authoritativeFor:["reservations","arrivals","departures","room assignment","housekeeping status","live occupancy","reservation source","reservation balance"],notes:"Use only values returned by Cloudbeds. Never substitute prototype inventory or booking-channel assumptions.",expectedFreshnessSeconds:180},
  CLOUDBEDS_REPORTING:{key:"CLOUDBEDS_REPORTING",label:"Cloudbeds Reporting",state:"LIVE",authoritativeFor:["ADR","RevPAR","reporting occupancy","room revenue","total revenue","month-to-date reporting","forward production"],notes:"Management reporting values must reconcile to Cloudbeds reporting definitions.",expectedFreshnessSeconds:900},
  CLOUDBEDS_ACCOUNTING:{key:"CLOUDBEDS_ACCOUNTING",label:"Cloudbeds Accounting",state:"LIVE",authoritativeFor:["cash collected","refunds","payment mix","deposit balance","raw ledger diagnostics"],notes:"Accounting is cash and ledger truth; unreconciled ledger revenue is diagnostic only.",expectedFreshnessSeconds:900},
  HOUSE_OS_USER_INPUT:{key:"HOUSE_OS_USER_INPUT",label:"House OS recorded data",state:"PARTIAL",authoritativeFor:["verified user-entered operational records"],notes:"Only persisted records created by an identified user may be presented as real. Seed/demo state must never be promoted as operating truth.",expectedFreshnessSeconds:120},
  HOUSE_OS_DATABASE:{key:"HOUSE_OS_DATABASE",label:"House OS managed database",state:"LIVE",authoritativeFor:["shared operational state","users","sessions","handover continuity","control acknowledgements","access assignments","audit ledger"],notes:"Hosted House OS requires managed storage; local SQLite is a development fallback only.",expectedFreshnessSeconds:30},
  PARROT:{key:"PARROT",label:"Parrot",state:"NOT_AVAILABLE_YET",authoritativeFor:["guest communications and messaging-derived intelligence once connected"],notes:"Adapter boundary is reserved. Show Not available yet until the integration is connected and validated."},
  WHATSAPP:{key:"WHATSAPP",label:"WhatsApp",state:"NOT_AVAILABLE_YET",authoritativeFor:["operational notification delivery and approved guest/staff messaging once connected"],notes:"Escalations exist inside House OS today. WhatsApp delivery remains pending and must never be represented as sent before the adapter is live."},
  DIAMO:{key:"DIAMO",label:"Diamo",state:"NOT_AVAILABLE_YET",authoritativeFor:["pricing","pickup","pace","market-position intelligence once connected"],notes:"Adapter boundary is reserved. Show Not available yet until production data access is confirmed."},
};

export function sourceLabel(key:SourceKey){return sourceRegistry[key].label}
export function sourceAvailable(key:SourceKey){return sourceRegistry[key].state==="LIVE"}
export function provenance(source:SourceKey,retrievedAt:string|null,serviceDate?:string|null,override?:FreshnessState,note?:string):DataProvenance{
  if(!retrievedAt)return{source,retrievedAt:null,serviceDate,status:override||"UNAVAILABLE",ageSeconds:null,note};
  const ageSeconds=Math.max(0,Math.round((Date.now()-new Date(retrievedAt).getTime())/1000));
  const expected=sourceRegistry[source].expectedFreshnessSeconds;
  const status=override||(expected!==undefined&&ageSeconds>expected?"STALE":"LIVE");
  return{source,retrievedAt,serviceDate,status,ageSeconds,note};
}

// System-wide truth rule:
// 1. Connected + authoritative -> show the real value, source, service date and freshness.
// 2. Missing / unvalidated -> show Not available yet.
// 3. Never fabricate, estimate, seed or infer a production value merely to fill UI space.
