import {eventStartAt} from '@/domain/event-readiness-three-s';
import {birthdayOccurrence} from '@/domain/birthday-activation';
import {planVersion} from './guest-moment-plan-request';
import {readGuestMoments} from '@/server/guest-moment-store';
import {deskClosureWithoutFollowUp,deskCaseCanClose} from '@/domain/guest-recovery';
import {passiveProfileMonitor} from '@/domain/handover-profile-monitor';
import type {RequirementCurrentContext} from '@/domain/requirement-current-demand';
import type {GuestMomentState} from '@/domain/guest-moments';
import {pastBarTarget,pastCelebrationDate,reviewRow,repeatedRejections,type ReviewRow} from '@/domain/deeper-house-review';
import {retiredDeskRecord,retiredDeskCase} from '@/domain/automatic-desk-alerts';
import {operatingDateFor} from "@/domain/operating-day";
import {assignmentHistoryScope,roomMoveClearedFromPanel,type BedOccupancyHistory} from '@/domain/reoccupied-room-moves';
import {readSharedDocumentFields} from './house-store';
import {activeRequirement,type Requirement} from "@/domain/requirement";
import type {ControlQueue,ControlQueueItem} from "@/server/control-engine";
import {getRetainedControlQueue} from "@/server/control-engine";
import {listRequirements,listOperationalEvents,type OperationalEvent} from "@/server/binding-store";
import {readCurrentDemandDocuments} from "@/server/operational-read-projections";
import {getCurrentRequirementPopulation} from '@/server/current-requirement-demand';
import {buildGuestConsequenceVerificationQueue,type GuestConsequenceQueueItem} from "@/domain/guest-consequence-verification";
import {isHousekeepingAlertPaused} from "@/domain/housekeeping-alerts";
import type {RuntimeState} from "@/domain/types";
import type {ToolsState} from "@/domain/tools";

const PROPERTY_ID="8335835769864192";
const terminal=new Set<Requirement["status"]>(["VERIFIED","CANCELLED","SUPERSEDED"]);
const words=(value:string)=>value.replaceAll("_"," ").toLowerCase();
const statusLabel=(value:string)=>words(value).replace(/\b\w/g,char=>char.toUpperCase());
const payloadText=(event:OperationalEvent,key:string)=>typeof event.payload?.[key]==="string"?String(event.payload[key]):"";

export type DeeperHouseInsight={
  id:string;
  tone:"critical"|"attention"|"normal";
  kicker:string;
  title:string;
  detail:string;
  href?:string;
};
export type DeeperHouseChange={id:string;occurredAt:string;title:string;detail:string;href?:string};
export type DeeperHousePattern={id:string;title:string;detail:string;count:number;href?:string};
export type DeeperHouseReadModel={
  ok:true;
  asOf:string;
  metrics:{needsAttention:number;atRisk:number;awaitingVerification:number;withoutStandard:number};
  attentionSummary:{needsAttention:number;atRisk:number};
  understands:DeeperHouseInsight[];
  doing:DeeperHouseInsight[];
  changes:DeeperHouseChange[];
  patterns:DeeperHousePattern[];
  review:{rows:ReviewRow[];pastWork:{row:ReviewRow;reason:string;deskClosedAt?:string}[];repeats:ReturnType<typeof repeatedRejections>;sampleSize:number};
  requirementPopulation:{status:"COMPLETE";total:number;visible:number};
  requirements:ControlQueueItem[];
  guestConsequenceVerification:{counts:{verificationRequired:number;genuinelyOpen:number;ambiguous:number;unassigned:number};items:Array<GuestConsequenceQueueItem&{ownerName:string}>};
};

const hrefFor=(id:string)=>`/operations/requirements/${encodeURIComponent(id)}`;
const toneFor=(item:ControlQueueItem):DeeperHouseInsight["tone"]=>item.priority==="CRITICAL"?"critical":item.priority==="HIGH"||item.status==="REJECTED"||item.escalation.level!=="NONE"?"attention":"normal";

