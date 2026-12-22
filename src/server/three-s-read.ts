import {HOUSEKEEPING_ALERTS_PAUSED,isHousekeepingAlertPaused} from '@/domain/housekeeping-alerts';
import {restrictManualSignalDetails} from '@/domain/manual-signal-visibility';
import {projectStaffGuestSignals,type StaffSignalRow,type StaffSignalStandard} from '@/domain/staff-guest-signals';
import {SIGNAL_PROPERTY} from '@/domain/manual-signals';

export type HouseStandard={
  id:string;
  standard_key:string;
  domain:string;
  title:string;
  statement:string;
  standard_type:"PRINCIPLE"|"QUALITATIVE"|"QUANTITATIVE"|"HYBRID";
  verification_policy:string|null;
  owner_function:string|null;
  status:"DRAFT"|"ACTIVE"|"RETIRED";
  measurement_json:Record<string,unknown>;
};

export type HouseSignal={
  id:string;
  signal_key:string;
  detected_at:string;
  updated_at?:string;
  signal_type:"ANOMALY"|"PATTERN"|"TREND"|"STANDARD_BREACH"|"STANDARD_STRENGTH";
  polarity:"RISK"|"STRENGTH"|"NEUTRAL";
  domain:string;
  title:string;
  summary:string;
  severity:"INFO"|"WATCH"|"ATTENTION"|"CRITICAL";
  confidence:number|string|null;
  status:"WATCHING"|"ACTIVE"|"RESOLVED"|"DISMISSED";
  standard_id:string|null;
  subject_type:string|null;
  subject_id:string|null;
  occurrence_count:number;
  evidence_json:unknown[];
  source_json:unknown[];
  metrics_json:Record<string,unknown>;
};

type SenseDevice={id:string;zone:string|null;name:string;sense_type:string;status:string;last_heartbeat_at:string|null;last_observation_at:string|null;last_error:string|null};
type SenseObservation={id:string;device_id:string;occurred_at:string;observation_type:string;numeric_value:number|string|null;text_value:string|null;unit:string|null;confidence:number|string|null;payload_json:Record<string,unknown>};
type MusicDetection={id:string;detected_at:string;artist:string|null;title:string|null;confidence:number|string|null;level_dbfs:number|string|null};
type SignalRequirement={id:string;signal_id:string|null;status:string;priority:string;required_outcome:string};
export type ThreeSStandardAudit={id:string;occurred_at:string;entity_id:string;payload_json:{standardId?:string;standardVersion?:number;auditPopulation?:number;passedPopulation?:number;failedPopulation?:number;unknownPopulation?:number;result?:string;freshness?:string;exceptionGuestRefs?:string[];fingerprint?:string;serviceDate?:string;subjectDate?:string;daysUntil?:number;bookedPhysicalUnits?:number|null;livePhysicalUnits?:number|null;configuredCapacity?:number|null;occupancyPct?:number|null;thresholdPct?:number;differencePercentagePoints?:number|null;source?:string;sourceTimestamp?:string;revenue?:number|null;target?:number;shortfall?:number|null;paceState?:string}};

export type ThreeSOverview={
  propertyId:string;
  senses:{devices:SenseDevice[];recentObservations:SenseObservation[];recentMusic:MusicDetection[]};
  signals:HouseSignal[];
  standards:HouseStandard[];
  signalRequirements:SignalRequirement[];
  standardAudits:ThreeSStandardAudit[];
};

function config(){
  const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim().replace(/\/$/,"");
  const key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();
  if(!url||!key)throw new Error("Managed Supabase intelligence store is not configured.");
  return{url,key,opaque:key.startsWith("sb_secret_")};
}

function propertyId(){
  return (process.env.HOUSEOS_PROPERTY_ID||process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192").trim();
}

async function request<T>(path:string):Promise<T>{
  const {url,key,opaque}=config();
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),5000);
  try{
    const headers:Record<string,string>={apikey:key,accept:"application/json"};
    if(!opaque)headers.Authorization=`Bearer ${key}`;
    const response=await fetch(`${url}/rest/v1/${path}`,{cache:"no-store",signal:controller.signal,headers});
    const text=await response.text();
    let data:unknown=null;
    try{data=text?JSON.parse(text):null}catch{data=text}
    if(!response.ok){
      const row=data&&typeof data==="object"&&!Array.isArray(data)?data as Record<string,unknown>:null;
      throw new Error(typeof row?.message==="string"?row.message:`Supabase intelligence request failed (${response.status}).`);
    }
    return data as T;
  }finally{clearTimeout(timer)}
}

