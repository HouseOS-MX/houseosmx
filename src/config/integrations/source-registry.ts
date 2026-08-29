export type SourceState="LIVE"|"PARTIAL"|"NOT_AVAILABLE_YET";

export type SourceKey=
  |"CLOUDBEDS_PMS"
  |"CLOUDBEDS_REPORTING"
  |"CLOUDBEDS_ACCOUNTING"
  |"HOUSE_OS_USER_INPUT"
  |"PARROT"
  |"DIAMO";

export type SourceDefinition={
  key:SourceKey;
  label:string;
  state:SourceState;
  authoritativeFor:string[];
  notes:string;
};

export const NOT_AVAILABLE_YET="Not available yet";

export const sourceRegistry:Record<SourceKey,SourceDefinition>={
  CLOUDBEDS_PMS:{
    key:"CLOUDBEDS_PMS",label:"Cloudbeds PMS",state:"LIVE",
    authoritativeFor:["reservations","arrivals","departures","room assignment","housekeeping status","live occupancy"],
    notes:"Use only values returned by Cloudbeds. Never substitute prototype inventory or booking-channel assumptions.",
  },
  CLOUDBEDS_REPORTING:{
    key:"CLOUDBEDS_REPORTING",label:"Cloudbeds Reporting",state:"LIVE",
    authoritativeFor:["ADR","RevPAR","reporting occupancy","room revenue","total revenue","month-to-date reporting"],
    notes:"Management reporting values must reconcile to Cloudbeds reporting definitions.",
  },
  CLOUDBEDS_ACCOUNTING:{
    key:"CLOUDBEDS_ACCOUNTING",label:"Cloudbeds Accounting",state:"LIVE",
    authoritativeFor:["cash collected","refunds","payment mix","raw ledger diagnostics"],
    notes:"Accounting is cash and ledger truth; unreconciled ledger revenue is diagnostic only.",
  },
  HOUSE_OS_USER_INPUT:{
    key:"HOUSE_OS_USER_INPUT",label:"House OS recorded data",state:"PARTIAL",
    authoritativeFor:["verified user-entered operational records"],
    notes:"Only persisted records created by an identified user may be presented as real. Seed/demo state must never be promoted as operating truth.",
  },
  PARROT:{
    key:"PARROT",label:"Parrot",state:"NOT_AVAILABLE_YET",
    authoritativeFor:["guest communications and messaging-derived intelligence once connected"],
    notes:"Show Not available yet until the integration is connected and validated.",
  },
  DIAMO:{
    key:"DIAMO",label:"Diamo",state:"NOT_AVAILABLE_YET",
    authoritativeFor:["pricing","pickup","pace","market-position intelligence once connected"],
    notes:"Show Not available yet until production data access is confirmed.",
  },
};

export function sourceLabel(key:SourceKey){return sourceRegistry[key].label}
export function sourceAvailable(key:SourceKey){return sourceRegistry[key].state==="LIVE"}

// System-wide truth rule:
// 1. Connected + authoritative -> show the real value and its source.
// 2. Missing / unvalidated -> show Not available yet.
// 3. Never fabricate, estimate, seed or infer a production value merely to fill UI space.
