import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {archiveEventBrief,deleteUnusedEventBrief,eventBriefDeleteAssessment} from "@/domain/event-brief-cleanup";
import type {EventBriefArchiveReason,ToolsState} from "@/domain/tools";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {appendAuditLedger} from "@/server/audit-ledger";
import {appendOperationalEvent,listOperationalEvents,listAllRequirements} from "@/server/binding-store";
import {getSharedDocument,saveSharedDocument,sessionUser} from "@/server/house-store";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";
const stateOf=(value:unknown)=>value&&typeof value==="object"&&!Array.isArray(value)?value as ToolsState:null;

async function access(){
  const jar=await cookies(),user=await sessionUser(jar.get("houseos_session")?.value);
  if(!user)return{response:Response.json({error:"Unauthorized"},{status:401})};
  const profile=await resolvedAccessProfileForUser(user);
  if(!profile||!hasPropertyAccess(profile,PROPERTY_ID))return{response:Response.json({error:"Property access required."},{status:403})};
  if(!hasPermission(profile,"EVENT_EDIT"))return{response:Response.json({error:"Permission required: EVENT_EDIT."},{status:403})};
  return{user,profile,response:null};
}

async function postHandler(request:Request,{params}:{params:Promise<{id:string}>}){
  const actor=await access();if(actor.response||!actor.user||!actor.profile)return actor.response!;
  const {id:eventId}=await params;
  const body=await request.json().catch(()=>null) as {action?:"DELETE_DRAFT"|"ARCHIVE";reason?:EventBriefArchiveReason;otherReason?:string}|null;
  if(!body?.action||!["DELETE_DRAFT","ARCHIVE"].includes(body.action))return Response.json({error:"A valid brief lifecycle action is required."},{status:400});

  for(let attempt=0;attempt<4;attempt++){
    const document=await getSharedDocument("tools"),state=stateOf(document?.state);
    if(!state)return Response.json({error:"Canonical Tools state is unavailable."},{status:503});
    const event=state.calendarEvents.find(row=>row.id===eventId),plan=state.eventPlans.find(row=>row.eventId===eventId);
    if(!event)return Response.json({error:"Brief not found."},{status:404});
    if(body.action==="ARCHIVE"&&(event.status==="PUBLISHED"||plan?.status==="PUBLISHED")&&!hasPermission(actor.profile,"EVENT_PUBLISH"))return Response.json({error:"Permission required: EVENT_PUBLISH."},{status:403});

    let next:ToolsState;
    if(body.action==="DELETE_DRAFT"){
      let requirements,history;
      try{[requirements,history]=await Promise.all([listAllRequirements({propertyId:PROPERTY_ID,eventId}),listOperationalEvents({entityType:"EVENT",entityId:eventId,limit:1000})]);}
      catch{return Response.json({error:"Operational references could not be verified. Nothing was deleted; archive the brief instead."},{status:503});}
      const facts={requirementCount:requirements.filter(row=>row.eventId===eventId||(row.subjectType==="EVENT"&&row.subjectId===eventId)).length,operationalHistoryCount:history.length};
      const assessment=eventBriefDeleteAssessment(state,eventId,facts);
      if(!assessment.allowed)return Response.json({error:`${assessment.reasons.join(" ")} Archive the brief instead.`,deleteAllowed:false,reasons:assessment.reasons},{status:409});
      next=deleteUnusedEventBrief(state,eventId,facts);
    }else{
      next=archiveEventBrief(state,eventId,{reason:body.reason as EventBriefArchiveReason,otherReason:body.otherReason,archivedAt:new Date().toISOString(),archivedBy:actor.user.id,archivedByName:actor.user.displayName});
    }
    const saved=await saveSharedDocument("tools",next,document?.revision||0,actor.user.displayName);if(!saved.ok)continue;
    const action=body.action==="DELETE_DRAFT"?"EVENT_BRIEF_DRAFT_DELETED":"EVENT_BRIEF_ARCHIVED";
    const archive=next.calendarEvents.find(row=>row.id===eventId)?.briefArchive;
    const note=body.action==="DELETE_DRAFT"?"Unused unpublished draft permanently deleted after server reference check.":`Archived: ${archive?.reason}${archive?.otherReason?` · ${archive.otherReason}`:""}`;
    const warnings:string[]=[];
    try{await appendOperationalEvent({propertyId:PROPERTY_ID,eventType:action,source:"HOUSE_OS",entityType:"EVENT",entityId:eventId,actor:actor.user.displayName,payload:{title:event.title,reason:archive?.reason||null,otherReason:archive?.otherReason||null}})}catch{warnings.push("Operational event audit could not be appended; canonical archive metadata remains saved.")}
    try{await appendAuditLedger({actor:actor.user.displayName,action,scope:"tools",target:eventId,changedKeys:["calendarEvents","eventPlans"],source:"HOUSE_OS",beforeRevision:document?.revision||0,afterRevision:saved.document.revision,note})}catch{warnings.push("System audit ledger append failed; canonical lifecycle change remains saved.")}
    return Response.json({...saved.document,ok:true,action,eventId,warnings},{headers:{"cache-control":"no-store"}});
  }
  return Response.json({error:"Event state changed on another device. Refresh and try again."},{status:409});
}

export const POST=withHumanAttribution(postHandler);