function understanding(item:ControlQueueItem,requirement?:Requirement):DeeperHouseInsight{
  const standard=requirement?.policy.standardTitle||requirement?.policy.standardId||item.standardId;
  const why=standard?`Published Standard ${standard}${item.standardVersion?` · v${item.standardVersion}`:""} applies because ${item.observation}.`:item.policySource==="SOURCE_TRUTH"?`Intentional source truth records ${item.observation}; it is not a missing-policy defect.`:`A genuine governance gap records ${item.observation}, but no published Standard or intentional source-truth policy is bound.`;
  const owner=item.owner||"Unassigned";
  const deadline=item.deadline&&item.deadline!=="Not configured"?` Deadline ${item.deadline}.`:" No deadline is configured.";
  return{id:item.requirementId,tone:toneFor(item),kicker:`${statusLabel(item.source)} · ${statusLabel(item.status)}`,title:item.requiredOutcome,detail:`${why} Owner: ${owner}.${deadline}`,href:hrefFor(item.requirementId)};
}

function executionSummary(items:ControlQueueItem[]):DeeperHouseInsight[]{
  if(!items.length)return[{id:"quiet",tone:"normal",kicker:"Current execution",title:"No active Requirement needs execution right now.",detail:"House OS is still retaining operational history and will surface new Requirements when source truth and published Standards require work."}];
  const groups:Array<{id:string;count:number;title:string;detail:string;tone:DeeperHouseInsight["tone"]}>=[
    {id:"active",count:items.length,title:`${items.length} required outcome${items.length===1?"":"s"} currently active`,detail:"The canonical Requirement engine is holding these outcomes until they are actually satisfied.",tone:"normal"},
    {id:"progress",count:items.filter(item=>item.status==="IN_PROGRESS").length,title:"in progress",detail:"Work has started against these Requirements.",tone:"normal"},
    {id:"verification",count:items.filter(item=>item.status==="WAITING_VERIFICATION").length,title:"awaiting verification",detail:"Work is submitted, but the required outcome is not yet considered true.",tone:"normal"},
    {id:"rejected",count:items.filter(item=>item.status==="REJECTED").length,title:"rejected and requiring recovery",detail:"Verification failed; the Requirement remains active.",tone:"attention"},
    {id:"escalated",count:items.filter(item=>item.escalation.level!=="NONE").length,title:"under explicit escalation",detail:"These escalations come from the Requirement policy snapshot, not from Deeper House.",tone:"attention"},
    {id:"policy",count:items.filter(item=>item.policySource==="LEGACY_UNBOUND").length,title:"genuine governance gap",detail:"These Requirements have neither a published Standard nor an intentional source-truth policy.",tone:"attention"},
  ];
  return groups.filter(group=>group.id==="active"||group.count>0).map(group=>({id:group.id,tone:group.tone,kicker:"House OS is doing",title:group.id==="active"?group.title:`${group.count} ${group.title}`,detail:group.detail}));
}

function changeFor(event:OperationalEvent,requirements:Map<string,Requirement>):DeeperHouseChange{
  const requirement=event.requirementId?requirements.get(event.requirementId):undefined;
  const observation=requirement?.observation||payloadText(event,"title")||event.entityId;
  const previous=payloadText(event,"previousStatus"),next=payloadText(event,"status");
  let title:string;
  if(event.eventType==="WORK_CREATED")title=`Work created · ${payloadText(event,"title")||observation}`;
  else if(event.eventType==="REQUIREMENT_STATUS_CHANGED"&&next)title=`${observation} · ${previous?`${statusLabel(previous)} → `:""}${statusLabel(next)}`;
  else if(event.eventType==="REQUIREMENT_EVIDENCE_UPDATED")title=`Evidence updated · ${observation}`;
  else if(event.eventType==="REQUIREMENT_ESCALATION_ACKNOWLEDGED")title=`Escalation acknowledged · ${observation}`;
  else title=`${statusLabel(event.eventType)} · ${observation}`;
  return{id:event.id,occurredAt:event.occurredAt,title,detail:`${event.actor} · ${statusLabel(event.source)}`,href:event.requirementId?hrefFor(event.requirementId):undefined};
}

