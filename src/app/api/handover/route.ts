import {eligibleHandoverReceivers} from "@/server/handover-receivers";
import {cookies} from "next/headers";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {requirementClockSummary,requirementTransferPending} from "@/domain/requirement-lifecycle";
import {permissionDenied,resolvedAccessProfileForUser,userHasPermissionResolved} from "@/server/access-control";
import {getRequirementQueue} from "@/server/requirement-engine";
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
 if(!await userHasPermissionResolved(user,"HANDOVER_VIEW"))return permissionDenied("HANDOVER_VIEW");
 const profile=await resolvedAccessProfileForUser(user);if(!profile)return Response.json({error:"Access profile unavailable."},{status:403});
 const propertyId=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192";if(!hasPropertyAccess(profile,propertyId))return Response.json({error:"Property access required."},{status:403});
 const [requirements,controls,currentPerson,people,mode]=await Promise.all([getRequirementQueue(),listRequirementLifecycleControls(),canonicalPersonForUser(user.id),listCanonicalPeople(),readOperatingMode()]);
 const personNames=new Map(people.map(person=>[person.id,person.displayName]));
 const activePeople=hasPermission(profile,"RESPONSIBLE_PERSON_SET")?await eligibleHandoverReceivers(propertyId):[];
 const rows=requirements.filter(requirement=>hasPropertyAccess(profile,requirement.propertyId)&&(hasPermission(profile,"RESPONSIBLE_PERSON_SET")||Boolean(currentPerson&&(requirement.assignedPersonId===currentPerson.id||controls[requirement.id]?.transfer?.nextPersonId===currentPerson.id)))).map(requirement=>{const control=controls[requirement.id]||null,transfer=control?.transfer||null,pending=requirementTransferPending(transfer);return{requirement,control,clocks:requirementClockSummary(requirement,control),ownerName:requirement.assignedPersonId?personNames.get(requirement.assignedPersonId)||requirement.assignedPersonId:requirement.ownerFunction,transfer:transfer?{...transfer,pending,previousPersonName:transfer.previousPersonId?personNames.get(transfer.previousPersonId)||transfer.previousPersonId:null,nextPersonName:personNames.get(transfer.nextPersonId)||transfer.nextPersonId}:null,canAcceptTransfer:Boolean(pending&&currentPerson?.id===transfer?.nextPersonId)}}).sort((a,b)=>priorityRank[a.requirement.priority]-priorityRank[b.requirement.priority]||(a.requirement.deadline||"9999").localeCompare(b.requirement.deadline||"9999")||a.requirement.createdAt.localeCompare(b.requirement.createdAt));
 return Response.json({ok:true,currentPerson:currentPerson?{id:currentPerson.id,name:currentPerson.displayName}:null,canManage:hasPermission(profile,"RESPONSIBLE_PERSON_SET"),people:hasPermission(profile,"RESPONSIBLE_PERSON_SET")?activePeople:[],operatingMode:mode.state.mode,rows},{headers:{"cache-control":"no-store"}});
}
