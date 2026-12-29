import {readHandoverPlanner} from '@/server/handover-planner';
import {blockedPlan} from '@/domain/handover-plan';
import {HANDOVER_PROPERTY,parseHandoverContext,personalHandoverAccess,personalHandoverItems,scopedHandoverRows,summarizeHandover} from '@/domain/handover-context';
import {passiveProfileMonitor} from '@/domain/handover-profile-monitor';
import {sourceOnlyHandoverReminder,routineHousekeepingHandoverReminder} from '@/domain/handover-source-reminders';
import {handoverGuestHistory} from '@/server/handover-guest-reminders';
import {getRetainedControlQueue} from "@/server/control-engine";
import {cookies} from "next/headers";
import {hasPermission} from "@/config/access/permissions";
import {applyRequirementLifecycle,requirementClockSummary,requirementTransferPending} from "@/domain/requirement-lifecycle";
import {permissionDenied,resolvedAccessProfileForUser,userHasPermissionResolved} from "@/server/access-control";
import {getCurrentRequirementPopulation} from "@/server/current-requirement-demand";
import {sessionUser} from "@/server/house-store";
import {canonicalPersonForUser,listCanonicalPeople} from "@/server/person-model";
import {readOperatingMode} from "@/server/operating-mode";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const priorityRank={CRITICAL:0,HIGH:1,NORMAL:2,LOW:3} as const;