function learningPatterns(history:Requirement[]):DeeperHousePattern[]{
  type Bucket={id:string;label:string;count:number;active:number;verified:number;rejected:number;requirementId?:string;unbound:boolean;sourceTruth:boolean};
  const buckets=new Map<string,Bucket>();
  for(const requirement of history){
    const unbound=requirement.policy.source==="LEGACY_UNBOUND";
    const sourceTruth=requirement.policy.source==="SOURCE_TRUTH";
    const key=unbound?`unbound:${requirement.source}`:sourceTruth?`source-truth:${requirement.source}`:`standard:${requirement.policy.standardId||"unknown"}`;
    const label=unbound?`${statusLabel(requirement.source)} source with a genuine governance gap`:sourceTruth?`${statusLabel(requirement.source)} intentional source truth`:(requirement.policy.standardTitle||requirement.policy.standardId||"Published Standard");
    const bucket=buckets.get(key)||{id:key,label,count:0,active:0,verified:0,rejected:0,requirementId:requirement.id,unbound,sourceTruth};
    bucket.count+=1;if(!terminal.has(requirement.status))bucket.active+=1;if(requirement.status==="VERIFIED")bucket.verified+=1;if(requirement.status==="REJECTED")bucket.rejected+=1;buckets.set(key,bucket);
  }
  return [...buckets.values()].filter(bucket=>bucket.count>1||bucket.rejected>0).sort((a,b)=>b.rejected-a.rejected||b.count-a.count).slice(0,6).map(bucket=>({
    id:bucket.id,count:bucket.count,href:bucket.requirementId?hrefFor(bucket.requirementId):undefined,
    title:bucket.unbound?`${bucket.count} retained Requirements share this policy gap`:bucket.sourceTruth?`${bucket.label} produced ${bucket.count} retained Requirements`:`${bucket.label} has governed ${bucket.count} retained Requirements`,
    detail:bucket.unbound?`${bucket.label}. This is an observed history count, not an automatic escalation threshold.`:`${bucket.active} stored non-terminal · ${bucket.verified} verified${bucket.rejected?` · ${bucket.rejected} rejected in this history sample`:""}. House OS is surfacing the repetition without inventing a performance threshold.`,
  }));
}

const isAtRisk=(item:ControlQueueItem)=>item.priority==="CRITICAL"||item.priority==="HIGH"||item.escalation.level!=="NONE"||item.status==="REJECTED";

type DeskContext=Pick<Partial<RuntimeState>,'guestCases'|'tasks'> & Pick<RequirementCurrentContext,'controls'>;

