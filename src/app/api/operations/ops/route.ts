import {attendanceRow} from '@/domain/ops-attendance';
import {isDeepStrictEqual} from 'node:util';
import {BUSINESS_PLAN_PROPERTY as property,canReadBusinessPlan} from '@/domain/business-plan';
import {operatingDateFor} from '@/domain/operating-day';
import {editChecklist,templateScope,type Edition,dailyScope,dailyView,markDaily,isDay,type DailyLog} from '@/domain/ops-day';
import {dayInMexico} from '@/domain/owner-interventions';
import {identifyManager,opsOwner,opsPeople,personal,updateVisit,VisitError,type Log} from '@/domain/ops-visits';
import {authorizeDataAccess} from '@/server/data-access';
import {getSharedDocumentsRaw,getSharedDocumentRaw,readSharedDocumentFields,saveSharedDocument} from '@/server/house-store';
import {storeEvidence,readEvidence} from '@/server/evidence-store';
import type {RosterPerson} from '@/domain/tools';

export const runtime='nodejs',dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store',Vary:'Cookie'};
const reply=(status:number,data:object={})=>Response.json(data,{status,headers});
const scope=(id:string)=>'ops-visits-v1:'+property+':'+id;
const ownerScope='owner-interventions-v1:'+property;
async function handle(request:Request,write:boolean){
 try{
  const access=await authorizeDataAccess(['OPERATIONS_VIEW']);
  if('response'in access)return access.response;
  const {user,profile}=access;
  if(!user.active||(process.env.CLOUDBEDS_PROPERTY_ID||property)!==property)return reply(403);
  const url=new URL(request.url),summary=url.searchParams.has('summary'),owner=user.role==='Owner';
  const attendance=url.searchParams.has('attendance');
  if(attendance&&(!summary||write||url.searchParams.has('day')||url.searchParams.has('photo')))return reply(403);
  if(write&&(summary||request.headers.get('origin')!==url.origin))return reply(403);
  let manager;
  if(owner){
   if(!canReadBusinessPlan(user,profile))return reply(403);
   const binding=(await readSharedDocumentFields(ownerScope,['ownerUserId','version','propertyId']))?.state as Record<string,unknown>|undefined;
   if(!binding||binding.version!==1||binding.propertyId!==property||!binding.ownerUserId)return reply(403);
   if(binding.ownerUserId===user.id)manager=opsOwner;
  }
  if(!manager){
   if(summary||(!owner&&user.role!=='General Manager'))return reply(403);
   const state=(await readSharedDocumentFields('tools',['people']))?.state as {people:RosterPerson[]};
   manager=identifyManager(state?.people??[],user.id,user.role);
   if(!manager)return reply(403);
  }
  if(!write&&url.searchParams.has('access'))return reply(200,{enabled:true});
  const now=new Date();
  if(url.searchParams.has('day')){
   const date=url.searchParams.get('day')||operatingDateFor(now);
   if(!isDay(date)||date>operatingDateFor(now))return reply(400);
   const key=dailyScope(property,date);
   const templateKey=templateScope(property);
   const [doc,template]=await Promise.all([getSharedDocumentRaw(key),getSharedDocumentRaw(templateKey)]);
   const stored=template?.state as {version:number;editions:Edition[]}|undefined;
   if(template&&(stored?.version!==1||!Array.isArray(stored.editions)))throw Error();
   const editions=stored?.editions??[];
   const log:DailyLog=doc?doc.state as DailyLog:{version:1,date,changes:[]};
   if(log.version!==1||log.date!==date||!Array.isArray(log.changes))throw Error();
   if(!write)return reply(200,dailyView(log,editions,now));
   if(!manager||request.headers.get('x-ops-user')!==user.id)return reply(403);
   if(request.headers.get('content-type')?.split(';')[0]!=='application/json')return reply(415);
   if(Number(request.headers.get('content-length'))>75000)return reply(413);
   const body=await request.json().catch(()=>null);
   if(!body||typeof body!=='object')return reply(400);
   if(body.kind==='edit'){
    const editedAt=new Date();
    if(date!==operatingDateFor(editedAt)||body.date!==date||body.edition!==editions.length)return reply(409);
    const previous=dailyView(log,editions,editedAt).groups;
    const edition=editChecklist(previous,body.groups,manager,user.id,editedAt);
    const next={version:1,editions:[...editions,edition]};
    const expected=template?.revision??0;
    const result=await saveSharedDocument(templateKey,next,expected,user.id);
    if(!result.ok)return reply(409);
    const confirmed=await getSharedDocumentRaw(templateKey);
    if(confirmed?.revision!==expected+1||!isDeepStrictEqual(confirmed.state,next))return reply(409);
    return reply(200,dailyView(log,next.editions,editedAt));
   }
   const next=markDaily(log,manager,user.id,body,new Date(),editions);
   const expected=doc?.revision??0;
   const result=await saveSharedDocument(key,next,expected,user.id);
   if(!result.ok)return reply(409);
   const confirmed=await getSharedDocumentRaw(key);
   if(confirmed?.revision!==expected+1||!isDeepStrictEqual(confirmed.state,next))return reply(409);
   return reply(200,dailyView(next,editions,now));
  }
  const readers=summary?opsPeople:[manager];
  const docs=await getSharedDocumentsRaw(readers.map(m=>scope(m.personId)));
  const logs=readers.map(({personId}):Log=>{
   const doc=docs.get(scope(personId));
   if(!doc)return {personId,version:1,visits:[]};
   const log=doc.state as Log;
   if(log.version!==1||log.personId!==personId||!Array.isArray(log.visits)||log.visits.some(v=>!v.id||!v.userId||v.personId!==personId||!Array.isArray(v.checks)))throw Error();
   return log;
  });
  const revision=(id:string)=>docs.get(scope(id))?.revision??0;
  if(!write&&url.searchParams.has('photo')){
   const visit=logs.flatMap(l=>l.visits).find(v=>v.id===url.searchParams.get('photo'));
   const path=visit?.checks[Number(url.searchParams.get('index'))]?.photo;
   if(!visit||(!summary&&(visit.personId!==manager.personId||visit.userId!==user.id))||!path)return reply(404);
   const file=await readEvidence(path);
   return new Response(new Uint8Array(file.bytes),{headers:{...headers,'Content-Type':'image/jpeg','X-Content-Type-Options':'nosniff'}});
  }
  if(summary){
   const visits=logs.flatMap(l=>l.visits);
   return reply(200,{today:dayInMexico(now),visits:attendance?visits.map(attendanceRow):visits});
  }
  const me=manager;
  if(!write)return reply(200,personal(logs,me,user.id,revision(me.personId),now));
  const content=request.headers.get('content-type')?.split(';')[0];
  const photo=content==='image/jpeg';
  if(!photo&&content!=='application/json')return reply(415);
  if(Number(request.headers.get('content-length'))>(photo?3200000:75000))return reply(413);
  const body:Record<string,unknown>=photo?{kind:'photo',visit:url.searchParams.get('visit'),revision:Number(url.searchParams.get('revision')),index:Number(url.searchParams.get('index'))}:await request.json().catch(()=>null);
  if(!body||typeof body!=='object'||body.actor!==undefined&&body.actor!==user.id)return reply(400);
  if(request.headers.get('x-ops-user')!==user.id)return reply(403);
  const log=logs.find(l=>l.personId===me.personId);
  if(!log||body.revision!==revision(me.personId))return reply(409);
  const version=revision(log.personId);
  let next:Log;
  if(photo){
   const visit=log.visits.find(v=>v.id===body.visit&&!v.end&&v.userId===user.id);
   const index=Number(body.index);
   if(!visit||!Number.isInteger(index)||!visit.checks[index]||visit.checks[index].photo)return reply(409);
   const raw=Buffer.from(await request.arrayBuffer());
   if(raw.length>3200000||raw[0]!==255||raw[1]!==216)return reply(400);
   const sharp=(await import('sharp')).default;
   const jpg=await sharp(raw,{limitInputPixels:16000000}).rotate().resize({width:1400,height:1400,fit:'inside',withoutEnlargement:true}).jpeg({quality:82}).toBuffer();
   const saved=await storeEvidence({date:dayInMexico(now),workId:'ops-'+visit.id,name:'walkthrough.jpg',contentType:'image/jpeg',bytes:new Uint8Array(jpg).buffer,uploadedBy:user.displayName});
   const path=saved.path;
   if(!path)throw Error();
   next={...log,visits:log.visits.map(v=>v===visit?{...v,checks:v.checks.map((c,i)=>i===index?{...c,photo:path}:c)}:v)};
  }else next=updateVisit(log,me,user.id,body,now);
  const key=scope(log.personId);
  const saved=await saveSharedDocument(key,next,version,user.id);
  if(!saved.ok)return reply(409);
  const check=await getSharedDocumentRaw(key);
  if(check?.revision!==version+1||!isDeepStrictEqual(check.state,next))return reply(409);
  return reply(200,personal([next],me,user.id,version+1,now));
 }catch(e){return e instanceof VisitError?reply(400,{error:e.message}):reply(503)}
}
export function GET(request:Request){return handle(request,false)}
export function POST(request:Request){return handle(request,true)}
