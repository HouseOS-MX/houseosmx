import {isDeepStrictEqual} from 'node:util';
import {createHash,randomUUID} from 'node:crypto';
import {hasPermission} from '@/config/access/permissions';
import {latestPublished,programName,uploadLimit} from '@/domain/training-library';
import {inspectMaterial,TrainingInputError} from '@/server/training-material';
import {evidenceLimit,type EmployeeFile,employeeScope,employeeFields,coursesFor,emptyFields,type Employee,type EmployeeFields,type DirectoryData} from '@/domain/employees';
import {defaultOptions,parseOptions,parseNote,volunteerProperty,VolunteerError,type ProfileOptions,type DisciplineRecord} from '@/domain/volunteers';
import {dayInMexico} from '@/domain/owner-interventions';
import {photoReference,photoVersion,validStaffIdentifier} from '@/domain/staff-identity';
import type {RosterPerson,ToolsState} from '@/domain/tools';
import {authorizeDataAccess} from '@/server/data-access';
import {commitProfileDirectory,getSharedDocumentRaw,readSharedDocumentFields,volunteerRoster} from '@/server/house-store';
import {employeeLevel,identifyViewer,mayReadEmployee} from '@/server/employee-access';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {normalizeStaffPhoto,uploadStaffPhoto,readStaffPhoto} from '@/server/staff-photo-storage';
import {volunteerOrigin} from '@/server/volunteer-origin';

