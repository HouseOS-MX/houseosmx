import {answer,configScope,enabledAt,failure,localPost,manager,roster,unavailable} from '@/server/time-clock';
import {hasPermission} from '@/config/access/permissions';
import {reserveClockCode,resetUserPin,saveSharedDocument,updateUserProfile} from '@/server/house-store';
import {appendAuditLedger} from '@/server/audit-ledger';
import {withHumanAttribution} from '@/server/human-attribution-context';
export const runtime='nodejs';
async function admin(){
 const actor=await manager();
 if(!actor||!hasPermission(actor.profile,'USER_VIEW'))return null;
 const edit=actor.user.role==='Owner'&&hasPermission(actor.profile,'USER_CREATE')&&hasPermission(actor.profile,'USER_PIN_RESET');
 return {user:actor.user,edit};
}
export async function GET(){
 try{
  const actor=await admin();
  if(!actor)return failure('User administration access required.',403);
  const {device,people}=await roster();
  return answer({people,edit:actor.edit,device:actor.edit&&device?{active:device.active,code:device.userCode}:null});
 }catch{return unavailable();}
}
async function save(req:Request){
 try{
  const actor=await admin();
  if(!localPost(req)||!actor?.edit)return failure('Owner access required.',403);
  const input=await req.json().catch(()=>null);
  if(!input)return failure('Invalid request.');
  const source=await roster();
  if(input.action==='assign'){
   const person=source.people.find(p=>p.id===input.personId&&p.kind==='Unassigned');
   if(!person)return failure('Recheck the staff profile before assigning a code.',409);
   const record=await reserveClockCode(person.id);
   await appendAuditLedger({actor:actor.user.displayName,action:'CLOCK_CODE_ASSIGNED',scope:configScope,target:person.id,changedKeys:['clockCode'],source:'HOUSE_OS',beforeRevision:null,afterRevision:null});
   if(!(await roster()).people.some(p=>p.id===person.id&&p.code===record.userCode))return failure('Code reserved. Refresh and verify the profile.',409);
   return answer({ok:true});
  }
  if(input.action!=='pin'||typeof input.pin!=='string'||!/^\d{4}$/.test(input.pin))return failure('Use a four-digit device PIN.');
  const device=source.device??await reserveClockCode();
  if(!await enabledAt()){
   const saved=await saveSharedDocument(configScope,{enabledAt:new Date().toISOString()},0,actor.user.displayName);
   if(!saved.ok)return failure('Setup changed. Refresh and try again.',409);
  }
  await resetUserPin(device.id,input.pin);
  if(!device.active)await updateUserProfile(device.id,{active:true});
  await appendAuditLedger({actor:actor.user.displayName,action:'CLOCK_PIN_SET',scope:configScope,target:device.id,changedKeys:['pinChanged'],source:'HOUSE_OS',beforeRevision:null,afterRevision:null});
  return answer({ok:true});
 }catch{return failure('Save unconfirmed. Refresh and check the profile before trying again.',503);}
}
export const POST=withHumanAttribution(save);
