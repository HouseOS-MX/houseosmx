import {personalHandoverAccess} from '@/domain/handover-context';
import {createHash} from 'node:crypto';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {applyCaseTransition,type CaseMutation} from '@/domain/guest-case-lifecycle';
import {operationalHandoffRequirement} from '@/domain/guest-operational-handoff';
import {deskCaseActions,guestCaseProperty} from '@/domain/front-desk-guest-resolution';
import type {GuestCase} from '@/domain/types';
import {resolvedAccessProfileForUser} from './access-control';
import {canonicalPersonForUser,canonicalPersonInPopulation,listCanonicalPeople} from './person-model';
import {readHouseForGuestCaseAction,listAllUsers,type StoredUser} from './house-store';
import {readCurrentHouseFields} from './operational-read-projections';
import {appendOperationalEventOnce,getRequirementById,listOperationalEvents} from './binding-store';
import {getRequirementLifecycleControl,updateRequirementLifecycleControl} from './requirement-lifecycle-store';
import {reconcileRoutedGuestCaseRequirements} from './requirement-engine';
import {GuestCaseFollowUpPending} from './guest-case-service';
import {applyRequirementLifecycle} from '@/domain/requirement-lifecycle';
import {activeRequirement} from '@/domain/requirement';

const uuid=(value:unknown)=>{const h=createHash('sha256').update(JSON.stringify(value)).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;};
export async function eligibleGuestHandoffRecipients(){
 const users=await listAllUsers(),people=await listCanonicalPeople(users);
 const eligible=await Promise.all(people.filter(p=>p.active&&p.operational&&!p.bindingIssue&&p.auth?.active).map(async p=>{
  const user=users.find(u=>u.id===p.auth!.userId);if(!user)return null;
  const profile=await resolvedAccessProfileForUser(user);
  return profile&&hasPropertyAccess(profile,guestCaseProperty)&&hasPermission(profile,'SHIFT_EXECUTION')&&personalHandoverAccess(profile)
   ?{id:p.id,name:p.displayName,primaryFunction:p.primaryFunction||'',userId:user.id,canRoute:hasPermission(profile,'FRONT_DESK_VIEW')&&(hasPermission(profile,'GUEST_VIEW')||hasPermission(profile,'GUEST_CASE_VIEW'))}:null;
 }));
 return eligible.filter((p):p is NonNullable<typeof p>=>Boolean(p));
}
export async function guestHandoffProof(row:GuestCase){
 const h=row.operationalHandoff;if(!h)return null;
 const [task,control,events]=await Promise.all([getRequirementById(h.requirementId),getRequirementLifecycleControl(h.requirementId),listOperationalEvents({requirementId:h.requirementId,limit:1000})]);
 const transfer=control?.transfer;
 const receipts=row.lifecycleHistory?.filter(entry=>entry.operationId===h.operationId);let exactRequest=false;
 try{const request=JSON.parse(receipts?.[0]?.request||'null');exactRequest=request?.type==='ROUTE_OPERATIONAL_CAUSE'&&request.recipientPersonId===h.recipientPersonId&&request.instruction===h.instruction;}catch{/* Unconfirmed original intent. */}
 const confirmed=Boolean(receipts?.length===1&&receipts[0].actorId===h.senderUserId&&receipts[0].action==='ROUTE_OPERATIONAL_CAUSE'&&receipts[0].at===h.requestedAt&&exactRequest
  &&task&&task.propertyId===guestCaseProperty&&task.source==='GUEST'&&task.sourceRef===row.id&&task.guestCaseId===row.id&&task.policy.guestOperationalHandoff?.operationId===h.operationId&&task.policy.guestOperationalHandoff.caseId===row.id
  &&task.requiredOutcome===h.instruction&&transfer?.nextPersonId===h.recipientPersonId&&transfer.transferredAt===h.requestedAt&&transfer.transferredBy===h.senderName
  &&events.some(event=>event.id===uuid([h.requirementId,'notification'])&&event.personId===h.recipientPersonId&&event.payload.operationId===h.operationId&&event.payload.actorUserId===h.senderUserId));
 const acceptanceConfirmed=Boolean(confirmed&&transfer?.acceptedAt&&events.some(event=>event.id===uuid([h.requirementId,'accepted'])&&event.personId===h.recipientPersonId
  &&event.payload.acceptedAt===transfer.acceptedAt&&event.payload.actorUserId===transfer.humanAttribution?.acceptedBy?.actorUserId));
 const effective=task?applyRequirementLifecycle(task,control):null;
 return {confirmed,taskStatus:effective?.status||null,actionable:Boolean(effective&&activeRequirement(effective)),acceptanceConfirmed,acceptancePending:Boolean(confirmed&&effective&&activeRequirement(effective)&&!transfer?.acceptedAt),acceptanceUnconfirmed:Boolean(transfer?.acceptedAt&&!acceptanceConfirmed),requirementId:h.requirementId,recipientPersonId:h.recipientPersonId,recipientName:h.recipientName,requestedAt:h.requestedAt,
  acceptedAt:acceptanceConfirmed?transfer?.acceptedAt||null:null,acceptedBy:acceptanceConfirmed?transfer?.acceptedBy||null:null,
  acceptedByUserId:acceptanceConfirmed?transfer?.humanAttribution?.acceptedBy?.actorUserId||null:null};
}
/** Same named-transfer store/attribution, with one deterministic audit so an
 * interrupted acceptance can be checked or explicitly finished without copies. */