export const runtime='nodejs',dynamic='force-dynamic';
const headers={'cache-control':'private, no-store',vary:'Cookie','x-content-type-options':'nosniff'};
const reply=(body:object,status=200)=>Response.json(body,{status,headers});
type Entry={
 id:string;fields:EmployeeFields;at:string;by:string;portrait?:string;document?:string;
 request:string;evidence?:{entryId:string;files:EmployeeFile[]};options?:ProfileOptions;note?:DisciplineRecord;active:boolean;
};
type Directory={version:1;entries:Entry[];options?:ProfileOptions};
const conflict=()=>new VolunteerError('This profile changed. Reload and review it before saving.',409);
const forbidden=()=>new VolunteerError('People access required for this profile.',403);
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
function json(value:FormDataEntryValue|null){
 try{return JSON.parse(String(value))}catch{throw new VolunteerError('Invalid profile data.')}
}
async function image(form:FormData,key:string){
 const file=form.get(key);
 if(!file)return;
 if(typeof file==='string'||!file.size||file.size>2097152)throw new VolunteerError('Use a JPG, PNG or WebP under 2 MB.');
 const result=await normalizeStaffPhoto(new Uint8Array(await file.arrayBuffer()),file.type,key==='passport').catch(()=>null);
 if(!result||result.length>2097152)throw new VolunteerError('Unable to read the image. Choose a smaller JPG, PNG or WebP.');
 return result;
}
async function handle(request:Request,write=false){
 try{
  const access=await authorizeDataAccess(['HOUSE_MANAGER_DAILY','HOUSE_OVERVIEW_VIEW']);
  if('response'in access)return access.response;
  const {user,profile}=access,url=new URL(request.url);
  if((process.env.CLOUDBEDS_PROPERTY_ID||volunteerProperty)!==volunteerProperty)throw forbidden();
  if(write&&(!volunteerOrigin(request)||!request.headers.get('content-type')?.startsWith('multipart/form-data;')))throw forbidden();
  const minimal=!write&&(url.searchParams.has('access')||url.searchParams.has('image')||url.searchParams.has('file'));
  const [doc,saved]=await Promise.all([
   write?volunteerRoster():readSharedDocumentFields('tools',minimal?['people']:['people','trainingPrograms','trainingProgress']),
   !write&&url.searchParams.has('access')?null:getSharedDocumentRaw(employeeScope)
  ]);
  if(!doc)throw Error('Missing roster');
  const state=doc.state as ToolsState,people=state.people;
  const history:Directory=saved?saved.state as Directory:{version:1,entries:[]};
  if(!Array.isArray(people)||new Set(people.map(p=>p.id)).size!==people.length||history?.version!==1||!Array.isArray(history.entries))throw Error('Invalid directory');
  const latest=new Map(history.entries.map(e=>[e.id,e]));
  const viewer=identifyViewer(people,user,hasPermission(profile,'HOUSE_MANAGER_DAILY'));
  if(!viewer)throw forbidden();
  if(!write&&url.searchParams.has('access'))return reply({enabled:true});
  const lead=viewer.level==='Leadership';
  const visible=(p:RosterPerson)=>mayReadEmployee(viewer,p,latest.get(p.id));
  if(!write&&url.searchParams.has('file')){
   const p=people.find(row=>row.id===url.searchParams.get('id'));
   if(!p||!visible(p))return reply({},404);
   const id=url.searchParams.get('file');
   const file=history.entries.filter(e=>e.id===p.id).flatMap(e=>e.evidence?.files??[]).find(f=>f.id===id);
   if(!file)return reply({},404);
   const doc=await getSharedDocumentRaw(employeeScope+':file:'+file.id);
   const data=doc?.state as {id:string;bytes:string};
   if(data?.id!==p.id||!data.bytes)throw Error('Missing attachment');
   const bytes=Buffer.from(data.bytes,'base64');
   if(bytes.length!==file.size)throw Error('Incomplete attachment');
   return new Response(new Uint8Array(bytes),{headers:{...headers,'content-type':file.type,
    'content-security-policy':"default-src 'none'; sandbox",
    'content-disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.name).replaceAll('(', '%28').replaceAll(')','%29')}});
  }
  if(!write&&url.searchParams.has('image')){
   const p=people.find(row=>row.id===url.searchParams.get('id'));
   if(!p||!visible(p))return reply({},404);
   const document=latest.get(p.id)?.document,portrait=photoVersion(p.photo);
   let bytes:Uint8Array|undefined;
   if(url.searchParams.get('image')==='document'&&document){
    const file=await getSharedDocumentRaw(employeeScope+':image:'+document);
    const data=file?.state as {id:string;bytes:string};
    if(data?.id!==p.id||!data.bytes)throw Error('Missing document');
    bytes=new Uint8Array(Buffer.from(data.bytes,'base64'));
   }
   if(url.searchParams.get('image')==='portrait'&&portrait)bytes=new Uint8Array(await readStaffPhoto(volunteerProperty,p.id,portrait));
   return bytes?new Response(new Uint8Array(bytes),{headers:{...headers,'content-type':'image/webp'}}):reply({},404);
  }
  const today=dayInMexico(new Date()),options=history.options??defaultOptions;
  function display(p:RosterPerson):Employee{
   const last=latest.get(p.id),courses=coursesFor(state,p.id);
   const version=hash(JSON.stringify([p.id,p.name,p.active,p.photo,p.functions,p.primaryFunction,p.authUserId,p.staffType,last?.request,courses]));
   const fields=last?.fields??emptyFields(p);
   const files=new Map<string,EmployeeFile[]>();
   for(const e of history.entries)if(e.id===p.id&&e.evidence){
    const {entryId,files:added}=e.evidence;
    files.set(entryId,[...(files.get(entryId)??[]),...added]);
   }
   return {...fields,id:p.id,active:p.active,name:p.name,department:p.primaryFunction,version,
    lastSave:last?.request,level:employeeLevel(p),portrait:!!photoVersion(p.photo),document:!!last?.document,courses,
    expiries:fields.expiries.filter(e=>courses.some(c=>c.key===e.key&&c.status==='CERTIFIED')),
    discipline:history.entries.flatMap(e=>e.id===p.id&&e.note?[{...e.note,entryId:e.request,files:files.get(e.request)??[]}]:[])};
  }
  const managers=people.filter(p=>p.active&&p.staffType!=='VOLUNTEER'&&employeeLevel(p)!=='Employee');
  if(!write){
   const canAssign=hasPermission(profile,'TRAINING_ASSIGN');
   const programs=canAssign?state.trainingPrograms.filter(p=>latestPublished(state.trainingPrograms,p)&&p.modules.length)
    .map(p=>({id:p.id,name:programName(p),modules:p.modules.map(({id,title})=>({id,title}))})):[];
   const data:DirectoryData={programs,canAssign,canSetReportsTo:viewer.canSetReportsTo,revision:doc.revision,viewerId:viewer.actor.id,today,options,level:viewer.level,canCreate:lead&&hasPermission(profile,'USER_VIEW')&&hasPermission(profile,'USER_CREATE')&&hasPermission(profile,'USER_EDIT'),
    managers:managers.filter(p=>viewer.canSetReportsTo||p.id===viewer.actor.id||visible(p)).map(p=>({id:p.id,name:p.name,level:employeeLevel(p)})),
    people:people.filter(visible).map(display)};
   return reply(data);
  }
  if(Number(request.headers.get('content-length'))>4400000)throw new VolunteerError('Upload up to 4 MB of files and photos per save.',413);
  const form=await request.formData(),key=String(form.get('requestId')||''),id=String(form.get('id')||'');
  if(!/^[a-f0-9-]{36}$/.test(key)||!validStaffIdentifier(id))throw new VolunteerError('Invalid request.');
  const operation=hash(user.id+':'+key),p=people.find(person=>person.id===id);
  if(!p||!visible(p))throw forbidden();
  const before=display(p),last=latest.get(id);
  if(before.version!==form.get('version')||history.entries.some(e=>e.request===operation))throw conflict();
  const action=form.get('action');
  let nextOptions=options;
  if(form.has('options')){
   if(!lead)throw forbidden();
   const update=json(form.get('options'));
   if(!isDeepStrictEqual(parseOptions(update?.base),options))throw conflict();
   nextOptions=parseOptions(update?.next);
  }
  const input=json(form.get('profile'));
  const fields=employeeFields(input,today,nextOptions,before,before.courses);
  const note=form.has('note')?parseNote(json(form.get('note')),today):undefined;
  if(!lead&&(action!==null||note?.stage==='Dismissal'))throw forbidden();
  if(fields.reportsTo!==before.reportsTo&&!viewer.canSetReportsTo)throw forbidden();
  if(input.active!==p.active||action!==null&&(action!==(p.active?'retire':'restore')||note||nextOptions!==options||form.has('portrait')||form.has('passport')))
   throw new VolunteerError('Save profile changes separately from retirement.');
  if(action&&p.id===viewer.actor.id)throw new VolunteerError('Another director must update your status.');
  if(fields.name!==p.name&&people.some(other=>other.id!==id&&other.name.trim().toLowerCase()===fields.name.toLowerCase()))
   throw new VolunteerError('Another profile already has this name. Include a surname.',409);
  if(input.level!==before.level)throw forbidden();
  if(action&&Object.keys(fields).some(k=>!isDeepStrictEqual(fields[k as keyof EmployeeFields],before[k as keyof EmployeeFields])))throw new VolunteerError('Save profile changes separately from retirement.');
  if(fields.reportsTo!==before.reportsTo&&fields.reportsTo){
   const manager=managers.find(m=>m.id===fields.reportsTo);
   if(!manager)throw new VolunteerError('Choose an active manager.');
   const seen=new Set([id]);
   let cursor:string|undefined=manager.id;
   while(cursor){
    if(seen.has(cursor))throw new VolunteerError('Choose a manager outside this reporting loop.');
    seen.add(cursor);cursor=latest.get(cursor)?.fields.reportsTo;
   }
  }
  if(action==='retire'&&people.some(other=>other.active&&latest.get(other.id)?.fields.reportsTo===id))
   throw new VolunteerError('Reassign active direct reports first.');
  if(fields.reportsTo&&fields.reportsTo!==before.reportsTo){
   const parent=managers.find(m=>m.id===fields.reportsTo);
   if(!parent||employeeLevel(parent)==='House Manager'&&input.level!=='Employee')
    throw new VolunteerError('Only employees can report to a House Manager.');
  }
  const files=form.getAll('evidence');
  const target=form.get('entryId');
  const existing=before.discipline.find(row=>row.entryId===target);
  if(files.length>evidenceLimit)throw new VolunteerError('Attach up to '+evidenceLimit+' files per save.');
  if(files.length&&(action||(!note&&!existing)||(note&&target!==null))||!files.length&&target!==null)
   throw new VolunteerError('Choose a disciplinary entry for these files.');
  if(files.length&&existing?.stage==='Dismissal'&&!lead)throw forbidden();
  if(files.length&&[...files,form.get('passport'),form.get('portrait')].reduce<number>((n,f)=>n+(f&&typeof f!=='string'?f.size:0),0)>uploadLimit)
   throw new VolunteerError('Upload up to 4 MB of files and photos per save.',413);
  const attachments=await Promise.all(files.map(file=>{
   if(typeof file==='string')throw new VolunteerError('Choose a file.');
   return inspectMaterial(file);
  }));
  const portrait=await image(form,'portrait'),document=await image(form,'passport');
  const person:RosterPerson={...p,name:fields.name,active:action?!p.active:p.active,primaryFunction:fields.department,
   functions:fields.department===p.primaryFunction?p.functions:[...new Set([fields.department,...p.functions])]};
  const at=new Date().toISOString();
  if(portrait){
   person.photo=photoReference(await uploadStaffPhoto(volunteerProperty,id,portrait));
   person.photoAudit=[...(p.photoAudit||[]),{action:p.photo?'REPLACE':'UPLOAD',actorUserId:user.id,at,revision:doc.revision+1}];
  }
  const entry:Entry={id,fields,active:person.active,at,by:user.id,portrait:person.photo,
   document:document?randomUUID():last?.document,request:operation};
  if(nextOptions!==options)entry.options=nextOptions;
  if(attachments.length)entry.evidence={entryId:existing?.entryId??operation,
   files:attachments.map(({material})=>({...material,at,by:user.displayName}))};
  if(note)entry.note={...note,at,by:user.displayName};
  const next={...state,people:people.map(row=>row.id===id?person:row)};
  const result=await commitProfileDirectory(doc,next,employeeScope,saved?.revision||0,{...history,options:nextOptions,entries:[...history.entries,entry]},
   document&&entry.document?{version:entry.document,id,bytes:document.toString('base64')}:undefined,
   attachments.map(({material,bytes})=>({id,version:material.id,bytes:bytes.toString('base64')})));
  if(!result.ok)throw conflict();
  return reply({ok:true,id,request:operation});
 }catch(e){
  if(e instanceof TrainingInputError)return reply({error:e.message},400);
  if(e instanceof VolunteerError)return reply({error:e.message},e.status);
  return reply({error:write?'Save unconfirmed. Refresh and check before retrying.':'People unavailable. Try again.'},503);
 }
}
export function GET(request:Request){return handle(request)}
export const POST=withHumanAttribution((request:Request)=>handle(request,true));
