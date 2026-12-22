import {volunteerCountries} from '@/domain/volunteer-countries';
import {defaultOptions,parseOptions,parseNote,type ProfileOptions,type DisciplineRecord} from '@/domain/volunteers';
import {volunteerOrigin} from '@/server/volunteer-origin';
import {createHash,randomUUID} from 'node:crypto';
import {blankVolunteer,parseVolunteer,volunteerEditor,volunteerProperty,volunteerScope,VolunteerError,type Volunteer,type VolunteerFields} from '@/domain/volunteers';
import {dayInMexico} from '@/domain/owner-interventions';
import {photoReference,photoVersion,validStaffIdentifier} from '@/domain/staff-identity';
import type {RosterPerson,ToolsState} from '@/domain/tools';
import {authorizeDataAccess} from '@/server/data-access';
import {commitVolunteer,getSharedDocumentRaw,readSharedDocumentFields,volunteerRoster} from '@/server/house-store';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {normalizeStaffPhoto,uploadStaffPhoto,readStaffPhoto} from '@/server/staff-photo-storage';

export const runtime='nodejs',dynamic='force-dynamic';
const headers={'cache-control':'private, no-store',vary:'Cookie','x-content-type-options':'nosniff'};
const reply=(body:object,status=200)=>Response.json(body,{status,headers});
type Entry={id:string;fields:VolunteerFields;at:string;by:string;portrait?:string;passport?:string;request:string;options?:ProfileOptions;note?:DisciplineRecord};
type Directory={version:1;entries:Entry[];enrolled?:string[];options?:ProfileOptions};
const conflict=()=>new VolunteerError('The profile changed elsewhere. Reload before saving.',409);
const forbidden=()=>new VolunteerError('Volunteer management access required.',403);
function roster(state:unknown){
 const list=(state as ToolsState)?.people;
 if(!Array.isArray(list)||new Set(list.map(p=>p.id)).size!==list.length)throw Error('Roster unavailable');
 return list;
}
function directory(state:unknown):Directory{
 const data=state as Directory;
 if(data?.version!==1||!Array.isArray(data.entries))throw Error('Directory unavailable');
 return data;
}
function readJson(value:FormDataEntryValue|null){
 try{return JSON.parse(String(value))}catch{throw new VolunteerError('Invalid profile data.')}
}
function display(p:RosterPerson,last?:Entry,discipline:DisciplineRecord[]=[]):Volunteer{
 const version=createHash('sha256').update(JSON.stringify([p.id,p.name,p.active,p.photo,p.functions,p.primaryFunction,last?.request])).digest('hex');
 return {...blankVolunteer(),...last?.fields,id:p.id,name:p.name,primaryFunction:p.primaryFunction,functions:p.functions,active:p.active,
  version,discipline,portrait:!!photoVersion(p.photo),passport:!!last?.passport};
}
async function image(form:FormData,key:string){
 const file=form.get(key);
 if(!file)return;
 if(typeof file==='string'||!file.size||file.size>2*1024*1024)throw new VolunteerError('Use a JPG, PNG or WebP under 2 MB.');
 try{
  const result=await normalizeStaffPhoto(new Uint8Array(await file.arrayBuffer()),file.type,key==='passport');
  if(result.length<=2*1024*1024)return result;
 }catch{}
 throw new VolunteerError('Unable to read the '+key+' image. Use a smaller JPG, PNG or WebP.');
}
async function handle(request:Request,write=false){
 try{
  const access=await authorizeDataAccess(['HOUSE_OVERVIEW_VIEW']);
  if('response'in access)return access.response;
  const {user}=access,url=new URL(request.url);
  if((process.env.CLOUDBEDS_PROPERTY_ID||volunteerProperty)!==volunteerProperty||!['Owner','General Manager','Operations Manager'].includes(user.role))throw forbidden();
  if(write&&(!volunteerOrigin(request)||!request.headers.get('content-type')?.startsWith('multipart/form-data;')))throw forbidden();
  const doc=write?await volunteerRoster():await readSharedDocumentFields('tools',['people']);
  if(!doc)throw Error('No tools');
  const people=roster(doc.state);
  if(!volunteerEditor(people,user))throw forbidden();
  if(!write&&url.searchParams.has('access'))return reply({enabled:true});
  const saved=await getSharedDocumentRaw(volunteerScope);
  const history:Directory=saved?directory(saved.state):{version:1,entries:[]};
  const latest=new Map(history.entries.map(e=>[e.id,e]));
  const records=new Map<string,DisciplineRecord[]>();
  for(const entry of history.entries){
   if(!entry.note)continue;
   const notes=records.get(entry.id)??[];
   notes.push(entry.note);records.set(entry.id,notes);
  }
  const options=history.options??defaultOptions;
  const volunteers=people.filter(p=>p.staffType==='VOLUNTEER'&&(p.active===true||latest.has(p.id)||history.enrolled?.includes(p.id)));
  const today=dayInMexico(new Date());
  if(!write){
   if(url.searchParams.has('image')){
    const p=volunteers.find(row=>row.id===url.searchParams.get('id'));
    if(!p)return reply({},404);
    const passport=latest.get(p.id)?.passport,portrait=photoVersion(p.photo);
    if(url.searchParams.get('image')==='passport'&&passport){
     const file=await getSharedDocumentRaw(volunteerScope+':image:'+passport);
     const data=file?.state as {id:string;bytes:string};
     if(data?.id!==p.id||!data.bytes)throw Error('Missing passport');
     return new Response(new Uint8Array(Buffer.from(data.bytes,'base64')),{headers:{...headers,'content-type':'image/webp'}});
    }
    if(url.searchParams.get('image')==='portrait'&&portrait){
     return new Response(new Uint8Array(await readStaffPhoto(volunteerProperty,p.id,portrait)),{headers:{...headers,'content-type':'image/webp'}});
    }
    return reply({},404);
   }
   return reply({today,options,volunteers:volunteers.map(p=>display(p,latest.get(p.id),records.get(p.id)))});
  }
  if(Number(request.headers.get('content-length'))>4400000)throw new VolunteerError('Images are too large.',413);
  const form=await request.formData(),key=String(form.get('requestId')||''),target=String(form.get('id')||'');
  if(!/^[a-f0-9-]{36}$/.test(key)||target&&!validStaffIdentifier(target))throw new VolunteerError('Invalid request.');
  const operation=createHash('sha256').update(user.id+':'+key).digest('hex');
  const id=target||'PERSON-'+operation.slice(0,32),old=people.find(p=>p.id===id),last=latest.get(id);
  if(old&&!volunteers.includes(old)||!!target!==!!old||old&&display(old,last).version!==form.get('version')||history.entries.some(e=>e.request===operation))throw conflict();
  const input=readJson(form.get('profile'));
  let nextOptions=options;
  if(form.has('options')){
   const update=readJson(form.get('options'));
   if(JSON.stringify(parseOptions(update?.base))!==JSON.stringify(options))throw conflict();
   nextOptions=parseOptions(update?.next);
  }
  const fields=parseVolunteer(input,today,nextOptions,last?.fields);
  if(fields.nationality&&fields.nationality!==last?.fields.nationality&&!volunteerCountries.includes(fields.nationality))
   throw new VolunteerError('Choose a country from the nationality list.');
  // Fit is advisory. Preserve the existing roster even if an old editor submits different functions.
  if(old){
   fields.primaryFunction=old.primaryFunction;
   fields.functions=old.functions;
  }
  const note=form.has('note')?parseNote(readJson(form.get('note')),today):undefined;
  if(form.has('action')&&(note||form.has('options')))throw new VolunteerError('Save profile changes separately.');

  if(!old&&!fields.active)throw new VolunteerError('New profiles must start active.');
  if(old&&old.active!==fields.active&&form.get('action')!==(fields.active?'restore':'retire'))throw new VolunteerError('Confirm this change to scheduling availability.');
  if(!old&&people.some(p=>p.name.trim().toLowerCase()===fields.name.toLowerCase()))throw new VolunteerError('That name is already in People. Check the existing profile or add a surname.',409);
  const portrait=await image(form,'portrait'),passport=await image(form,'passport');
  const person:RosterPerson={...(old||{id,phone:'',capabilities:[]}),name:fields.name,active:fields.active,staffType:'VOLUNTEER',primaryFunction:fields.primaryFunction,functions:fields.functions};
  const at=new Date().toISOString();
  if(portrait){
   const version=await uploadStaffPhoto(volunteerProperty,id,portrait);
   person.photo=photoReference(version);
   person.photoAudit=[...(old?.photoAudit||[]),{action:old?.photo?'REPLACE':'UPLOAD',actorUserId:user.id,at,revision:doc.revision+1}];
  }
  const passportId=passport?randomUUID():last?.passport;
  const entry:Entry={id,fields,at,by:user.id,portrait:person.photo,passport:passportId,request:operation};
  if(nextOptions!==options)entry.options=nextOptions;
  if(note)entry.note={...note,at,by:user.displayName};
  const next={...doc.state as ToolsState,people:old?people.map(p=>p.id===id?person:p):[...people,person]};
  const result=await commitVolunteer(doc,next,volunteerScope,saved?.revision||0,{...history,options:nextOptions,entries:[...history.entries,entry]},
   passport&&passportId?{version:passportId,id,bytes:passport.toString('base64')}:undefined);
  if(!result.ok)throw conflict();
  const notes=records.get(id)??[];
  if(entry.note)notes.push(entry.note);
  return reply({volunteer:display(person,entry,notes),today,options:nextOptions});
 }catch(e){
  if(e instanceof VolunteerError)return reply({error:e.message},e.status);
  return reply({error:write?'Save could not be confirmed. Refresh and check the profile before retrying.':'Volunteer information is unavailable. Try again.'},503);
 }
}
export function GET(request:Request){return handle(request)}
export const POST=withHumanAttribution((request:Request)=>handle(request,true));
