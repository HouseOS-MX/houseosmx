import {randomUUID} from 'node:crypto';
import {authorizeDataAccess} from '@/server/data-access';
import {currentHumanAttribution,withHumanAttribution} from '@/server/human-attribution-context';
import {commitBriefDocument,getSharedDocumentsRaw,getSharedDocumentRaw,readSharedDocumentFields} from '@/server/house-store';
import {appendOperationalEvent} from '@/server/binding-store';
import {contentKey,digest,directory,FileProblem,lookup,propertyId,readIndex,receiveDocument,verifyContents,type Entry} from '@/server/event-documents';
import {hasPermission} from '@/config/access/permissions';
import {isAssignedEventLead} from '@/domain/event-debrief-access';
import {briefingTeam,eventEnded,validDay} from '@/domain/event-board';
import {documentType,type BriefFile} from '@/domain/event-documents';
import type {ToolsState} from '@/domain/tools';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'cache-control':'private, no-store','x-content-type-options':'nosniff'};
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers});
const fail=(error:string,status:number)=>reply({ok:false,error},status);
const summary=({id,name,team,size,by,at,fromTemplate}:Entry):BriefFile=>({id,name,team,size,by,at,fromTemplate});

async function handle(request:Request,write=false){
 try{
  const access=await authorizeDataAccess(['EVENTS_VIEW','EVENT_EDIT','EVENT_CHECKLIST_EXECUTE']);
  if('response' in access)return access.response;
  if((process.env.CLOUDBEDS_PROPERTY_ID||propertyId)!==propertyId)return fail('Property unavailable.',403);
  const {user,profile}=access;
  const planner=hasPermission(profile,'EVENT_EDIT')&&hasPermission(profile,'EVENT_PUBLISH');
  const params=new URL(request.url).searchParams;
  const id=params.get('id')??undefined;
  const op=params.get('op')||'list';
  if(write&&request.headers.get('x-brief-action')!=='save')return fail('Invalid request.',403);
  if(write?!['upload','attach'].includes(op):!['list','download','share'].includes(op))return fail('Invalid file action.',400);
  if(id!==undefined&&(!id.trim()||id.length>350))return fail('Invalid event.',400);
  let canAttach=false,revision:number|undefined;
  if(id){
   const tools=await readSharedDocumentFields('tools',['calendarEvents','eventPlans','people']);
   const state=tools?.state as ToolsState;
   if(!tools||!Array.isArray(state?.calendarEvents)||!Array.isArray(state.eventPlans))return fail('Calendar unavailable.',503);
   const events=state.calendarEvents.filter(e=>e.id===id),plans=state.eventPlans.filter(p=>p.eventId===id);
   const event=events[0];
   if(events.length!==1||plans.length!==1||!validDay(event.date)||!['ACTIVITY','EVENT'].includes(event.type))return fail('Event briefing unavailable.',404);
   const lead=hasPermission(profile,'EVENT_CHECKLIST_EXECUTE')&&isAssignedEventLead(user,event,state.people||[]);
   if(!planner&&(!lead||event.status!=='PUBLISHED'||event.briefArchive||event.recurrenceArchived||plans[0].status!=='PUBLISHED'))
    return fail('Only the assigned event lead or planner can open documents.',403);
   if(params.get('date')!==event.date)return fail('Event date changed. Refresh Event Command.',409);
   revision=tools.revision;
   canAttach=event.status!=='ARCHIVED'&&!event.briefArchive&&!event.recurrenceArchived&&plans[0].status!=='ARCHIVED'&&!eventEnded(event);
  }else if(!planner)return fail('Event planner permission required.',403);

  const templates=directory(),files=id?directory(id):null;
  const docs=await getSharedDocumentsRaw(files?[templates,files]:[templates]);
  const library=readIndex(docs.get(templates));
  const folder=readIndex(files?docs.get(files):undefined,id);
  if(op==='list')return reply({ok:true,files:folder.rows.map(summary),templates:library.rows.map(summary),canAttach,canPublish:planner});
  const team=briefingTeam(params.get('team'));
  const kind=params.get('kind'),inLibrary=kind==='template';
  if(!team||(!inLibrary&&(kind!=='file'||!id)))return fail('Choose a valid team and destination.',400);
  const actor=await currentHumanAttribution();
  if(!actor||actor.actorUserId!==user.id)return fail('Sign in to access event documents.',403);
  const index=inLibrary?library:folder;
  const scope=inLibrary?templates:files!;
  const target=params.get('file')||'';
  const at=new Date().toISOString();
  const audit=(eventType:string,fileId:string)=>({
   id:randomUUID(),occurredAt:at,propertyId,eventType,entityId:id||'library',entityType:'EVENT_DOCUMENT',
   source:'HOUSE_OS',sourceRef:'brief-document:'+fileId,actor:actor.actorName,payload:{...actor,fileId,team,kind}
  } as const);

  if(!write){
   const item=lookup(index.rows,target,team);
   const bytes=verifyContents(item,await getSharedDocumentRaw(contentKey(item.id)));
   await appendOperationalEvent(audit(op==='share'?'BRIEF_SHARE_REQUESTED':'BRIEF_DOWNLOAD_REQUESTED',item.id));
   return new Response(new Uint8Array(bytes),{headers:{...headers,'content-type':documentType(item.name),
    'content-disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(item.name).replace(/['()]/g,ch=>'%'+ch.charCodeAt(0).toString(16)),
    'content-security-policy':"default-src 'none'; sandbox"}});
  }

  if(inLibrary?!planner||op==='attach':!canAttach)return fail('You cannot add files here.',403);
  let entry:Entry,content;
  if(op==='attach'){
   const template=lookup(library.rows,target,team);
   verifyContents(template,await getSharedDocumentRaw(contentKey(template.id)));
   entry={...template,by:actor.actorName,at,fromTemplate:true};
  }else{
   let name='';
   try{name=decodeURIComponent(request.headers.get('x-brief-name')||'').trim()}catch{return fail('Invalid filename.',400)}
   const bytes=await receiveDocument(request,name);
   entry={id:randomUUID(),name,team,size:bytes.length,digest:digest(bytes),by:actor.actorName,at};
   content={scope:contentKey(entry.id),state:{base64:bytes.toString('base64')},expectedRevision:0};
  }
  if(index.rows.some(f=>f.team===team&&f.digest===entry.digest))
   return fail('Already saved for this team. Refresh documents to see the file.',409);
  if(index.rows.length>=(inLibrary?160:60))return fail('Document limit reached. Contact management.',409);
  const owner=inLibrary?undefined:id;
  const result=await commitBriefDocument({scope,expectedRevision:index.revision,state:{eventId:owner??null,rows:[entry,...index.rows]}},content,revision,
    audit(op==='attach'?'BRIEF_ATTACH':'BRIEF_UPLOAD',entry.id));
  if(!result.ok)return fail('Event or files changed. Refresh before retrying.',409);
  const confirmed=readIndex((await getSharedDocumentRaw(scope))??undefined,owner);
  if(!confirmed.rows.some(f=>f.id===entry.id&&f.digest===entry.digest))throw Error('Missing document receipt.');
  return reply({ok:true,file:summary(entry)});
 }catch(error){
  if(error instanceof FileProblem)return fail(error.message,error.status);
  return fail('File status unconfirmed. Refresh documents before retrying.',503);
 }
}
export const GET=withHumanAttribution((request:Request)=>handle(request));
export const POST=withHumanAttribution((request:Request)=>handle(request,true));
