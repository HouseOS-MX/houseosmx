import {createHash} from "node:crypto";
import {withHumanAttribution} from '@/server/human-attribution-context';
import {canReadStaffPhotoForDisplay,privatePhotoHeaders,requireStaffPhotoOwner,requireStaffPhotoUpload,staffAccess,staffError,staffPerson,staffTools,STAFF_PROPERTY_ID,StaffIdentityError} from '@/server/staff-identity-access';
import {normalizeStaffPhoto,readStaffPhoto} from '@/server/staff-photo-storage';
import {changeStaffPhoto} from '@/server/staff-photo-service';
import {readStaffPhotoRoster} from '@/server/staff-photo-roster';
import {photoVersion,STAFF_PHOTO_MAX_BYTES,type StaffIdentitySurface} from '@/domain/staff-identity';
export const runtime='nodejs';export const dynamic='force-dynamic';
type Context={params:Promise<{personId:string}>};
export async function GET(request:Request,{params}:Context){try{
 const access=await staffAccess(),doc=await readStaffPhotoRoster(),person=staffPerson(doc.state,(await params).personId),url=new URL(request.url),surface=url.searchParams.get('surface') as StaffIdentitySurface;
 if(!await canReadStaffPhotoForDisplay(doc.state,access.profile,access.user,person,surface,url.searchParams.get('context')||undefined))throw new StaffIdentityError('Staff photo is outside this authorized identity surface.',403);
 const version=photoVersion(person.photo);
 const submittedId=url.searchParams.get('submission');
 const saved=submittedId&&person.photoAudit?.find(entry=>entry.actorUserId===access.user.id&&entry.submission?.id===submittedId);
 const receipt=saved&&saved.submission?{revision:saved.revision,version:saved.submission.version}:null;
 if(url.searchParams.get('metadata')==='1')return Response.json({revision:doc.revision,version,hasPhoto:Boolean(version),...(receipt?{receipt}:{}),cleanupPending:doc.state.staffPhotoJobs?.some(row=>row.personId===person.id)||false,uploadPending:doc.state.staffPhotoJobs?.some(row=>row.personId===person.id&&row.phase==='UPLOAD')||false},{headers:privatePhotoHeaders});
 if(!version)throw new StaffIdentityError('No staff photo.',404);
 const bytes=await readStaffPhoto(STAFF_PROPERTY_ID,person.id,version);
 // Revalidate after the Storage read: removal/revocation cannot return a stale private image.
 const latestAccess=await staffAccess(),latest=await readStaffPhotoRoster(),current=staffPerson(latest.state,person.id);
 if(latestAccess.user.id!==access.user.id||current.photo!==person.photo||!await canReadStaffPhotoForDisplay(latest.state,latestAccess.profile,latestAccess.user,current,surface,url.searchParams.get('context')||undefined))throw new StaffIdentityError('Photo access changed. Refresh.',403);
 return new Response(Buffer.from(bytes),{headers:{...privatePhotoHeaders,'content-type':'image/webp','content-disposition':'inline'}});
 }catch(error){return staffError(error);}}
async function boundedForm(request:Request){
 const limit=STAFF_PHOTO_MAX_BYTES+64*1024,reader=request.body?.getReader();if(!reader)throw new StaffIdentityError('Choose a photo.');
 const parts:Uint8Array[]=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw new StaffIdentityError('Choose an image no larger than 2 MiB.',413);}parts.push(value);}
 return new Response(Buffer.concat(parts),{headers:{'content-type':request.headers.get('content-type')||''}}).formData();
}
async function post(request:Request,{params}:Context){try{
 const access=await staffAccess();const id=(await params).personId,form=await boundedForm(request),submissionId=form.get('submission'),file=form.get('photo'),revision=Number(form.get('expectedRevision')),surface=form.get('surface')??'PEOPLE',context=form.get('context')??undefined;
 if(form.getAll('submission').length>1||submissionId!==null&&(typeof submissionId!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(submissionId))||[...form.keys()].some(key=>!['photo','expectedRevision','surface','context','submission'].includes(key))||!(file instanceof File)||form.getAll('photo').length!==1||form.getAll('expectedRevision').length!==1||form.getAll('surface').length>1||form.getAll('context').length>1||typeof surface!=='string'||!['PEOPLE','SCHEDULE','COVERAGE'].includes(surface)||context!==undefined&&typeof context!=='string'||!Number.isSafeInteger(revision)||revision<0)throw new StaffIdentityError('A photo, canonical revision and authorized identity surface are required.');
 // Resolve Person and revision before image processing or any storage operation.
 const doc=await staffTools(true),person=staffPerson(doc.state,id);
 requireStaffPhotoUpload(access,doc.state,person,surface as StaffIdentitySurface,context);
 const existing=submissionId&&person.photoAudit?.find(entry=>entry.actorUserId===access.user.id&&entry.submission?.id===submissionId);
 if(doc.revision!==revision&&!existing)throw new StaffIdentityError('People changed. Refresh before saving.',409);
 const contents=new Uint8Array(await file.arrayBuffer());
 const submission=typeof submissionId==='string'?{id:submissionId,proof:createHash('sha256').update(submissionId).update(contents).digest('hex')}:undefined;
 if(existing&&existing.submission){
  if(existing.submission.proof!==submission?.proof)throw new StaffIdentityError('The earlier photo submission contained a different image.',409);
  return Response.json({ok:true,revision:existing.revision,version:existing.submission.version},{headers:privatePhotoHeaders});
 }
 if(doc.state.staffPhotoJobs?.some(job=>job.personId===id&&job.phase==='UPLOAD'))throw new StaffIdentityError('A previous photo upload is pending recovery. The saved photo is preserved; refresh before retrying.',409);
 const bytes=await normalizeStaffPhoto(contents,file.type).catch(error=>{throw new StaffIdentityError(error instanceof Error?error.message:'Photo could not be decoded.');});
 return Response.json(await changeStaffPhoto(access,id,revision,bytes,surface as StaffIdentitySurface,context,submission),{headers:privatePhotoHeaders});
 }catch(error){return staffError(error);}}
async function remove(request:Request,{params}:Context){try{
 const access=await staffAccess();requireStaffPhotoOwner(access);
 throw new StaffIdentityError('Photo removal is disabled during the upload-only pilot.',403);
 }catch(error){return staffError(error);}}
export const POST=withHumanAttribution(post);export const DELETE=withHumanAttribution(remove);
