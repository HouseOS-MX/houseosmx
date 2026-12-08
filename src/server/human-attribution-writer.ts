import type {HumanActorAttribution} from '@/domain/human-attribution';
import {isDeepStrictEqual} from 'node:util';

type Row=Record<string,unknown>;
const object=(value:unknown):Row|undefined=>value&&typeof value==='object'&&!Array.isArray(value)?value as Row:undefined;
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const identityKey=(value:unknown)=>{const row=object(value);return row?String(row.id??row.operationId??row.requirementId??row.submissionId??(row.republishedAt?`${row.revision}:${row.republishedAt}`:Array.isArray(row.thresholds)?`bar-version:${row.version}`:row.recordedBy&&row.recordedAt?`follow-up:${row.recordedAt}`:'')):'';};
// Opt-in for Event checklist and Schedule saves. Keep the first matching row,
// exactly like Array.find, including duplicate/legacy identities.
function previousByIdentity(previous:unknown[],indexed:boolean){
 if(!indexed)return(key:string)=>previous.find(row=>identityKey(row)===key);
 const rows=new Map<string,unknown>();for(const row of previous){const key=identityKey(row);if(key&&!rows.has(key))rows.set(key,row);}
 return(key:string)=>rows.get(key);
}
function canonicalRecords(value:unknown){
 const records=new Map<string,Row>(),ambiguous=new Set<string>();
 // Only Bar versions move between canonical containers (draft/published/history).
 // Other domains compare within their own collection, so equal IDs in unrelated
 // collections cannot inherit one another's actors.
 function visit(input:unknown){if(Array.isArray(input)){input.forEach(visit);return;}const row=object(input);if(!row)return;const key=identityKey(row);if(key.startsWith('bar-version:')){const previous=records.get(key);if(previous&&!equal(previous,row))ambiguous.add(key);else records.set(key,row);}for(const [field,child] of Object.entries(row))if(field!=='humanAttribution')visit(child);}
 visit(value);for(const key of ambiguous)records.delete(key);return records;
}

/** Reviewed human-write scopes. Source caches, DOB, Nationality, Physics and
 * provider reconciliation are deliberately outside this registry. */
export function humanWriteScope(scope:string){
 return ['house','tools','control','access','guest-moments','operating-mode','requirement-lifecycle-v1','capacity-control-ledger-v1','approvals-v1'].includes(scope)
  || /^(housekeeping-|frontdesk-(late-checkout|closing)-|staff-files|guest-signals:|bar-inventory-standard|commercial-wave1:|financial-health|financial-target|published-daily-house-brief:|historical-clearance)/.test(scope);
}

/** Only metadata is protected. Legacy strings and subject IDs remain governed by
 * their original domain authorization. Client snapshots cannot forge provenance,
 * erase it through a normalizer, or turn an old name into an immutable actor. */
export function preserveHumanAttribution(before:unknown,submitted:unknown,indexed=false):unknown{
 const canonical=canonicalRecords(before);
 function visit(previousValue:unknown,nextValue:unknown):unknown{
  if(Array.isArray(nextValue)){const previous=Array.isArray(previousValue)?previousValue:[],find=previousByIdentity(previous,indexed);return nextValue.map((value,index)=>{const key=identityKey(value);return visit(key?find(key)||canonical.get(key):previous[index],value);});}
  const next=object(nextValue);if(!next)return nextValue;
  const candidate=object(previousValue),key=identityKey(next);
  const prior=candidate&&(!key||!identityKey(candidate)||key===identityKey(candidate))?candidate:canonical.get(key),out:Row={};
  for(const [key,value] of Object.entries(next))if(key!=='humanAttribution')out[key]=visit(prior?.[key],value);
  if(prior?.humanAttribution)out.humanAttribution=prior.humanAttribution;
  // Retain the canonical representation of unchanged values. Moving protected
  // metadata after JSONB-ordered fields must not look like an operational edit.
  return prior&&isDeepStrictEqual(prior,out)?prior:out;
 }
 return visit(before,submitted);
}