export async function GET(request:Request){
 const url=new URL(request.url),context=parseHandoverContext(url.searchParams.get("context"));
 if(!context||[...url.searchParams.keys()].some(key=>!["context","summary"].includes(key))||url.searchParams.getAll("context").length>1||url.searchParams.getAll("summary").length>1||url.searchParams.has("summary")&&url.searchParams.get("summary")!=="1")return Response.json({ok:false,error:"Choose a recognized Handover context."},{status:400,headers:{"cache-control":"no-store"}});
 const store=await cookies(),user=await sessionUser(store.get("houseos_session")?.value);
 if(!user)return Response.json({error:"Authentication required."},{status:401});
 const profile=await resolvedAccessProfileForUser(user);if(!profile)return Response.json({error:"Access profile unavailable."},{status:403});
 if(context==='personal'){
  if(!personalHandoverAccess(profile))return Response.json({ok:false,error:'Personal Handover requires existing staff execution access to this property.'},{status:403,headers:{'cache-control':'no-store'}});
 }else{
  if(!await userHasPermissionResolved(user,"OPERATIONS_VIEW",HANDOVER_PROPERTY))return permissionDenied("OPERATIONS_VIEW");
  if(!await userHasPermissionResolved(user,"HANDOVER_VIEW",HANDOVER_PROPERTY))return permissionDenied("HANDOVER_VIEW");
 }
 try {
 if(url.searchParams.get("summary")==="1"&&request.headers.get('x-handover-view')==='connected'){
  const {workService}=await import('@/server/handover-board');
  const {summary}=await workService(user,profile,null,undefined,context);
  return Response.json({ok:true,summary},{headers:{'cache-control':'private, no-store',Vary:'Cookie, X-Handover-View'}});
 }
 const currentPerson=await canonicalPersonForUser(user.id);
 if(context==='personal'&&(!currentPerson||!currentPerson.active||!currentPerson.operational||currentPerson.auth?.userId!==user.id||!currentPerson.auth.active))return Response.json({ok:false,error:'Personal coverage is unavailable until this account is explicitly linked to an active Person.'},{status:409,headers:{'cache-control':'no-store'}});
 const [population,people,mode]=await Promise.all([getCurrentRequirementPopulation(),context==='personal'?Promise.resolve([]):listCanonicalPeople(),context==='personal'?Promise.resolve(null):readOperatingMode()]);
 const controls=population.controls;
 const current=population.current.filter(row=>row.propertyId===HANDOVER_PROPERTY).map(row=>applyRequirementLifecycle(row,controls[row.id]));
 const {historicalIds,unconfirmedIds}=context==='personal'?{historicalIds:new Set<string>(),unconfirmedIds:new Set<string>()}:await handoverGuestHistory(current,population.context);
 const queue=await getRetainedControlQueue({population});
 const currentItems=new Map(queue.items.map(item=>[item.requirementId,item]));
 const linkedIds=new Set(current.flatMap(row=>row.relatedRequirementIds||[]));
 const requirements=current.filter(row=>!historicalIds.has(row.id)&&(linkedIds.has(row.id)||
  !passiveProfileMonitor(row,population.context,currentItems.get(row.id)?.escalation?.acknowledged)&&
  !sourceOnlyHandoverReminder(row,population.context,currentItems.get(row.id)?.escalation?.acknowledged)&&
  !routineHousekeepingHandoverReminder(row,population.context,currentItems.get(row.id)?.escalation?.acknowledged))),issues=requirements.flatMap(row=>[row.policy.creationIssue,row.policy.deadlineIssue].filter(Boolean));
 const visibleIds=new Set(requirements.map(row=>row.id));
 const uncertainIds=new Set([...unconfirmedIds,...population.uncertain.filter(row=>visibleIds.has(row.requirement.id)).map(row=>row.requirement.id)]);
 const readiness=issues.length||uncertainIds.size||!population.sourceEstablished?'INCOMPLETE':'COMPLETE';
 const personNames=new Map(people.map(person=>[person.id,person.displayName]));
 const activePeople=people.filter(person=>person.active&&person.operational).map(person=>({id:person.id,name:person.displayName,primaryFunction:person.primaryFunction||null})).sort((a,b)=>a.name.localeCompare(b.name));
 const rows=requirements.filter(row=>currentItems.has(row.id)).map(requirement=>{const control=controls[requirement.id]||null,transfer=control?.transfer||null,pending=requirementTransferPending(transfer);return{requirement,canonicalHref:`/operations/requirements/${encodeURIComponent(requirement.id)}`,control,clocks:requirementClockSummary(requirement,control),ownerName:requirement.assignedPersonId?personNames.get(requirement.assignedPersonId)||requirement.assignedPersonId:requirement.ownerFunction,transfer:transfer?{...transfer,pending,previousPersonName:transfer.previousPersonId?personNames.get(transfer.previousPersonId)||transfer.previousPersonId:null,nextPersonName:personNames.get(transfer.nextPersonId)||transfer.nextPersonId}:null,canAcceptTransfer:Boolean(hasPermission(profile,'SHIFT_EXECUTION')&&pending&&currentPerson?.id===transfer?.nextPersonId)}}).sort((a,b)=>priorityRank[a.requirement.priority]-priorityRank[b.requirement.priority]||(a.requirement.deadline||"9999").localeCompare(b.requirement.deadline||"9999")||a.requirement.createdAt.localeCompare(b.requirement.createdAt));
 const selected=scopedHandoverRows(rows,context,currentPerson?.id||null,people),coverage="Relevant current Requirements only; this is not a complete inventory of every House OS workflow.";
 const selectedIssues=selected.flatMap(row=>[row.requirement.policy.creationIssue,row.requirement.policy.deadlineIssue].filter(Boolean)),selectedUncertain=selected.filter(row=>uncertainIds.has(row.requirement.id)).length,selectedReadiness=selectedIssues.length||selectedUncertain||!population.sourceEstablished?'INCOMPLETE':'COMPLETE';
 const summary=summarizeHandover(selected,context,currentPerson?.id||null,context==='house'?readiness:selectedReadiness,coverage);
 if(url.searchParams.get("summary")==="1")return Response.json({ok:true,summary},{headers:{"cache-control":"no-store"}});
 if(context==='personal')return Response.json({ok:true,context,summary,items:personalHandoverItems(selected,currentPerson!.id,hasPermission(profile,'SHIFT_EXECUTION'),hasPermission(profile,'OPERATIONS_VIEW'))},{headers:{'cache-control':'no-store'}});
 const canManage=hasPermission(profile,'RESPONSIBLE_PERSON_SET');
 const planner=canManage&&selected.some(r=>!r.transfer?.pending)?await readHandoverPlanner(profile,people).catch(()=>null):null;
 const planned=canManage?selected.map(row=>row.transfer?.pending?row:{...row,plan:planner?planner(row.requirement):blockedPlan('Coverage unavailable. Refresh before handing over.')}):selected;
 return Response.json({ok:true,context,currentPerson:currentPerson?{id:currentPerson.id,name:currentPerson.displayName}:null,canManage:hasPermission(profile,"RESPONSIBLE_PERSON_SET"),people:hasPermission(profile,"RESPONSIBLE_PERSON_SET")?activePeople:[],operatingMode:mode!.state.mode,readiness:summary.readiness,readinessIssueCount:context==='house'?issues.length:selectedIssues.length,currentRelevanceUncertain:context==='house'?uncertainIds.size:selectedUncertain,coverage,rows:planned},{headers:{"cache-control":"no-store"}});
 } catch { return Response.json({ok:false,readiness:"UNAVAILABLE",error:"Handover coverage could not be established. A required source or projection is unavailable. Retry before relying on this queue."},{status:503,headers:{"cache-control":"no-store"}}); }
}
