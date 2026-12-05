import {hasPermission} from '@/config/access/permissions';
import {authorizeDataAccess} from '@/server/data-access';
import {getSharedDocumentRaw,saveSharedDocument} from '@/server/house-store';

export const dynamic='force-dynamic';
const scope='front-desk-announcement-v1';
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store',Vary:'Cookie'}});
async function current(){
  const doc=await getSharedDocumentRaw(scope);
  if(!doc)return {text:'',revision:0};
  const state=doc.state as {text?:unknown}|null;
  if(typeof state?.text!=='string')throw Error('Unreadable announcement');
  return {text:state.text,revision:doc.revision};
}

export async function GET(){
  const auth=await authorizeDataAccess(['FRONT_DESK_VIEW','HOUSE_OVERVIEW_VIEW','HANDOVER_VIEW']);
  if('response' in auth)return auth.response;
  try{return json(await current());}
  catch{return json({error:'Announcement unavailable.'},503);}
}

export async function PUT(request:Request){
  const auth=await authorizeDataAccess(['HANDOVER_VIEW']);
  if('response' in auth)return auth.response;
  // Match the existing Messages publishing permission.
  if(!hasPermission(auth.profile,'HANDOVER_EDIT_OWN'))return json({error:'Publishing permission required.'},403);
  const body=await request.json().catch(()=>null);
  if(typeof body?.text!=='string'||body.text.length>240||!Number.isSafeInteger(body.revision)||body.revision<0)
    return json({error:'Use up to 240 characters and reload the saved announcement.'},400);
  const text=body.text.replace(/\s+/gu,' ').trim();
  try{
    const saved=await current();
    if(saved.text===text)return json(saved);
    if(saved.revision!==body.revision)return json({error:'The announcement changed. Review the current message before publishing.'},409);
    const result=await saveSharedDocument(scope,{text},saved.revision,auth.user.displayName);
    if(result.ok)return json({text,revision:result.document.revision});
    const latest=await current();
    return latest.text===text?json(latest):json({error:'The announcement changed. Review the current message before publishing.'},409);
  }catch{return json({error:'Save unconfirmed. Reopen Messages to check the published announcement.'},503);}
}