const clocks:Record<string,string[]>={
 publishedBy:['publishedAt','status'],verifiedBy:['verifiedAt','result'],verifier:['status','acceptance','verifiedAt','checkedAt'],updatedBy:['updatedAt'],actor:['recordedAt','timestamp','createdAt','occurredAt','changedAt','at','value','record','status'],
 actualActor:['actualRecordedAt','actual','explanation','actualVerification'],observedBy:['observedAt','observation','status'],republishedBy:['republishedAt'],
 submittedBy:['submittedAt','submissionId'],discoveredBy:['reportedAt','discoveredAt'],generatedBy:['generatedAt'],requestor:['id'],acknowledgedBy:['acknowledgedAt'],
 resolutionSubmittedBy:['resolutionSubmittedAt'],approvedBy:['approvedAt'],contactBy:['contactAt'],recordedBy:['recordedAt'],decidedBy:['decidedAt'],completedBy:['completedAt'],
 operationalOutcomeBy:['operationalOutcomeAt'],guestOutcomeBy:['guestOutcomeAt'],retentionOptOutBy:['retentionOptOutAt'],firstAcknowledgedBy:['firstAcknowledgedAt'],
 firstActionBy:['firstActionAt'],reopenedBy:['reopenedAt'],cancelledBy:['cancelledAt'],transferredBy:['transferredAt'],acceptedBy:['acceptedAt'],changedBy:['changedAt'],triagedBy:['triagedAt'],lastStandardUpgradeBy:['lastStandardUpgradeAt'],createdBy:['createdAt']
};

/** These are action-record paths, not arbitrary strings bearing an "owner" name.
 * A published Brief's archived data is excluded: republishing is a new action,
 * not permission to reattribute the humans in the archived source snapshot. */
function actionRecord(scope:string,path:string[]){
 if(!path.length)return scope!=='guest-moments'&&!scope.startsWith('housekeeping-')&&!scope.startsWith('frontdesk-late-checkout-'); // no fake rows in keyed work dictionaries
 if(scope==='tools')return ['scheduleAssignments','schedulePublications','trainingProgress','maintenanceTickets','activityRecurrenceSeries','exportHistory','calendarEvents','eventPlans','checklists','standards','marketingItems','people','trainingPrograms','messageTemplates'].includes(path[0])
  && (path.length<=2||path[0]==='eventPlans'&&(path.includes('departmentWork')||path.includes('successMeasures')||path.includes('facts')||path.includes('debrief')));
 if(scope==='house')return ['roomControls','auditTrail','handovers','standardAudits','cashRequests','tasks','guestCases'].includes(path[0])&&path.length<=5;
 if(scope==='guest-moments')return path.length<=2||path.includes('observations')||path.includes('decision')&&!path.includes('work')||path.includes('completion');
 if(scope.startsWith('published-daily-house-brief:'))return path[0]==='publicationHistory'&&path.length===2;
 if(scope.startsWith('housekeeping-'))return path.length===1||path.includes('acceptance')||path.includes('evidence');
 if(scope==='requirement-lifecycle-v1')return path[0]==='controls'&&path.length<=3;
 if(scope==='operating-mode')return path[0]==='history'&&path.length===2;
 if(scope==='control')return path[0]==='acknowledgements'&&path.length===2;
 if(scope==='access')return path[0]==='assignments'&&path.length===2;
 if(scope==='capacity-control-ledger-v1')return path[0]==='records'&&path.length===2;
 if(scope.startsWith('staff-files'))return path[0]==='records'&&path.length===2;
 if(scope.startsWith('guest-signals:'))return path[0]==='signals'&&path.length===2;
 if(scope.startsWith('frontdesk-closing-'))return path[0]==='evidence'&&path.length===2;
 if(scope.startsWith('frontdesk-late-checkout-'))return path.length===1;
 if(scope.startsWith('bar-inventory-standard'))return ['published','draft'].includes(path[0])&&path.length===1||path[0]==='history'&&path.length===2||path.includes('thresholdChange');
 return false;
}
function humanField(scope:string,path:string[],key:string,row:Row){
 if(row.source==='SYSTEM')return false;
 if(key==='verifier'&&scope==='tools'&&path[0]==='standards')return false; // verification policy
 if((key==='actor'||key==='actualActor')&&scope==='tools'&&path.includes('facts')&&row.verification!=='VERIFIED_MANUAL')return false;
 if(key==='actualActor'&&row.actualVerification!=='VERIFIED_MANUAL')return false;
 return typeof row[key]==='string'&&Boolean((row[key] as string).trim());
}
function originalActorField(scope:string,path:string[],key:string){
 return key==='createdBy'||key==='generatedBy'||key==='discoveredBy'||key==='requestor'
  ||key==='actor'&&(scope==='house'&&path[0]==='auditTrail'||scope==='guest-moments'&&path.includes('observations'))
  ||key==='recordedBy'&&scope==='house'&&path.includes('followUpHistory');
}

