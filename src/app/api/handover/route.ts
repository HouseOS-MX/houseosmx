import {getRetainedControlQueue} from "@/server/control-engine";
import {cookies} from "next/headers";
import {hasPermission} from "@/config/access/permissions";
import {requirementClockSummary,requirementTransferPending} from "@/domain/requirement-lifecycle";
import {permissionDenied,resolvedAccessProfileForUser,userHasPermissionResolved} from "@/server/access-control";
import {getCurrentRequirementPopulation} from "@/server/current-requirement-demand";
import {listRequirementLifecycleControls} from "@/server/requirement-lifecycle-store";
import {sessionUser} from "@/server/house-store";
import {canonicalPersonForUser,listCanonicalPeople} from "@/server/person-model";
import {readOperatingMode} from "@/server/operating-mode";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const priorityRank={CRITICAL:0,HIGH:1,NORMAL:2,LOW:3} as const;

export async function GET(){
 const store=await cookies(),user=await sessionUser(store.get("houseos_session")?.value);
 if(!user)return Response.json({error:"Authentication required."},{status:401});
 if(!await userHasPermissionResolved(user,"OPERATIONS_VIEW"))return permissionDenied("OPERATIONS_VIEW");
 if(!await userHasPermissionResolved(user,"HANDOVER_VIEW"))return permissionDenied("HANDOVER_VIEW");
 const profile=await resolvedAccessProfileForUser(user);if(!profile)return Response.json({error:"Access profile unavailable."},{status:403});
 try {
 const [population,controls,currentPerson,people,mode]=await Promise.all([getCurrentRequirementPopulation(),listRequirementLifecycleControls(),canonicalPersonForUser(user.id),listCanonicalPeople(),readOperatingMode()]);
 const requirements=population.current,issues=requirements.flatMap(row=>[row.policy.creationIssue,row.policy.deadlineIssue].filter(Boolean));
 const readiness=issues.length||!population.sourceEstablished?'INCOMPLETE':'COMPLETE';
 const personNames=new Map(people.map(person=>[person.id,person.displayName]));
 const activePeople=people.filter(person=>person.active&&person.operational).map(person=>({id:person.id,name:person.displayName,primaryFunction:person.primaryFunction||null})).sort((a,b)=>a.name.localeCompare(b.name));
 const queue=await getRetainedControlQueue({population});
 const currentIds=new Set(queue.items.map(item=>item.requirementId));
 const rows=requirements.filter(row=>currentIds.has(row.id)).map(requirement=>{const control=controls[requirement.id]||null,transfer=control?.transfer||null,pending=requirementTransferPending(transfer);return{requirement,canonicalHref:`/operations/requirements/${encodeURIComponent(requirement.id)}`,control,clocks:requirementClockSummary(requirement,control),ownerName:requirement.assignedPersonId?personNames.get(requirement.assignedPersonId)||requirement.assignedPersonId:requirement.ownerFunction,transfer:transfer?{...transfer,pending,previousPersonName:transfer.previousPersonId?personNames.get(transfer.previousPersonId)||transfer.previousPersonId:null,nextPersonName:personNames.get(transfer.nextPersonId)||transfer.nextPersonId}:null,canAcceptTransfer:Boolean(pending&&currentPerson?.id===transfer?.nextPersonId)}}).sort((a,b)=>priorityRank[a.requirement.priority]-priorityRank[b.requirement.priority]||(a.requirement.deadline||"9999").localeCompare(b.requirement.deadline||"9999")||a.requirement.createdAt.localeCompare(b.requirement.createdAt));
 return Response.json({ok:true,currentPerson:currentPerson?{id:currentPerson.id,name:currentPerson.displayName}:null,canManage:hasPermission(profile,"RESPONSIBLE_PERSON_SET"),people:hasPermission(profile,"RESPONSIBLE_PERSON_SET")?activePeople:[],operatingMode:mode.state.mode,readiness,readinessIssueCount:issues.length,currentRelevanceUncertain:population.uncertain.length,coverage:"Relevant current Requirements only; this is not a complete inventory of every House OS workflow.",rows},{headers:{"cache-control":"no-store"}});
 } catch { return Response.json({ok:false,readiness:"UNAVAILABLE",error:"Handover coverage could not be established. A required source or projection is unavailable. Retry before relying on this queue."},{status:503,headers:{"cache-control":"no-store"}}); }
}