export async function acceptGuestHandoffRequirement(requirementId:string,user:StoredUser){
 const [profile,person,task]=await Promise.all([resolvedAccessProfileForUser(user),canonicalPersonForUser(user.id),getRequirementById(requirementId)]);
 if(!profile||!hasPropertyAccess(profile,guestCaseProperty)||!hasPermission(profile,'SHIFT_EXECUTION')||!personalHandoverAccess(profile)||!person?.active||!person.auth?.active||person.auth.userId!==user.id)throw Error('Active property-authorized staff execution access is required.');
 if(task?.propertyId!==guestCaseProperty||!task.policy.guestOperationalHandoff||!task.guestCaseId)throw Error('Operational handoff unavailable.');
 const row=await readGuestHandoffCase(task.guestCaseId),h=row.operationalHandoff;
 const beforeProof=await guestHandoffProof(row);
 if(h?.requirementId!==requirementId||h.recipientPersonId!==person.id||!beforeProof?.confirmed||!beforeProof.actionable)throw Error('Only the named recipient may accept this current confirmed handoff.');
 const at=new Date().toISOString();
 const {control}=await updateRequirementLifecycleControl(requirementId,user.displayName,current=>{
  const transfer=current.transfer;
  if(transfer?.nextPersonId!==person.id||transfer.transferredAt!==h.requestedAt)throw Error('The saved transfer changed.');
  if(transfer.acceptedAt){if(transfer.humanAttribution?.acceptedBy?.actorUserId!==user.id)throw Error('Acceptance belongs to another authenticated actor.');return current;}
  return {...current,transfer:{...transfer,acceptedAt:at,acceptedBy:user.displayName},updatedAt:at};
 });
 const accepted=control.transfer!;
 await appendOperationalEventOnce({id:uuid([requirementId,'accepted']),occurredAt:accepted.acceptedAt!,propertyId:guestCaseProperty,eventType:'GUEST_OPERATIONAL_HANDOFF_ACCEPTED',source:'GUEST_RECOVERY',sourceRef:row.id,entityType:'GUEST_CASE',entityId:row.id,requirementId,personId:person.id,actor:user.displayName,correlationId:h.operationId,payload:{operationId:h.operationId,acceptedAt:accepted.acceptedAt,guestRecoveryStillRequired:true,restorationConfirmed:false}});
 const proof=await guestHandoffProof(row);if(!proof?.acceptanceConfirmed)throw Error('Acceptance is saved but its audit confirmation is unavailable.');return proof;
}
export async function readGuestHandoffCase(id:string){
 const document=await readCurrentHouseFields(['guestCases']);
 const rows=(document?.state as {guestCases?:GuestCase[]})?.guestCases?.filter(row=>row.id===id);
 if(rows?.length!==1)throw Error('One canonical guest case is required.');return rows[0];
}
export async function routeGuestCaseCause(id:string,input:{recipientPersonId:string;instruction:string},user:StoredUser,mutation:CaseMutation){
 const profile=await resolvedAccessProfileForUser(user);
 if(!profile||!hasPropertyAccess(profile,guestCaseProperty)||!hasPermission(profile,'FRONT_DESK_VIEW')||!hasPermission(profile,'SHIFT_EXECUTION')||!(hasPermission(profile,'GUEST_VIEW')||hasPermission(profile,'GUEST_CASE_VIEW')))throw Error('Front Desk guest-case execution authority is required.');
 if(!input.recipientPersonId||input.instruction.trim().length<5||input.instruction.length>2000)throw Error('Choose a recipient and describe the operational work.');
 const recipients=await eligibleGuestHandoffRecipients(),recipient=recipients.find(p=>p.id===input.recipientPersonId);
 if(!recipient)throw Error('The receiving Person needs active, property-authorized staff execution access.');
 if(recipient.userId===user.id)throw Error('Choose another eligible Person for this operational handoff.');
 const people=await listCanonicalPeople(),sender=canonicalPersonInPopulation(user.id,people);
 if(sender&&(!sender.active||!sender.auth?.active))throw Error('The sender Person is inactive.');
 const request={type:'ROUTE_OPERATIONAL_CAUSE' as const,recipientPersonId:recipient.id,instruction:input.instruction.trim()};
 let saved:GuestCase|undefined;
 for(let attempt=0;attempt<5;attempt++){
  const source=await readHouseForGuestCaseAction(id),rows=(source.document?.state as {guestCases?:GuestCase[]})?.guestCases?.filter(row=>row.id===id);
  if(rows?.length!==1)throw Error('One canonical guest case is required.');const prior=rows[0];
  // The existing Bed Bugs recovery API permits routing while containment stays
  // active. Naming its receiver must not clear, or block, that protected work;
  // its source reconciliation still takes the complete physical-source path.
  const protectedRecovery=prior.category==='Bed Bugs';
  if(prior.noShow||prior.conduct||prior.cleaningObstruction||!protectedRecovery&&(prior.containment||prior.blockedUnitIds?.length||prior.category==='Room move turnover'))throw Error('Use the case-specific protected workflow.');
  if(!protectedRecovery&&!prior.lifecycleHistory?.some(entry=>entry.operationId===mutation.operationId)&&!deskCaseActions(prior,profile).includes('ROUTE_OPERATIONAL_CAUSE'))throw Error('This case requires its existing protected workflow.');
  const next=applyCaseTransition(prior,request,mutation,{id:user.id,displayName:user.displayName},new Date().toISOString());
  if(next===prior){saved=prior;break;}
  const [currentPeople,currentUsers]=await Promise.all([eligibleGuestHandoffRecipients(),listAllUsers()]);
  const currentUser=currentUsers.find(actor=>actor.id===user.id&&actor.active),currentProfile=currentUser?await resolvedAccessProfileForUser(currentUser):null;
  if(!currentPeople.some(p=>p.id===recipient.id&&p.userId===recipient.userId)||!currentProfile||!hasPropertyAccess(currentProfile,guestCaseProperty)||!hasPermission(currentProfile,'FRONT_DESK_VIEW')||!hasPermission(currentProfile,'SHIFT_EXECUTION')||!(hasPermission(currentProfile,'GUEST_VIEW')||hasPermission(currentProfile,'GUEST_CASE_VIEW')))throw Error('Sender or recipient access changed. No handoff was sent.');
  const at=next.lifecycleHistory!.at(-1)!.at;
  const routed:GuestCase={...next,opsOwner:recipient.name,operationalHandoff:{operationId:mutation.operationId,expectedVersion:mutation.expectedVersion,requirementId:uuid([guestCaseProperty,id,mutation.operationId,'ops']),recipientPersonId:recipient.id,recipientName:recipient.name,senderPersonId:sender?.id,senderUserId:user.id,senderName:user.displayName,requestedAt:at,instruction:request.instruction}};
  const result=await source.save(routed,user.displayName);
  if(result.ok){saved=(result.document.state as {guestCases:GuestCase[]}).guestCases.find(row=>row.id===id);break;}
 }
 if(!saved)throw Error('Guest case changed on another device. Refresh before deciding.');
 const h=saved.operationalHandoff;
 if(!h||h.operationId!==mutation.operationId||h.recipientPersonId!==recipient.id)throw Error('The original handoff could not be matched.');
 try{
  await reconcileRoutedGuestCaseRequirements(id);
  const task=await getRequirementById(h.requirementId),expected=operationalHandoffRequirement(saved,guestCaseProperty);
  if(!task||!expected||task.key!==expected.key||task.requiredOutcome!==h.instruction)throw Error('The linked operational task is unconfirmed.');
  await updateRequirementLifecycleControl(task.id,user.displayName,current=>{
   if(current.transfer){if(current.transfer.nextPersonId!==h.recipientPersonId||current.transfer.transferredAt!==h.requestedAt)throw Error('The task handoff changed.');return current;}
   return {...current,transfer:{previousPersonId:h.senderPersonId,nextPersonId:h.recipientPersonId,reason:h.instruction,transferredAt:h.requestedAt,transferredBy:h.senderName},updatedAt:h.requestedAt};
  });
  await appendOperationalEventOnce({id:uuid([h.requirementId,'notification']),occurredAt:h.requestedAt,propertyId:guestCaseProperty,eventType:'GUEST_OPERATIONAL_HANDOFF_SENT',source:'GUEST_RECOVERY',sourceRef:id,entityType:'GUEST_CASE',entityId:id,requirementId:task.id,personId:h.recipientPersonId,actor:h.senderName,correlationId:h.operationId,payload:{operationId:h.operationId,recipientPersonId:h.recipientPersonId,requirementId:task.id,acceptance:'PENDING',guestRecoveryStillRequired:true}});
  if(!(await guestHandoffProof(saved))?.confirmed)throw Error('The saved handoff is unconfirmed.');
 }catch{throw new GuestCaseFollowUpPending(saved);}
 return saved;
}
