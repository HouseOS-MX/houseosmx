import type {SourceKey} from "@/config/integrations/source-registry";

export type DataDomain="OPERATIONS"|"HOUSEKEEPING"|"FINANCE"|"GUEST"|"CONTROL"|"ACCESS"|"AUDIT"|"COMMUNICATIONS"|"REVENUE_INTELLIGENCE";
export type DataContract={key:string;domain:DataDomain;authoritativeSource:SourceKey;canonicalService:string;consumers:string[];writeOwner:string;pendingIntegration?:boolean};

export const dataContracts:DataContract[]=[
  {key:"live_occupancy",domain:"OPERATIONS",authoritativeSource:"CLOUDBEDS_PMS",canonicalService:"cloudbeds-sync:pms-today",consumers:["House overview","Daily briefing","Command center","Financial health","Financial pulse"],writeOwner:"Cloudbeds"},
  {key:"arrivals_departures",domain:"OPERATIONS",authoritativeSource:"CLOUDBEDS_PMS",canonicalService:"cloudbeds-sync:pms-today",consumers:["House overview","Daily briefing","Housekeeping","Command center"],writeOwner:"Cloudbeds"},
  {key:"physical_housekeeping_condition",domain:"HOUSEKEEPING",authoritativeSource:"CLOUDBEDS_PMS",canonicalService:"cloudbeds-sync:pms-today",consumers:["Housekeeping","Living house","Daily briefing","Command center"],writeOwner:"Cloudbeds"},
  {key:"verified_readiness",domain:"HOUSEKEEPING",authoritativeSource:"HOUSE_OS_DATABASE",canonicalService:"shared:housekeeping-YYYY-MM-DD",consumers:["Housekeeping","Living house","Daily briefing","Command center"],writeOwner:"House OS"},
  {key:"adr_revpar_revenue",domain:"FINANCE",authoritativeSource:"CLOUDBEDS_REPORTING",canonicalService:"cloudbeds-sync:finance-today",consumers:["Financial health","Financial pulse","Daily briefing"],writeOwner:"Cloudbeds"},
  {key:"collections_refunds",domain:"FINANCE",authoritativeSource:"CLOUDBEDS_ACCOUNTING",canonicalService:"cloudbeds-sync:finance-today",consumers:["Financial health","Financial pulse"],writeOwner:"Cloudbeds"},
  {key:"guest_identity_stay_history",domain:"GUEST",authoritativeSource:"CLOUDBEDS_PMS",canonicalService:"cloudbeds-sync:guests-current",consumers:["Guest intelligence","Daily briefing"],writeOwner:"Cloudbeds"},
  {key:"guest_case_outcome",domain:"GUEST",authoritativeSource:"HOUSE_OS_DATABASE",canonicalService:"shared:house",consumers:["Guest care","Guest intelligence","Daily briefing","Command center","Handover"],writeOwner:"House OS"},
  {key:"control_escalation",domain:"CONTROL",authoritativeSource:"HOUSE_OS_DATABASE",canonicalService:"shared:control",consumers:["Daily briefing","Command center","Handover"],writeOwner:"House OS"},
  {key:"user_permissions",domain:"ACCESS",authoritativeSource:"HOUSE_OS_DATABASE",canonicalService:"shared:access",consumers:["Navigation","Routes","APIs","User administration"],writeOwner:"House OS"},
  {key:"audit_ledger",domain:"AUDIT",authoritativeSource:"HOUSE_OS_DATABASE",canonicalService:"shared:audit-ledger",consumers:["Audit trail","System diagnostics"],writeOwner:"House OS"},
  {key:"guest_messages",domain:"COMMUNICATIONS",authoritativeSource:"PARROT",canonicalService:"adapter:parrot",consumers:["Guest intelligence","Guest care"],writeOwner:"Parrot",pendingIntegration:true},
  {key:"operational_notifications",domain:"COMMUNICATIONS",authoritativeSource:"WHATSAPP",canonicalService:"adapter:whatsapp",consumers:["Escalation delivery","Staff communication"],writeOwner:"WhatsApp",pendingIntegration:true},
  {key:"pricing_pickup_market",domain:"REVENUE_INTELLIGENCE",authoritativeSource:"DIAMO",canonicalService:"adapter:diamo",consumers:["Financial health","Revenue intelligence"],writeOwner:"Diamo",pendingIntegration:true},
];

export function contractFor(key:string){return dataContracts.find(contract=>contract.key===key)||null;}
export function duplicateContractKeys(){const seen=new Set<string>(),duplicates=new Set<string>();for(const row of dataContracts){if(seen.has(row.key))duplicates.add(row.key);seen.add(row.key);}return [...duplicates];}
