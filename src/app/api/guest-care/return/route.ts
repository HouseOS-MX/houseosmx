import {cookies} from 'next/headers';
import {hasPermission,hasPropertyAccess} from '@/config/access/permissions';
import {canAccessProductionPath} from '@/config/access/production-route-permissions';
import {guestCaseProperty} from '@/domain/front-desk-guest-resolution';
import {supportsReturn,type ReturnPanel} from '@/domain/guest-return';
import type {ToolsState} from '@/domain/tools';
import {accessWithRoster,resolvedAccessProfileForUser} from '@/server/access-control';
import {listUserAccessAssignments} from '@/server/access-assignments';
import {listGuestCases} from '@/server/guest-case-service';
import {activeReturns,changeReturn,ReturnConflict,returnSummary,returnToken} from '@/server/guest-returns';
import {handoverRecipients} from '@/server/handover-access';
import {listAllUsers,readSharedDocumentFields,sessionUser} from '@/server/house-store';
import {withHumanAttribution} from '@/server/human-attribution-context';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'cache-control':'private, no-store'}});

async function recipients(){
 const [tools,users,assignments]=await Promise.all([readSharedDocumentFields('tools',['people']),listAllUsers(),listUserAccessAssignments()]);
 const people=(tools?.state as ToolsState|undefined)?.people;
 if(!Array.isArray(people))throw Error('Staff directory unavailable');
 const eligible=handoverRecipients(people,users,assignments);
 return people.filter(p=>{
  const id=eligible.get(p.id);
  if(!id)return false;
  const user=users.find(u=>u.id===id);
  if(!user)return false;
  const profile=accessWithRoster(user,assignments[id]??null,people);
  return profile&&hasPermission(profile,'GUEST_CASE_VIEW')&&canAccessProductionPath(profile,'/operations/guest-care');
 }).map(p=>({id:p.id,name:p.name})).sort((a,b)=>a.name.localeCompare(b.name));
}

async function handle(request:Request){
 try{
  const actor=await sessionUser((await cookies()).get('houseos_session')?.value);
  if(!actor?.active)return reply({error:'Please sign in again.'},401);
  const profile=await resolvedAccessProfileForUser(actor);
  if(!profile||!hasPropertyAccess(profile,guestCaseProperty)||!hasPermission(profile,'GUEST_CASE_VIEW')||
    !canAccessProductionPath(profile,'/operations/guest-care'))return reply({error:'Guest Care access required.'},403);
  const canConfirm=hasPermission(profile,'SHIFT_EXECUTION')&&(hasPermission(profile,'FRONT_DESK_VIEW')||hasPermission(profile,'GUEST_CASE_EDIT'));
  const canAssign=canConfirm&&(hasPermission(profile,'GUEST_CASE_ASSIGN')||hasPermission(profile,'HOUSE_MANAGER_DAILY')||hasPermission(profile,'HANDOVER_ASSIGN'));
  const id=new URL(request.url).searchParams.get('caseId');
  const input:Record<string,unknown>|null=request.method==='POST'?await request.json().catch(()=>null):null;
  if(request.method==='POST'){
   if(!input||!['schedule','confirm'].includes(String(input.action)))return reply({error:'Choose a return action.'},400);
   if(input.action==='schedule'?!canAssign:!canConfirm)return reply({error:'No permission for this action.'},403);
  }
  const matches=(await listGuestCases()).filter(row=>row.id===id);
  if(!id||matches.length!==1||!supportsReturn(matches[0]))return reply({error:'Refresh Guest Care to check this case.'},409);
  const row=matches[0];
  const options=canAssign&&input?.action!=='confirm'?await recipients():[];
  const result=input?null:await activeReturns([row]);
  const saved=input?await changeReturn(row,input,actor,options.find(p=>p.id===input.recipientId)):result?.watches.get(id);
  const panel:ReturnPanel={caseId:id,canAssign,canConfirm,recipients:saved?[]:options,token:returnToken(row,saved),
   summary:saved?returnSummary(saved,new Date()):null,sourceIssue:!!result?.sourceIssue};
  return reply(panel);
 }catch(e){
  if(e instanceof ReturnConflict)return reply({error:e.message},409);
  return reply({error:'Return follow-up unconfirmed. Refresh and check before retrying.'},503);
 }
}
export const GET=withHumanAttribution(handle);
export const POST=withHumanAttribution(handle);
