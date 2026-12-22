import {personalHandoverAccess} from '@/domain/handover-context';
import {cookies} from 'next/headers';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {guestCaseProperty} from '@/domain/front-desk-guest-resolution';
import {sessionUser} from '@/server/house-store';
import {canonicalPersonForUser} from '@/server/person-model';
import {resolvedAccessProfileForUser} from '@/server/access-control';
import {getRequirementById} from '@/server/binding-store';
import {eligibleGuestHandoffRecipients,guestHandoffProof,readGuestHandoffCase} from '@/server/guest-case-handoff';
export const runtime='nodejs';export const dynamic='force-dynamic';
export async function GET(request:Request){
 const headers={'cache-control':'no-store'},reply=(body:unknown,status=200)=>Response.json(body,{status,headers});
 const user=await sessionUser((await cookies()).get('houseos_session')?.value);if(!user)return reply({ok:false,error:'Authentication required.'},401);
 const profile=await resolvedAccessProfileForUser(user);
 if(!profile||!hasPropertyAccess(profile,guestCaseProperty))return reply({ok:false,error:'Property access required.'},403);
 const params=new URL(request.url).searchParams;
 if([...params.keys()].some(k=>!['caseId','taskId'].includes(k))||params.getAll('caseId').length>1||params.getAll('taskId').length>1||params.has('caseId')&&params.has('taskId'))return reply({ok:false,error:'Choose one handoff.'},400);
 const desk=hasPermission(profile,'FRONT_DESK_VIEW')&&(hasPermission(profile,'GUEST_VIEW')||hasPermission(profile,'GUEST_CASE_VIEW'))&&hasPermission(profile,'SHIFT_EXECUTION');
 try{
  if(!params.size){if(!desk)return reply({ok:false,error:'Front Desk handoff authority required.'},403);return reply({ok:true,people:(await eligibleGuestHandoffRecipients()).filter(person=>person.userId!==user.id).map(({id,name,primaryFunction})=>({id,name,primaryFunction}))});}
  let id=params.get('caseId');const taskId=params.get('taskId');
  if(taskId){const task=await getRequirementById(taskId);if(task?.propertyId!==guestCaseProperty||!task.policy.guestOperationalHandoff)return reply({ok:false,error:'Handoff unavailable.'},404);id=task.guestCaseId||null;}
  if(!id)return reply({ok:false,error:'Handoff identity required.'},400);
  const row=await readGuestHandoffCase(id),h=row.operationalHandoff;
  if(!h||taskId&&taskId!==h.requirementId)return reply({ok:false,error:'Handoff unavailable.'},404);
  const person=await canonicalPersonForUser(user.id);
  const receiver=person?.active&&person.auth?.active&&person.auth.userId===user.id&&person.id===h.recipientPersonId&&personalHandoverAccess(profile)&&hasPermission(profile,'SHIFT_EXECUTION');
  if(!desk&&!receiver)return reply({ok:false,error:'This work is not assigned to this account.'},403);
  const proof=await guestHandoffProof(row);
  return reply({ok:true,propertyId:guestCaseProperty,handoff:{...proof,instruction:h.instruction,caseId:row.id,status:row.status,operationalOutcome:row.operationalOutcome||'UNCONFIRMED',guestFollowUpOwner:desk?row.guestOwner:undefined,canAccept:Boolean(receiver&&proof?.confirmed&&proof.actionable&&!proof.acceptanceConfirmed)}});
 }catch{return reply({ok:false,error:'Saved handoff unavailable. Do not send it again.'},503);}
}