export function attributeHumanWrite(scope:string,before:unknown,submitted:unknown,actor:HumanActorAttribution,indexed=false):unknown{
 if(!humanWriteScope(scope))return submitted;
 const protectedState=preserveHumanAttribution(before,submitted,indexed);
 const canonical=canonicalRecords(before);
 function visit(priorValue:unknown,value:unknown,path:string[]):unknown{
  if(Array.isArray(value)){
   const previous=Array.isArray(priorValue)?priorValue:[],find=previousByIdentity(previous,indexed);
   return value.map((row,index)=>{const key=identityKey(row);return visit(key?find(key):previous[index],row,[...path,key||String(index)]);});
  }
  const row=object(value);if(!row)return value;
  const candidate=object(priorValue),key=identityKey(row);
  const prior=candidate&&(!key||!identityKey(candidate)||key===identityKey(candidate))?candidate:canonical.get(key),next:Row={...row};
  for(const [key,child] of Object.entries(row))if(key!=='humanAttribution')next[key]=visit(prior?.[key],child,[...path,key]);
  if(!actionRecord(scope,path))return next;
  if(scope==='tools'&&path[0]==='maintenanceTickets'&&path.length===2){
   if(prior?.status==='VERIFIED'&&row.status==='CLOSED')next.closedAt=new Date().toISOString();
   else if(row.status==='CLOSED'&&prior?.closedAt)next.closedAt=prior.closedAt;
   else delete next.closedAt;
  }
  // Existing rows untouched by this action keep their exact stored provenance.
  const bare=(input:Row|undefined)=>{if(!input)return undefined;const {humanAttribution:_,...rest}=input;return rest;};
  if(equal(bare(prior),bare(row)))return next;
  const provenance={...(object(prior?.humanAttribution)||{})};
  provenance.updated=actor;
  if(!prior&&path.length)provenance.created=actor;
  for(const [key,related] of Object.entries(clocks)){
   if(prior&&originalActorField(scope,path,key)&&key in prior){next[key]=prior[key];continue;} // keep original names even if omitted or cleared
   if(!humanField(scope,path,key,row))continue;
   if(key==='createdBy'&&prior)continue; // an existing record is not a new creation
   if(!prior||!equal(prior[key],row[key])||related.some(clock=>!equal(prior[clock],row[clock]))){provenance[key]=actor;next[key]=actor.actorName;}
  }
  // Some domain records keep an evidence/result string rather than an author.
  if(scope==='tools'&&path[0]==='maintenanceTickets'&&row.status==='VERIFIED'&&prior?.status!=='VERIFIED')provenance.verifier=actor;
  if(scope==='tools'&&path[0]==='trainingProgress'&&row.status==='CERTIFIED'&&(!prior||prior.status!=='CERTIFIED'||prior.completedAt!==row.completedAt))provenance.verifiedBy=actor;
  if(scope==='house'&&path[0]==='handovers'&&!prior)provenance.author=actor;
  next.humanAttribution=provenance;
  return next;
 }
 return visit(before,protectedState,[]);
}