// Keep the full department queue. Only the management view groups passive
// profile checks and sets aside untouched, low-priority reception notes.
function managementFocus(items:ControlQueueItem[],byId:Map<string,Requirement>,runtime:DeskContext,date:string){
  const routine=new Set<string>();
  const profiles:ControlQueueItem[]=[];
  const context={...runtime,guestCases:runtime.guestCases??[],operatingDate:date,source:null};
  for(const item of items){
    const r=byId.get(item.requirementId);
    if(!r||r.propertyId!==PROPERTY_ID||r.sourceRef!==item.sourceRef||r.status!=='OPEN'||item.requirementStatus!=='OPEN'
      ||isAtRisk(item)||item.physicalExecutionBlocked||item.management?.required||item.escalation.acknowledged
      ||r.assignedPersonId||r.deadline||r.relatedRequirementIds?.length||r.policy.independentVerification
      ||!runtime.controls||runtime.controls[r.id]||!runtime.tasks||r.policy.creationIssue||r.policy.deadlineIssue)continue;
    if(passiveProfileMonitor(r,context,item.escalation.acknowledged)){
      profiles.push(item);
      routine.add(r.id);
      continue;
    }
    if(r.source!=='GUEST'||r.subjectType!=='GUEST_CASE'||r.priority!=='LOW'||r.subjectId!==r.sourceRef
      ||r.guestCaseId!==r.sourceRef||r.ownerFunction!=='Reception'||r.policy.source!=='SOURCE_TRUTH'
      ||r.policy.verificationPolicy!=='SOURCE'||r.policy.standardId||r.policy.checklistId||r.policy.guestCaseReopenedAt
      ||r.policy.guestOperationalHandoff||r.policy.evidencePolicy.length
      ||r.policy.escalationPolicy.length||r.evidenceIds.length||r.verification||r.policy.guestCaseVersion||r.policy.guestCaseWorkEpoch
      ||runtime.tasks.some(t=>t.requirementId===r.id||t.sourceRef===r.id||t.sourceRef===r.sourceRef))continue;
    const g=runtime.guestCases?.find(c=>c.id===r.guestCaseId);
    if(g?.category==='Staff interaction'&&g.severity==='low'&&g.status==='OPEN'&&deskCaseCanClose(g)
      &&g.guestOwner==='Reception'&&g.opsOwner==='Reception'&&g.followUpStatus==='NOT_REQUIRED'
      &&g.operationalOutcome==='UNCONFIRMED'&&g.guestOutcome==='UNKNOWN'&&!g.operationalHandoff
      &&!g.followUpHistory?.length&&!g.lifecycleHistory?.length&&!g.lifecycleVersion&&!g.followUpNote
      &&!g.guestOutcomeAt&&!g.operationalOutcomeAt&&!g.caseClosure)routine.add(r.id);
  }
  const nationality=profiles.find(i=>i.sourceRef==='nationality-capture-current');
  // Historical v1 counts cover nationality alone. Only v2 counts include residence.
  const policy=nationality&&byId.get(nationality.requirementId)!.policy;
  const country=policy?.standardVersion===2?policy.countryCapture:undefined;
  const legacy=policy?.standardVersion===1&&nationality&&/^Nationality capture · (\d+) eligible · (\d+) known · (\d+) missing · /.exec(nationality.observation);
  const gap=profiles.find(i=>{
    const p=byId.get(i.requirementId)!.policy;
    if(p.conflictSubjects?.length)return true;
    if(!p.unknownPopulation)return false;
    // An unlinked guest isn't evidence that reception missed a country.
    // Retain provider failures and independent DOB issues.
    return i!==nationality||!country||p.unknownPopulation>country.unresolvedIdentities;
  });
  const absent=country?country.eligible>0&&country.fromNationality+country.fromResidence===0:
    !!legacy&&Number(legacy[1])>0&&Number(legacy[2])===0&&Number(legacy[3])>0;
  const primary=absent||(!country&&!legacy&&nationality)?nationality:gap;
  if(primary)routine.delete(primary.requirementId);
  return {routine,primary,profiles:country&&primary!==nationality?profiles.filter(i=>i!==nationality):profiles,absent};
}

// Match the exact work generated by the saved birthday plan. Its date
// changes where it appears, never its completion, approval or audit state.
function pastBirthdayWork(moments:GuestMomentState,day:string,runtime:DeskContext){
  const executions=new Map<string,string>();
  const departments=new Map<string,{date:string;stay:string;department:string;tasks:string[]}>();
  const activations=new Map<string,{date:string;ref:string}>();
  for(const moment of Object.values(moments)){
    const date=pastCelebrationDate(moment,day);
    if(!date||moment.kind!=='BIRTHDAY')continue;
    for(const id of [moment.executionRequirementId,moment.requirementId])if(id)executions.set(id,date);
    if(!moment.reservationID)continue;
    if(moment.activationRequirementId&&moment.guestID&&moment.birthdayDate){
      activations.set(moment.activationRequirementId,{date,ref:birthdayOccurrence(moment.guestID,moment.reservationID,moment.birthdayDate)});
    }
    const plan=moment.decision;
    if(!moment.key||!moment.executionRequirementId||!plan?.decidedAt||!Array.isArray(plan.work))continue;
    for(const work of plan.work){
      const ref='guest-moment-work:'+moment.key+':'+planVersion(plan)+':'+work.function;
      departments.set(ref,{date,stay:moment.reservationID,department:work.function,tasks:plan.generatedTaskIds??[]});
    }
  }
  return (req:Requirement,item:ControlQueueItem)=>{
    const ref=req.sourceRef;
    if(req.propertyId!==PROPERTY_ID||item.sourceRef!==ref||req.source!=='GUEST')return;
    if(ref.startsWith('guest-moment-execution:'))return executions.get(req.id);
    // Keep distinct follow-ups, blocked work and actual reviews in the queue.
    if(req.status!=='OPEN'||item.requirementStatus!=='OPEN'||item.physicalExecutionBlocked||
      req.relatedRequirementIds?.length||req.policy.independentVerification||req.policy.checklistId)return;
    const activation=activations.get(req.id);
    if(activation&&activation.ref===ref&&req.subjectType==='OTHER'&&req.subjectId===ref&&
       req.policy.standardId==='std-guest-birthday-activation')return activation.date;
    const work=departments.get(ref);
    if(!work||req.subjectType!=='RESERVATION'||req.subjectId!==work.stay||req.ownerFunction!==work.department||
       req.policy.source!=='SOURCE_TRUTH'||req.policy.verificationPolicy!=='SELF'||req.policy.standardId)return;
    const separate=runtime.tasks?.some(t=>t.requirementId===req.id&&t.status!=='VERIFIED'&&
      (t.source!=='REQUIREMENT'||t.sourceRef!==req.id||!work.tasks.includes(t.id)));
    if(!separate)return work.date;
  };
}