const activeStandards=(propertyFilter:string)=>request<HouseStandard[]>(`houseos_standards?select=id,standard_key,domain,title,statement,standard_type,verification_policy,owner_function,status,measurement_json&${propertyFilter}&status=eq.ACTIVE&order=domain.asc,title.asc`);
const activeSignals=(propertyFilter:string,alertFilter='')=>request<HouseSignal[]>(`houseos_signals?select=id,signal_key,detected_at,updated_at,signal_type,polarity,domain,title,summary,severity,confidence,status,standard_id,subject_type,subject_id,occurrence_count,evidence_json,source_json,metrics_json&${propertyFilter}&status=in.(WATCHING,ACTIVE)&order=detected_at.desc${alertFilter}`);
const linkedRequirements=(propertyFilter:string)=>request<SignalRequirement[]>(`houseos_requirements?select=id,signal_id,status,priority,required_outcome&${propertyFilter}&signal_id=not.is.null&order=created_at.desc&limit=50`);

export async function getThreeSAlerts(view:'signals'|'brief'|'publication'){
  const propertyFilter=`property_id=eq.${encodeURIComponent(propertyId())}`;
  // Filter the alert-only read at its source. Strengths and uncategorized records stay visible.
  const alertFilter=HOUSEKEEPING_ALERTS_PAUSED?'&or=(domain.is.null,domain.neq.HOUSEKEEPING,polarity.eq.STRENGTH)':'';
  const [standards,signals,signalRequirements]=await Promise.all([
    view==='publication'?Promise.resolve([]):activeStandards(propertyFilter),
    activeSignals(propertyFilter,alertFilter),
    view==='signals'?linkedRequirements(propertyFilter):Promise.resolve([]),
  ]);
  return restrictManualSignalDetails({standards,signals:signals.filter(row=>!isHousekeepingAlertPaused(row)),signalRequirements});
}

export async function getThreeSOverview(options:{manualDetails?:boolean}={}):Promise<ThreeSOverview>{
  const pid=propertyId();
  const propertyFilter=`property_id=eq.${encodeURIComponent(pid)}`;
  const [standards,signals,devices,recentObservations,recentMusic,signalRequirements,standardAudits]=await Promise.all([
    activeStandards(propertyFilter),
    activeSignals(propertyFilter),
    request<SenseDevice[]>(`houseos_sense_devices?select=id,zone,name,sense_type,status,last_heartbeat_at,last_observation_at,last_error&${propertyFilter}&order=name.asc`),
    request<SenseObservation[]>(`houseos_sense_observations?select=id,device_id,occurred_at,observation_type,numeric_value,text_value,unit,confidence,payload_json&${propertyFilter}&order=occurred_at.desc&limit=100`),
    request<MusicDetection[]>(`houseos_music_detections?select=id,detected_at,artist,title,confidence,level_dbfs&${propertyFilter}&order=detected_at.desc&limit=12`),
    linkedRequirements(propertyFilter),
    request<ThreeSStandardAudit[]>(`houseos_operational_events?select=id,occurred_at,entity_id,payload_json&${propertyFilter}&event_type=eq.STANDARD_AUDIT_RECORDED&order=occurred_at.desc&limit=50`),
  ]);
  return restrictManualSignalDetails({propertyId:pid,senses:{devices,recentObservations,recentMusic},signals,standards,signalRequirements,standardAudits},options.manualDetails===true);
}

/** Staff never loads the management overview, private evidence or full manual metadata. */
export async function readStaffGuestSignals(canReadDetails=false){
  const pid=propertyId();
  if(pid!==SIGNAL_PROPERTY)throw new Error('Staff Signal property is unavailable.');
  const propertyFilter=`property_id=eq.${encodeURIComponent(pid)}`;
  const [signals,standards]=await Promise.all([
    request<StaffSignalRow[]>(`houseos_signals?select=id,signal_key,detected_at,updated_at,domain,title,severity,status,standard_id,responsibleFunction:metrics_json->manual->>responsibleFunction&${propertyFilter}&domain=eq.GUEST_EXPERIENCE&status=in.(WATCHING,ACTIVE)&order=detected_at.desc`),
    request<StaffSignalStandard[]>(`houseos_standards?select=id,standard_key,domain,title,status,owner_function&${propertyFilter}&domain=eq.GUEST_EXPERIENCE&status=eq.ACTIVE`),
  ]);
  return projectStaffGuestSignals(signals,standards,canReadDetails);
}
