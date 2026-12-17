import {hasPermission} from '@/config/access/permissions';
import {authorizeDataAccess} from '@/server/data-access';
import {getSharedDocumentRaw,saveSharedDocument} from '@/server/house-store';

export const dynamic='force-dynamic';
// The original route and document remain the default for open Front Desk tabs.
const scopes={desk:'front-desk-announcement-v1',bar:'bar-announcement-v1',owner:'owner-announcement-v1'};
function channelOf(request:Request){
  const key=new URL(request.url).searchParams.get('channel')??'desk';
  return key==='desk'||key==='bar'||key==='owner'||key==='all'?key:null;
}
const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store',Vary:'Cookie'}});
async function current(scope:string){
  const doc=await getSharedDocumentRaw(scope);
  if(!doc)return {text:'',revision:0};
  const state=doc.state as {text?:unknown}|null;
  if(typeof state?.text!=='string')throw Error('Unreadable announcement');
  return {text:state.text,revision:doc.revision};
}

export async function GET(request:Request){
  const auth=await authorizeDataAccess(['FRONT_DESK_VIEW','HOUSE_OVERVIEW_VIEW','HANDOVER_VIEW']);
  if('response' in auth)return auth.response;
  const channel=channelOf(request);
  if(!channel)return json({error:'Unknown announcement.'},400);
  try{
    if(channel!=='all')return json(await current(scopes[channel]));
    const [desk,bar,owner]=await Promise.all([current(scopes.desk),current(scopes.bar),current(scopes.owner)]);
    return json({desk,bar,owner});
  }
  catch{return json({error:'Announcement unavailable.'},503);}
}

export async function PUT(request:Request){
  const auth=await authorizeDataAccess(['HANDOVER_VIEW']);
  if('response' in auth)return auth.response;
  // Match the existing Messages publishing permission.
  if(!hasPermission(auth.profile,'HANDOVER_EDIT_OWN'))return json({error:'Publishing permission required.'},403);
  const channel=channelOf(request);
  if(!channel||channel==='all')return json({error:'Choose a single announcement.'},400);
  const scope=scopes[channel];
  const body=await request.json().catch(()=>null);
  if(typeof body?.text!=='string'||body.text.length>240||!Number.isSafeInteger(body.revision)||body.revision<0)
    return json({error:'Use up to 240 characters and reload the saved announcement.'},400);
  const text=body.text.replace(/\s+/gu,' ').trim();
  try{
    const saved=await current(scope);
    if(saved.text===text)return json(saved);
    if(saved.revision!==body.revision)return json({error:'The announcement changed. Review the current message before publishing.'},409);
    const result=await saveSharedDocument(scope,{text},saved.revision,auth.user.displayName);
    if(result.ok)return json({text,revision:result.document.revision});
    const latest=await current(scope);
    return latest.text===text?json(latest):json({error:'The announcement changed. Review the current message before publishing.'},409);
  }catch{return json({error:'Save unconfirmed. Reopen Messages to check the published announcement.'},503);}
}