function selectDeeperHouseAlerts(queue:ControlQueue, rows:Requirement[],occupied:BedOccupancyHistory,tools:Partial<ToolsState>,moments:GuestMomentState,runtime:DeskContext){
  const requirementMap=new Map(rows.map(row=>[row.id,row]));
  const cases=new Map(runtime.guestCases?.map(row=>[row.id,row]));
  const openTasks=new Set(runtime.tasks?.filter(task=>task.status!=='VERIFIED').map(task=>task.requirementId));
  const retiredIds=new Set(rows.filter(retiredDeskRecord).map(row=>row.id));
  const operatingDate=operatingDateFor(new Date(queue.asOf));
  // Match exact saved identities. Missing evidence, separate inspections and
  // general follow-ups must never disappear because of an old timestamp.
  const closed=new Set(tools.maintenanceTickets?.filter(t=>t.ownerClosure).map(t=>t.id));
  const occurrences=new Map(tools.calendarEvents?.map(e=>[e.id,e]));
  const birthdayDate=pastBirthdayWork(moments,operatingDate,runtime);
  const pastWork:{item:ControlQueueItem;reason:string;deskClosedAt?:string}[]=[];
  const panelItems=queue.items.filter(item=>{
    if(retiredIds.has(item.requirementId))return false;
    const requirement=requirementMap.get(item.requirementId);
    if(requirement&&roomMoveClearedFromPanel(requirement,occupied,queue.asOf))return false;
    if(requirement){
      const ref=requirement.sourceRef;
      // Remove only the generic confirmation prompt. Distinct work, including
      // governed follow-up on the very same case, retains its own lifecycle.
      if(requirement.source==='GUEST'&&requirement.subjectType==='GUEST_CASE'&&requirement.status==='WAITING_VERIFICATION'
        &&requirement.propertyId===PROPERTY_ID&&requirement.subjectId===ref&&requirement.guestCaseId===ref
        &&item.sourceRef===ref&&(item.requirementStatus||item.status)==='WAITING_VERIFICATION'&&!item.physicalExecutionBlocked
        &&Array.isArray(runtime.tasks)&&!openTasks.has(requirement.id)){
        const row=cases.get(ref),policy=requirement.policy;
        if(row&&deskClosureWithoutFollowUp(row)&&row.caseClosure&&Date.parse(row.caseClosure.at)<=Date.parse(queue.asOf)
          &&policy.source==='SOURCE_TRUTH'&&policy.verificationPolicy==='SOURCE'&&!policy.independentVerification
          &&!policy.standardId&&!policy.checklistId&&!policy.guestOperationalHandoff&&policy.evidencePolicy?.length===0
          &&(policy.guestCaseVersion??0)===(row.lifecycleVersion??0)
          &&(!policy.guestCaseReopenedAt||Date.parse(row.caseClosure.at)>Date.parse(policy.guestCaseReopenedAt))){
          pastWork.push({item,reason:'Handled at Front Desk · No follow-up required',deskClosedAt:row.caseClosure.at});
          return false;
        }
      }
      const pastBirthday=birthdayDate(requirement,item);
      let reason='';
      if(requirement.source==='MAINTENANCE'&&requirement.maintenanceId&&closed.has(requirement.maintenanceId)){
        reason='Repair closed by Owner';
      }else if(pastBirthday){
        reason='Celebration date passed · '+pastBirthday;
      }else if(requirement.source==='EVENT'&&ref.startsWith('event-readiness:')){
        const event=occurrences.get(ref.slice('event-readiness:'.length));
        if(event){
          const start=eventStartAt(event);
          if(event.status==='ARCHIVED'||event.briefArchive)reason='Event archived';
          else if(start&&start.getTime()<=Date.parse(queue.asOf))reason='Event preparation ended · '+event.date;
        }
      }
      if(reason){pastWork.push({item,reason});return false;}
    }
    if(item.requirementSource!=="CLOUDBEDS"||item.standardId!=="std-capacity-exception")return true;
    const capacityDate=/^capacity:(\d{4}-\d{2}-\d{2}):(?:PROPERTY|ROOM_TYPE:[^:]+):cycle:\d+$/.exec(item.sourceRef)?.[1];
    return !capacityDate||capacityDate>=operatingDate;
  });
  const focus=managementFocus(panelItems,requirementMap,runtime,operatingDate);
  const alertItems=panelItems.filter(item=>!focus.routine.has(item.requirementId)&&
    !pastBarTarget(item.sourceRef,operatingDate)&&!isHousekeepingAlertPaused(requirementMap.get(item.requirementId)??item));
  const attentionSummary={needsAttention:alertItems.filter(item=>item.actionableNow!==false).length,atRisk:alertItems.filter(isAtRisk).length};
  return {panelItems,alertItems,attentionSummary,requirementMap,retiredIds,pastWork,focus};
}

