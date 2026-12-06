import {createHash} from "node:crypto";
import {apapachoBirthdayActivationStandardV1 as policy} from "@/config/properties/apapacho-birthday-activation-standard";
import {birthdayCalendarDate,birthdayDispositionCounts,type BirthdayActivationEvaluation} from "@/domain/birthday-activation";
import {birthdayMomentForGuest,evaluateBirthdaySources} from "@/domain/birthday-activation-source";
import {applyBirthdayLateDiscovery,guestMomentIsTerminal,guestMomentKey,type GuestMomentRecord} from "@/domain/guest-moments";
import {activeRequirement,requirementKey,type Requirement} from "@/domain/requirement";
import {listAllRequirements,upsertRequirement} from "@/server/binding-store";
import {getCanonicalCloudbedsGuests} from "@/server/cloudbeds-sync";
import {DOB_REFRESH_MS,readCloudbedsDobSnapshot,type CloudbedsDobSnapshot} from "@/server/cloudbeds-dob-snapshot";
import {readGuestMoments,saveGuestMoment} from "@/server/guest-moment-store";
import {getSharedDocument} from "@/server/house-store";
import {requirementJson} from "@/server/requirement-json";
import {birthdayPlanningEvidence,birthdayPlanningKey,guestMomentList} from '@/domain/guest-moment-list';
import {canonicalBirthdayProjection} from './overview-retained-guests';
import {readCanonicalData} from './canonical-data';
import type {CloudbedsTodaySnapshot} from './cloudbeds';

