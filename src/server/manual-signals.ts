import type {StoredUser} from '@/server/house-store';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {identityAuditFields} from '@/server/identity-audit';
import {MANUAL_PREFIX,SIGNAL_PROPERTY,ManualSignalError,signalAuthority,parseManualCommand,type ManualActor,type ReviewSource,type SignalAuthority} from '@/domain/manual-signals';
import type {HouseSignal,HouseStandard} from '@/server/three-s-read';
import {projectSourceMetadata,SOURCE_METADATA_CORRECTION,type SourceEnvelope,type CorrectionEvent,type EffectiveSourceMetadata} from '@/server/manual-signal-source-metadata';

export type ManualMetadata={schemaVersion:1;revision:number;sourceId:string;createdAt:string;createdBy:ManualActor;responsibleFunction:string;nextAction:string;followUpDate:string|null};
export type ManualSignal=HouseSignal&{metrics_json:{manual:ManualMetadata}};
export type SourceRecord={id:string;occurred_at:string;payload_json:{source:ReviewSource;actor:ManualActor;screenshotArchived:false;allegationsUnverified:true};effectiveMetadata?:EffectiveSourceMetadata};
export type SignalAudit={id:string;occurred_at:string;event_type:string;payload_json:{actor:ManualActor;fromStatus:string|null;toStatus:string;revision:number;note?:string;actionTaken?:string;verificationEvidence?:string;reason?:string;nextAction?:string;responsibleFunction?:string;previousResponsibleFunction?:string;followUpDate?:string|null}};
export type SignalIndexRow=Pick<ManualSignal,'id'|'title'|'domain'|'standard_id'|'status'|'severity'|'detected_at'|'updated_at'>&{sourceId:string;followUpDate:string|null};
export type SignalWorkspace={index?:SignalIndexRow[];signals:ManualSignal[];standards:HouseStandard[];sources:SourceRecord[];page:number;hasMore:boolean};
export type SignalDetail={signal:ManualSignal;standard:HouseStandard|null;source:SourceRecord;evidenceExcerpt:string;history:SignalAudit[];historyPage:number;historyHasMore:boolean};
export type SignalReader=<T>(path:string,body?:unknown)=>Promise<T>;
const signalFields='id,signal_key,detected_at,updated_at,signal_type,polarity,domain,title,summary,severity,confidence,status,standard_id,subject_type,subject_id,occurrence_count,evidence_json,source_json,metrics_json';
const scope='property_id=eq.'+SIGNAL_PROPERTY;
const sourceFields='id,occurred_at,event_type,property_id,entity_type,entity_id,payload_json';
async function effectiveSources(rows:(SourceRecord&SourceEnvelope)[],signals:ManualSignal[],read:SignalReader):Promise<SourceRecord[]>{
 if(!rows.length)return [];
 const corrections=await read<CorrectionEvent[]>('houseos_operational_events?select=id,occurred_at,event_type,property_id,entity_type,entity_id,source_ref,source,actor,signal_id,standard_id,payload_json&'+scope+'&event_type=eq.'+SOURCE_METADATA_CORRECTION+'&entity_id=in.('+rows.map(row=>encodeURIComponent(row.id)).join(',')+')&limit=101');
 if(corrections.length>=101)throw new ManualSignalError('Source metadata correction history is inconsistent; original evidence is preserved.',503);
 return rows.map(row=>{const projected=projectSourceMetadata(row,corrections.filter(event=>event.entity_id===row.id),signals);return {id:row.id,occurred_at:row.occurred_at,payload_json:row.payload_json,...(projected.effectiveMetadata?{effectiveMetadata:projected.effectiveMetadata}:{})};});
}
export async function manualSignalRequest<T>(path:string,body?:unknown):Promise<T>{
 const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||'').trim().replace(/\/$/,'');
 const key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||'').trim();
 if(!url||!key)throw new ManualSignalError('Manual signal storage is unavailable. No save is confirmed.',503);
 const headers:Record<string,string>={apikey:key,accept:'application/json'};if(!key.startsWith('sb_secret_'))headers.Authorization='Bearer '+key;
 if(body!==undefined)headers['content-type']='application/json';
 try{
  const response=await fetch(url+'/rest/v1/'+path,{method:body===undefined?'GET':'POST',body:body===undefined?undefined:JSON.stringify(body),headers,cache:'no-store',signal:AbortSignal.timeout(20000)});
  const data=await response.json();
  if(!response.ok){const code=String(data?.code||'');if(['P0001','42501','22023','22P02'].includes(code))throw new ManualSignalError(String(data.message||'Signal command rejected.'),code==='42501'?403:code==='P0001'?409:400);
   throw new ManualSignalError(['PGRST202','42883'].includes(code)?'Signal saving is not available yet. No save is confirmed; contact management.':'Manual signal storage is unavailable. A submitted save may have persisted; retry the same action.',503);}
  return data as T;
 }catch(e){if(e instanceof ManualSignalError)throw e;throw new ManualSignalError('Signal storage could not confirm the result. Keep your entries and retry the same action.',503);}
}
export async function manualSignalAuthority(user:StoredUser){return signalAuthority(user.role,await resolvedAccessProfileForUser(user));}
export async function readSignalWorkspace(page=0,read:SignalReader=manualSignalRequest):Promise<SignalWorkspace>{
 const offset=Math.max(0,Math.min(10000,Math.floor(page)||0))*50;
 const [rows,standards]=await Promise.all([
  read<ManualSignal[]>('houseos_signals?select='+signalFields+'&'+scope+'&signal_key=like.manual-review:*&order=created_at.desc,id.asc&limit=51&offset='+offset),
  read<HouseStandard[]>('houseos_standards?select=id,standard_key,domain,title,statement,standard_type,verification_policy,owner_function,status,measurement_json&'+scope+'&status=eq.ACTIVE&order=domain.asc,title.asc'),
 ]);
 const signals=rows.slice(0,50),ids=[...new Set(signals.map(s=>s.metrics_json.manual?.sourceId).filter(Boolean))];
 const sourceRows=ids.length?await read<(SourceRecord&SourceEnvelope)[]>('houseos_operational_events?select='+sourceFields+'&'+scope+'&entity_type=eq.MANUAL_SIGNAL_SOURCE&id=in.('+ids.map(encodeURIComponent).join(',')+')'):[];
 const sources=await effectiveSources(sourceRows,signals,read);
 if(signals.some(s=>s.metrics_json.manual?.schemaVersion!==1||!sources.some(source=>source.id===s.metrics_json.manual.sourceId)))throw new ManualSignalError('Manual signal source evidence is incomplete; no empty evidence is substituted.',503);
 // Keep source documents paginated. Read only the management index across
 // pages so an older occurrence can still be found from a new report.
 if(offset===0&&rows.length<=50)return {signals,standards,sources,page:0,hasMore:false};
 const index:SignalIndexRow[]=[];
 for(let start=0;;start+=250){
  const batch=await read<SignalIndexRow[]>('houseos_signals?select=id,title,domain,standard_id,status,severity,detected_at,updated_at,sourceId:metrics_json->manual->>sourceId,followUpDate:metrics_json->manual->>followUpDate&'+scope+'&signal_key=like.manual-review:*&order=created_at.desc,id.asc&limit=250&offset='+start);
  index.push(...batch);
  if(batch.length<250)break;
 }
 if(new Set(index.map(r=>r.id)).size!==index.length||signals.some(s=>!index.some(i=>i.id===s.id)))throw new ManualSignalError('Signal history changed. Refresh to see the current list.',503);
 return {signals,standards,sources,index,page:offset/50,hasMore:rows.length>50};
}
export async function readSignalDetail(id:string,historyPage=0,read:SignalReader=manualSignalRequest):Promise<SignalDetail>{
 const rows=await read<ManualSignal[]>('houseos_signals?select='+signalFields+'&'+scope+'&id=eq.'+encodeURIComponent(id)+'&signal_key=like.manual-review:*&limit=1'),signal=rows[0];
 if(!signal||signal.metrics_json.manual?.schemaVersion!==1)throw new ManualSignalError('Manual signal not found.',404);
 const page=Math.max(0,Math.min(10000,Math.floor(historyPage)||0));
 const [sources,standards,audits]=await Promise.all([
  read<(SourceRecord&SourceEnvelope)[]>('houseos_operational_events?select='+sourceFields+'&'+scope+'&entity_type=eq.MANUAL_SIGNAL_SOURCE&id=eq.'+encodeURIComponent(signal.metrics_json.manual.sourceId)+'&limit=1'),
  read<HouseStandard[]>('houseos_standards?select=id,standard_key,domain,title,statement,standard_type,verification_policy,owner_function,status,measurement_json&'+scope+'&id=eq.'+signal.standard_id+'&limit=1'),
  read<SignalAudit[]>('houseos_operational_events?select=id,occurred_at,event_type,payload_json&'+scope+'&entity_type=eq.MANUAL_SIGNAL&entity_id=eq.'+encodeURIComponent(id)+'&order=occurred_at.desc,id.desc&limit=51&offset='+(page*50)),
 ]);
 if(!sources[0])throw new ManualSignalError('The original source evidence could not be read.',503);
 const e=signal.evidence_json[0] as {start:number;length:number;sourceId:string};
 if(!e||e.sourceId!==sources[0].id||!Number.isSafeInteger(e.start)||!Number.isSafeInteger(e.length)||e.start<0||e.length<1)throw new ManualSignalError('The retained issue excerpt is incomplete.',503);
 const evidenceExcerpt=Array.from(sources[0].payload_json.source.text).slice(e.start,e.start+e.length).join('');
 if(Array.from(evidenceExcerpt).length!==e.length)throw new ManualSignalError('The retained issue excerpt could not be read.',503);
 const [source]=await effectiveSources(sources,[signal],read);
 return {signal,standard:standards[0]||null,source,evidenceExcerpt,history:audits.slice(0,50),historyPage:page,historyHasMore:audits.length>50};
}
export async function operateManualSignal(input:unknown,user:StoredUser,authority:SignalAuthority,read:SignalReader=manualSignalRequest){
 const command=parseManualCommand(input);
 if(!authority.read||!(command.action==='REGISTER'?authority.create:authority.manage))throw new ManualSignalError('Your existing management permissions do not authorize this action.',403);
 const actor:ManualActor={...await identityAuditFields(user),capability:authority.create?'OWNER':'MANAGER'};
 const result=await read<{signalIds:string[];created?:number;duplicates?:number;replayed?:boolean;unchanged?:boolean}>('rpc/houseos_operate_manual_signal',{p_property_id:SIGNAL_PROPERTY,p_actor:actor,p_command:command});
 if(!Array.isArray(result.signalIds)||!result.signalIds.length)throw new ManualSignalError('The transaction did not return a canonical result. Retry the same action.',503);
 try{const records=await Promise.all(result.signalIds.map(id=>readSignalDetail(id,0,read)));return {result,records};}
 catch{throw new ManualSignalError('The write may have persisted, but canonical readback failed. Keep your entries and retry the same action.',503);}
}