export function buildDeeperHouseReadModel(queue:ControlQueue,history:Requirement[],events:OperationalEvent[],runtime:Partial<RuntimeState>&DeskContext={},tools:Partial<ToolsState>={},currentRequirements:Requirement[]=[],occupied:BedOccupancyHistory={},moments:GuestMomentState={}):DeeperHouseReadModel{
  const {panelItems,alertItems,attentionSummary,requirementMap,retiredIds,pastWork,focus}=selectDeeperHouseAlerts(queue,[...history,...currentRequirements],occupied,tools,moments,runtime);
  const requirements=panelItems.filter(item=>item.actionableNow!==false).slice(0,40);
  if(requirements.length<40)requirements.push(...panelItems.filter(item=>item.actionableNow===false).slice(0,40-requirements.length));
  const currentIds=new Set(panelItems.map(item=>item.requirementId));
  const names=new Map((tools.people||[]).map(person=>[person.id,person.name]));
  const guestConsequence=buildGuestConsequenceVerificationQueue({
    requirements:[...requirementMap.values()].filter(row=>currentIds.has(row.id)),guestCases:(runtime.guestCases||[]).filter(row=>!retiredDeskCase(row)),tasks:runtime.tasks||[],
  });
  const alertIds=new Set(alertItems.map(item=>item.requirementId));
  const recent=history.filter(row=>!retiredDeskRecord(row));
  const review={
    pastWork:pastWork.map(({item,...details})=>({...details,row:reviewRow(item,false,false,queue.asOf,names.get(item.owner))})),
    rows:panelItems.map(item=>{
      const row=reviewRow(item,alertIds.has(item.requirementId),isAtRisk(item),queue.asOf,names.get(item.owner));
      if(item!==focus.primary)return row;
      return {...row,observation:focus.absent?'Guest profiles · Check country coverage':'Guest profiles · Check unresolved records',
        requiredOutcome:focus.absent?'Check whether Cloudbeds returned nationality or country of residence for these guests.':'Reconcile missing identities or conflicting profile information with Cloudbeds.',
        next:focus.absent?'Review the country fields in Cloudbeds.':'Review the profile records with Front Desk.',
        profileSources:focus.profiles.map(i=>({id:i.requirementId,label:i.observation}))};
    }),
    repeats:repeatedRejections(recent),sampleSize:recent.length,
  };
  const doing=alertItems.length||!panelItems.length?executionSummary(alertItems):[];
  return{
    ok:true,asOf:new Date().toISOString(),attentionSummary,review,
    metrics:{
      needsAttention:panelItems.filter(item=>item.actionableNow!==false&&!focus.routine.has(item.requirementId)).length,atRisk:panelItems.filter(isAtRisk).length,
      awaitingVerification:panelItems.filter(item=>item.status==="WAITING_VERIFICATION").length,
      withoutStandard:panelItems.filter(item=>item.policySource==="LEGACY_UNBOUND").length,
    },
    understands:alertItems.slice(0,6).map(item=>understanding(item,requirementMap.get(item.requirementId))),doing,
    changes:events.filter(event=>!retiredIds.has(event.requirementId||"")&&!/^(arrival-ready-|departure-reconcile-|capacity:|FD-AUTO-(NOSHOW|LATE)-)/.test(event.sourceRef||"")).slice(0,10).map(event=>changeFor(event,requirementMap)),patterns:learningPatterns(recent),
    requirementPopulation:{status:"COMPLETE",total:panelItems.length,visible:requirements.length},requirements,
    guestConsequenceVerification:{
      counts:guestConsequence.counts,
      items:guestConsequence.items.slice(0,40).map(item=>({...item,ownerName:item.ownerPersonId?names.get(item.ownerPersonId)||item.ownerPersonId:"UNASSIGNED"})),
    },
  };
}