const propertyId=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
export const BIRTHDAY_STANDARD="std-guest-birthday-activation";
export const BIRTHDAY_SENSE="GUEST_BIRTHDAY_ACTIVATION";
const deviceKey="cloudbeds-birthday-activation";
const hash=(value:unknown)=>createHash("sha256").update(requirementJson(value)||"").digest("hex");
const uuid=(value:string)=>{const b=Buffer.from(hash(value).slice(0,32),"hex");b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const h=b.toString("hex");return`${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;};
type Row={id:string;status?:string;metrics_json?:Record<string,unknown>};
const configured=()=>Boolean((process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim()&&(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim());
async function remote<T>(path:string,init:RequestInit={}):Promise<T>{
 const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim().replace(/\/$/,""),key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||"").trim();
 if(!url||!key)throw new Error("Managed Birthday Activation storage is unavailable.");
 const response=await fetch(`${url}/rest/v1/${path}`,{...init,cache:"no-store",signal:AbortSignal.timeout(10000),headers:{apikey:key,...(!key.startsWith("sb_secret_")?{Authorization:`Bearer ${key}`}:{ }),"content-type":"application/json",...(init.headers||{})}});
 if(!response.ok)throw new Error(`Birthday Activation storage request failed (${response.status}).`);
 const text=await response.text();return(text?JSON.parse(text):null) as T;
}
const standardRead=()=>remote<Row[]>(`houseos_standards?select=id,status&property_id=eq.${propertyId}&standard_key=eq.${BIRTHDAY_STANDARD}&limit=1`);
export async function birthdayActivationIsActive(){return configured()&&(await standardRead())[0]?.status==="ACTIVE";}
const changed=(a:Requirement|null|undefined,b:Requirement|null)=>Boolean(b&&(!a||requirementJson({...a,updatedAt:undefined})!==requirementJson({...b,updatedAt:undefined})));

export function projectBirthdayRequirement(e:BirthdayActivationEvaluation,stamp:string,existing?:Requirement|null):Requirement|null{
 if(!e.occurrence||e.requirement==="NONE")return existing||null;
 if(!existing&&e.requirement!=="ACTIVE")return null;
 const key=requirementKey({propertyId,source:"GUEST",sourceRef:e.occurrence,subjectType:"OTHER",subjectId:e.occurrence,standardId:BIRTHDAY_STANDARD});
 const base:Requirement=existing||{id:uuid(key),key,propertyId,source:"GUEST",sourceRef:e.occurrence,subjectType:"OTHER",subjectId:e.occurrence,observation:"",requiredOutcome:policy.execution!.requiredOutcome,priority:"NORMAL",status:"OPEN",ownerFunction:"Front Desk",policy:{source:"PUBLISHED_STANDARD",standardId:BIRTHDAY_STANDARD,standardVersion:1,standardTitle:policy.title,evidencePolicy:policy.execution!.evidencePolicy,verificationPolicy:policy.execution!.verificationPolicy,independentVerification:false,deadlinePolicy:"SOURCE",escalationPolicy:[],automaticAssignment:false,signalKey:e.occurrence},evidenceIds:[],createdAt:stamp,updatedAt:stamp};
 if(existing&&!activeRequirement(existing))return existing;
 const status=e.requirement==="VERIFY"?"VERIFIED":e.requirement==="TERMINALIZE"?"SUPERSEDED":base.status;
 return {...base,observation:`Birthday ${e.birthdayDate} · ${e.state} · ${e.reason}`,requiredOutcome:policy.execution!.requiredOutcome,priority:e.priority||base.priority,status,ownerFunction:"Front Desk",deadline:e.deadline||undefined,policy:{...base.policy,source:"PUBLISHED_STANDARD",standardId:BIRTHDAY_STANDARD,standardVersion:1,standardTitle:policy.title,evidencePolicy:policy.execution!.evidencePolicy,verificationPolicy:policy.execution!.verificationPolicy,independentVerification:false,deadlinePolicy:"SOURCE",automaticAssignment:false,signalKey:e.occurrence,escalationPolicy:e.priority==="HIGH"?policy.execution!.escalation:[]},verification:status==="VERIFIED"?{result:"VERIFIED",verifiedAt:stamp,verifiedBy:"SYSTEM · Guest Moment actions",reason:e.reason}:undefined,satisfiedAt:status==="VERIFIED"?stamp:undefined,updatedAt:stamp};
}

async function sourceRows(now:Date){
 const canonical=await getCanonicalCloudbedsGuests(),date=birthdayCalendarDate(now.toISOString());
 const [moments,doc]=await Promise.all([readGuestMoments(),getSharedDocument(`canonical:${propertyId}:guest-dob-birthdays-${date}-v1`)]);
 const snapshot=doc?.state as CloudbedsDobSnapshot|undefined;
 const observedAt=snapshot?.birthdays?.confirmedAt||canonical.data.asOf;
 const current=canonical.sync.freshness==="LIVE"&&canonical.data.date===date&&Date.parse(observedAt)<=now.getTime()&&now.getTime()-Date.parse(observedAt)<=DOB_REFRESH_MS;
 const guests=[...(snapshot?.birthdays?.upcomingBirthdays||canonical.data.upcomingBirthdays)];
 // The upcoming horizon dropping yesterday is not evidence of checkout. Revisit
 // known occurrences against exact current identities, including retained DOB facts.
 const roster=snapshot?.roster?.guests||canonical.data.guests||[];
 for(const record of Object.values(moments.state)){
  if(record.celebrationForKey||!record.guestID||!record.birthdayDate)continue;
  const currentGuest=roster.find(g=>g.guestID===record.guestID&&g.reservationID===record.reservationID&&g.birthDate?.slice(5,10)===record.birthdayDate!.slice(5));
  if(currentGuest&&!guests.some(g=>g.reservationID===currentGuest.reservationID&&g.guestID===currentGuest.guestID&&g.birthdayDate===record.birthdayDate))guests.push({...currentGuest,birthdayDate:record.birthdayDate,birthdayInDays:Math.round((Date.parse(`${record.birthdayDate}T12:00:00Z`)-Date.parse(`${date}T12:00:00Z`))/86400000)});
 }
 const rows=evaluateBirthdaySources(guests,Object.values(moments.state),{current,observedAt,evidenceRef:snapshot?`canonical:${propertyId}:guest-dob-birthdays-${date}-v1:revision:${doc!.revision}`:`canonical-guests:${canonical.sync.revision}`},now.toISOString());
 return {date,rows,source:{freshness:current?"CURRENT":"INCOMPLETE",observedAt,refreshMs:DOB_REFRESH_MS,populationComplete:snapshot?.birthdays?.quality.populationComplete??false},moments:moments.state};
}

/** Explicit planning reads existing documents only; it never starts a producer. */
export async function birthdayPlanningMoment(key:string,purpose:'in-house'|'pre-arrival'='in-house'):Promise<GuestMomentRecord>{
 const now=new Date(),date=birthdayCalendarDate(now.toISOString());
 const [snapshot,membership,moments]=await Promise.all([readCloudbedsDobSnapshot(date),readCanonicalData<CloudbedsTodaySnapshot>('pms-today',propertyId),readGuestMoments()]);
 const source=snapshot?.date===date?{ok:true as const,...canonicalBirthdayProjection(snapshot,membership),birthdayHistory:undefined}:null;
 const records=Object.values(moments.state),guest=guestMomentList(source,records,date,'FRONT_DESK').current.find(g=>birthdayPlanningKey(g,records)===key);
 const proof=guest&&birthdayPlanningEvidence(source,guest,now.getTime(),purpose);
 const match=guest&&birthdayMomentForGuest(guest,records);
 if(purpose==='pre-arrival'&&(!proof||match?.record&&match.record.reservationID!==guest?.reservationID))throw Error('Refresh the guest’s booking before saving a pre-arrival plan.');
 if(!proof||match?.ambiguous)throw new Error('Plan was not saved: current canonical birthday, checked-in stay and saved planning horizon must be confirmed. Refresh and retry.');
 const record=match?.record,g=proof.guest;
 if(record&&(record.personalizationRetention==='DO_NOT_RETAIN'||guestMomentIsTerminal(record)))throw new Error('This birthday occurrence cannot accept a new plan. Its privacy choice and history are preserved.');
 return {...(record||{key,kind:'BIRTHDAY',reservationID:g.reservationID,guestID:g.guestID,guestName:g.guestName,birthdayDate:g.birthdayDate,operatingDate:date,createdAt:now.toISOString(),status:'OBSERVING',observations:[],personalizationRetention:'ALLOWED'}),sourceFacts:{source:'CLOUDBEDS',reservationID:g.reservationID,guestID:g.guestID,guestName:g.guestName,birthdayDate:g.birthdayDate,checkIn:g.checkIn,checkOut:g.checkOut,status:g.status,birthdayInDays:guest!.birthdayInDays,capturedAt:proof.observedAt,...(record?.sourceFacts?.birthdayDiscovery?{birthdayDiscovery:record.sourceFacts.birthdayDiscovery}:{})}};
}

export async function planBirthdayActivation(now=new Date()){
 const [source,standards,devices,requirements]=await Promise.all([sourceRows(now),standardRead(),remote<Row[]>(`houseos_sense_devices?select=id&property_id=eq.${propertyId}&client_id=eq.${deviceKey}&limit=1`),listAllRequirements({propertyId})]);
 const stamp=now.toISOString(),standardId=standards[0]?.id||uuid(`${propertyId}:${BIRTHDAY_STANDARD}`),deviceId=devices[0]?.id||uuid(`${propertyId}:${deviceKey}`);
 const proposed={standard:standards[0]?.status==="ACTIVE"?0:1,senseDevice:devices.length?0:1,senseObservations:0,signals:0,auditEvents:0,requirementsCreate:0,requirementsUpdate:0,requirementsSupersede:0,guestMomentCreate:0,guestMomentUpdate:0};
 const items=[];
 for(const row of source.rows){
  const e=row.evaluation;if(!e.occurrence)continue;
  const matches=requirements.filter(r=>r.policy.signalKey===e.occurrence&&r.policy.standardId===BIRTHDAY_STANDARD);
  if(matches.length>1)throw new Error(`Birthday occurrence has multiple governed overall Requirements: ${e.occurrence}`);
  const legacy=row.record?.executionRequirementId?requirements.find(r=>r.id===row.record!.executionRequirementId):undefined;
  const existing=matches[0]||(legacy&&activeRequirement(legacy)?legacy:null);
  const requirement=projectBirthdayRequirement(e,stamp,existing);
  const retire=requirements.filter(r=>activeRequirement(r)&&r.id!==existing?.id&&r.id===row.record?.preparationRequirementId&&e.requirement!=="NONE");
  const fingerprint=hash({evaluation:e,discovery:row.input.discovery,actions:e.requirement==="VERIFY"?row.record?.completion||null:null});
  const observationId=uuid(`${e.occurrence}:sense:${fingerprint}`),auditId=uuid(`${e.occurrence}:audit:${fingerprint}`),signalId=uuid(`${propertyId}:${e.occurrence}:signal`);
  const [obs,audits,signals]=await Promise.all([remote<Row[]>(`houseos_sense_observations?select=id&id=eq.${observationId}`),remote<Row[]>(`houseos_operational_events?select=id&id=eq.${auditId}`),remote<Row[]>(`houseos_signals?select=id,metrics_json&property_id=eq.${propertyId}&signal_key=eq.${encodeURIComponent(e.occurrence)}&limit=1`)]);
  const writeSignal=signals[0]?.metrics_json?.fingerprint!==fingerprint;
  const writeRequirement=changed(existing,requirement);
  const key=row.record?.key||(source.moments[guestMomentKey(row.guest.reservationID,row.guest.guestID,row.guest.guestName)]?`${guestMomentKey(row.guest.reservationID,row.guest.guestID,row.guest.guestName)}:${row.guest.birthdayDate}`:guestMomentKey(row.guest.reservationID,row.guest.guestID,row.guest.guestName));
  let moment:GuestMomentRecord|undefined=row.record;
  if(source.source.freshness==="CURRENT"&&row.input.guestIdentity&&row.input.discovery){
   moment={...(row.record||{key,kind:"BIRTHDAY",reservationID:row.guest.reservationID,guestID:row.guest.guestID,guestName:row.guest.guestName,birthdayDate:row.guest.birthdayDate,operatingDate:source.date,createdAt:row.input.discovery.firstKnownAt,status:"OBSERVING",observations:[],personalizationRetention:"ALLOWED"}),sourceFacts:{source:"CLOUDBEDS",reservationID:row.guest.reservationID,guestID:row.guest.guestID,guestName:row.guest.guestName,birthdayDate:row.guest.birthdayDate,checkIn:row.guest.checkIn,checkOut:row.guest.checkOut,status:row.guest.status,birthdayInDays:Math.round((Date.parse(`${row.guest.birthdayDate}T12:00:00Z`)-Date.parse(`${source.date}T12:00:00Z`))/86400000),capturedAt:source.source.observedAt,birthdayDiscovery:row.input.discovery},activationRequirementId:requirement?.id,requirementId:requirement?.id||row.record?.requirementId,contextDueAt:e.preparationDeadline};
   if(e.state==="LATE_DISCOVERY"&&!guestMomentIsTerminal(moment))moment=applyBirthdayLateDiscovery(moment,{discovery:row.input.discovery,actionableWindowEnd:e.actionableWindowEnd!,sourceEvidenceRef:row.input.discovery.evidenceRef},stamp);
   if(e.state==="MISSED"&&!guestMomentIsTerminal(moment))moment={...moment,status:"MISSED",completion:{disposition:"MISSED",completedAt:stamp,completedBy:"SYSTEM · Birthday Activation",reason:e.reason}};
  }
  const writeMoment=Boolean(moment&&requirementJson(moment)!==requirementJson(row.record));
  proposed.senseObservations+=obs.length?0:1;proposed.auditEvents+=audits.length?0:1;proposed.signals+=Number(writeSignal);proposed.requirementsSupersede+=retire.length;
  if(writeRequirement)existing?proposed.requirementsUpdate++:proposed.requirementsCreate++;
  if(writeMoment)row.record?proposed.guestMomentUpdate++:proposed.guestMomentCreate++;
  items.push({...row,fingerprint,observationId,auditId,signalId:signals[0]?.id||signalId,writeObservation:!obs.length,writeAudit:!audits.length,writeSignal,existing,requirement,writeRequirement,retire,moment,writeMoment});
 }
 return {reviewToken:hash({evaluations:source.rows.map(r=>r.evaluation),proposed}),mode:"DRY_RUN" as const,date:source.date,stamp,activated:standards[0]?.status==="ACTIVE",standardId,deviceId,source:source.source,counts:birthdayDispositionCounts(source.rows.map(r=>r.evaluation.state)),evaluations:source.rows.map(r=>r.evaluation),proposed,items,noGuestDobWrites:true,noTeamsMessages:true};
}

async function insert(table:string,body:Record<string,unknown>){return remote(`${table}?on_conflict=id`,{method:"POST",headers:{Prefer:"resolution=ignore-duplicates"},body:JSON.stringify(body)});}
export async function applyBirthdayActivation(expectedReviewToken?:string){
 const p=await planBirthdayActivation();if(expectedReviewToken&&expectedReviewToken!==p.reviewToken)throw new Error("Birthday source or proposed writes changed. Review a fresh dry run before APPLY.");
 await remote("houseos_standards?on_conflict=id",{method:"POST",headers:{Prefer:"resolution=merge-duplicates"},body:JSON.stringify({id:p.standardId,standard_key:BIRTHDAY_STANDARD,property_id:propertyId,domain:"GUEST",title:policy.title,statement:policy.intent,standard_type:"QUALITATIVE",measurement_json:{version:1,trigger:BIRTHDAY_SENSE,calendar:"America/Mexico_City",execution:policy.execution,lateDiscoveryAudit:"INCOMPLETE",noLlm:true},verification_policy:policy.execution!.verificationPolicy,owner_function:"Front Desk",status:"ACTIVE",updated_at:p.stamp})});
 await insert("houseos_sense_devices",{id:p.deviceId,client_id:deviceKey,property_id:propertyId,zone:"House",name:"Guest Birthday Activation",sense_type:"guest_birthday_activation",status:"online",capabilities:{measure:BIRTHDAY_SENSE,subjectScoped:true},metadata:{standard:BIRTHDAY_STANDARD,source:"CLOUDBEDS_AND_GUEST_MOMENTS"},last_heartbeat_at:p.stamp,updated_at:p.stamp});
 for(const item of p.items){
  const e=item.evaluation,metrics={...e,fingerprint:item.fingerprint,discovery:item.input.discovery,sourceTimestamp:p.source.observedAt,freshness:p.source.freshness};
  if(item.writeObservation)await insert("houseos_sense_observations",{id:item.observationId,device_id:p.deviceId,property_id:propertyId,occurred_at:p.stamp,observation_type:BIRTHDAY_SENSE,numeric_value:null,text_value:e.state,unit:null,confidence:null,payload_json:metrics});
  if(item.writeSignal)await remote("houseos_signals?on_conflict=id",{method:"POST",headers:{Prefer:"resolution=merge-duplicates"},body:JSON.stringify({id:item.signalId,signal_key:e.occurrence,property_id:propertyId,detected_at:p.stamp,signal_type:e.audit==="COMPLIANT"?"STANDARD_STRENGTH":e.audit==="NON_COMPLIANT"?"STANDARD_BREACH":"PATTERN",polarity:e.audit==="COMPLIANT"?"STRENGTH":e.audit==="NON_COMPLIANT"?"RISK":"NEUTRAL",domain:"GUEST",title:`Birthday Activation · ${e.birthdayDate}`,summary:`${e.state} · ${e.reason}`,severity:e.priority==="HIGH"?"ATTENTION":"INFO",confidence:null,status:["COMPLETED","PREFERS_NO_ATTENTION","MISSED","LATE_DISCOVERY","NOT_APPLICABLE"].includes(e.state)?"RESOLVED":"ACTIVE",standard_id:p.standardId,subject_type:"GUEST_BIRTHDAY_OCCURRENCE",subject_id:e.occurrence,first_observed_at:item.input.discovery?.firstKnownAt||p.stamp,last_observed_at:p.stamp,occurrence_count:1,evidence_json:[{senseObservationId:item.observationId,guestMomentKey:item.moment?.key||null}],source_json:[{source:"CLOUDBEDS_AND_GUEST_MOMENTS",...p.source}],metrics_json:metrics,resolution_json:{state:e.state},updated_at:p.stamp})});
  if(item.writeAudit)await insert("houseos_operational_events",{id:item.auditId,occurred_at:p.stamp,property_id:propertyId,event_type:"STANDARD_AUDIT_RECORDED",source:"SYSTEM",source_ref:`${BIRTHDAY_STANDARD}:v1:${e.occurrence}`,entity_type:"STANDARD",entity_id:BIRTHDAY_STANDARD,actor:"SYSTEM · Birthday Activation",correlation_id:e.occurrence,payload_json:{...metrics,standardId:BIRTHDAY_STANDARD,standardVersion:1,result:e.audit,signalId:item.signalId,reason:e.reason,requirementId:item.requirement?.id||null,previousRequirementStatus:item.existing?.status||null,supersededPreparationRequirementIds:item.retire.map(r=>r.id)}});
  if(item.writeRequirement&&item.requirement)await upsertRequirement(item.requirement);
  if(item.requirement)await remote(`houseos_requirements?id=eq.${item.requirement.id}`,{method:"PATCH",body:JSON.stringify({standard_id:p.standardId,signal_id:item.signalId})});
  for(const old of item.retire)await upsertRequirement({...old,status:"SUPERSEDED",verification:undefined,satisfiedAt:undefined,updatedAt:p.stamp,relatedRequirementIds:[...new Set([...(old.relatedRequirementIds||[]),...(item.requirement?[item.requirement.id]:[])])],observation:`${old.observation} · Superseded by governed Birthday Activation: ${e.reason}`});
  if(item.writeMoment&&item.moment)await saveGuestMoment(item.moment,"SYSTEM · Birthday Activation");
 }
 return {evaluations:p.evaluations,writes:p.proposed,noGuestDobWrites:true,noTeamsMessages:true};
}
export async function syncBirthdayActivationIfActive(){return await birthdayActivationIsActive()?applyBirthdayActivation():null;}

export async function assertBirthdayActionable(key:string){
 if(!await birthdayActivationIsActive())return;
 const p=await planBirthdayActivation();
 const item=p.items.find(row=>row.record?.key===key||row.moment?.key===key);
 if(!item||item.evaluation.requirement!=="ACTIVE")throw new Error("Birthday action was not saved: current canonical birthday/stay eligibility is incomplete or the actionable window has ended.");
}