async function readDeeperHouseQueue(){
  const documents=readCurrentDemandDocuments();
  const population=await getCurrentRequirementPopulation({documents});
  const queue=await getRetainedControlQueue({population,documents});
  const needsOccupancy=population.current.some(row=>row.sourceRef.startsWith('FD-AUTO-MOVE-')||row.sourceRef.includes(':move:room-move:'));
  const needsEvents=population.current.some(r=>r.sourceRef.startsWith('event-readiness:'));
  const needsBirthdays=population.current.some(r=>r.source==='GUEST'&&
    (r.sourceRef.startsWith('guest-moment-execution:')||r.sourceRef.startsWith('guest-moment-work:')||r.sourceRef.startsWith('birthday:')));
  const [saved,calendar,birthdays,document]=await Promise.all([
    needsOccupancy?readSharedDocumentFields(assignmentHistoryScope,['lastOccupiedAt']):null,
    needsEvents?readSharedDocumentFields('tools',['calendarEvents']):null,
    needsBirthdays?readGuestMoments():null,documents.tools,
  ]);
  const tools={...(document?.state as Partial<ToolsState>),...(calendar?.state as Partial<ToolsState>)};
  const occupied=(saved?.state as {lastOccupiedAt?:BedOccupancyHistory}|undefined)?.lastOccupiedAt||{};
  return {queue,population,tools,occupied,moments:birthdays?.state||{}};
}

export async function getDeeperHouseRiskCount(){
  const {queue,population,occupied,tools,moments}=await readDeeperHouseQueue();
  const {attentionSummary}=selectDeeperHouseAlerts(queue,population.current,occupied,tools,moments,population.context);
  const complete=population.sourceEstablished&&population.uncertain.length===0;
  return {atRisk:attentionSummary.atRisk||complete?attentionSummary.atRisk:null,asOf:queue.asOf};
}

export async function getDeeperHouseReadModel(){
  // Deeper House is a read model. It must be able to render durable canonical
  // state even when a live source or reconciliation pass is temporarily down.
  // Reconciliation remains the job of the Requirement engine; this page reads
  // the Requirements and Operational Events already committed to history.
  const [{queue,population,tools,occupied,moments},history,events]=await Promise.all([
    readDeeperHouseQueue(),listRequirements({propertyId:PROPERTY_ID,activeOnly:false,limit:200}),listOperationalEvents({limit:40}),
  ]);
  const runtime={guestCases:population.context.guestCases,tasks:population.context.tasks,controls:population.context.controls};
  const model=buildDeeperHouseReadModel(queue,history,events,runtime,tools,population.current,occupied,moments);
  return {...model,currentRelevance:{status:population.sourceEstablished?'ESTABLISHED' as const:'INCOMPLETE' as const,uncertain:population.uncertain.length},patterns:model.patterns.map(row=>({...row,title:`Recent retained history · ${row.title}`,detail:`Recent retained history sample (up to 200 records). ${row.detail}`})),historyCoverage:{scope:"RECENT" as const,limit:200}};
}
