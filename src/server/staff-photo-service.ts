import {randomUUID} from 'node:crypto';
import {saveSharedDocument} from '@/server/house-store';
import {photoReference,photoVersion,STAFF_PHOTO_UPLOAD_ONLY,type StaffPhotoJob,type StaffIdentitySurface} from '@/domain/staff-identity';
import type {ToolsState} from '@/domain/tools';
import {uploadStaffPhoto,removeStaffPhoto} from './staff-photo-storage';
import {STAFF_PROPERTY_ID,StaffIdentityError,staffPerson,staffTools,recheckStaffPhotoUpload,requireStaffPhotoUpload,type staffAccess} from './staff-identity-access';
type Access=Awaited<ReturnType<typeof staffAccess>>;
type Document=Awaited<ReturnType<typeof staffTools>>;
const jobs=(doc:Document)=>doc.state.staffPhotoJobs||[];
function expectRevision(doc:Document,revision:number){if(!Number.isSafeInteger(revision)||revision<0)throw new StaffIdentityError('A canonical revision is required.');if(doc.revision!==revision)throw new StaffIdentityError('People changed on another device. Refresh before saving.',409);}
async function save(doc:Document,next:ToolsState,actor:string){const result=await saveSharedDocument('tools',next,doc.revision,actor);if(!result.ok)throw new StaffIdentityError('People changed on another device. Refresh before saving.',409);return {...result.document,state:result.document.state as ToolsState};}

/** Claim cleanup with CAS before deleting. Finalization cannot race the claim. */
export async function cleanStaffPhotoJob(id:string,actor:string,ownedFailure=false){
 if(STAFF_PHOTO_UPLOAD_ONLY)return false; // Preserve backlog; no pilot Storage deletes.
 try{
  let doc=await staffTools(),job=jobs(doc).find(row=>row.id===id);if(!job)return true;
  if(job.propertyId!==STAFF_PROPERTY_ID)return false;
  if(job.phase==='UPLOAD'&&!ownedFailure&&Date.now()-Date.parse(job.createdAt)<60*60*1000)return false;
  // A current reference is never deleted, even if a damaged intent survives.
  if(photoVersion(doc.state.people.find(p=>p.id===job!.personId)?.photo)===job.id)return false;
  if(job.phase!=='CLEANUP'){doc=await save(doc,{...doc.state,staffPhotoJobs:jobs(doc).map(row=>row.id===id?{...row,phase:'CLEANUP'}:row)},actor);job=jobs(doc).find(row=>row.id===id)!;}
  await removeStaffPhoto(job.propertyId,job.personId,job.id);
  for(let attempt=0;attempt<3;attempt++){doc=await staffTools();if(!jobs(doc).some(row=>row.id===id))return true;try{await save(doc,{...doc.state,staffPhotoJobs:jobs(doc).filter(row=>row.id!==id)},actor);return true;}catch(error){if(!(error instanceof StaffIdentityError)||error.status!==409)throw error;}}
 }catch{/* The durable intent remains; the caller must disclose cleanupPending. */}
 return false;
}

export async function changeStaffPhoto(access:Access,personId:string,revision:number,bytes?:Uint8Array,surface:StaffIdentitySurface='PEOPLE',context?:string,submission?:{id:string;proof:string}){
 if(!bytes)throw new StaffIdentityError('Photo removal is disabled during the upload-only pilot.',403);
 let doc=await staffTools();expectRevision(doc,revision);const person=staffPerson(doc.state,personId),previous=photoVersion(person.photo),version=bytes?randomUUID():undefined,now=new Date().toISOString();
 requireStaffPhotoUpload(access,doc.state,person,surface,context);
 if(jobs(doc).some(job=>job.personId===personId&&job.phase==='UPLOAD'))throw new StaffIdentityError('A previous photo attempt is pending recovery. Upload is blocked; existing Person data is preserved.',409);
 if(!bytes&&!person.photo){await cleanPersonJobs(personId,access.user.displayName);const fresh=await staffTools();return {ok:true,revision:fresh.revision,hasPhoto:false,cleanupPending:jobs(fresh).some(row=>row.personId===personId)};}
 if(version){
  await recheckStaffPhotoUpload(access,personId,surface,context);
  // Record an intent BEFORE upload, so even a process interruption cannot leave an untracked object.
  const job:StaffPhotoJob={id:version,propertyId:STAFF_PROPERTY_ID,personId,phase:'UPLOAD',createdAt:now,actorUserId:access.user.id};
  doc=await save(doc,{...doc.state,staffPhotoJobs:[...jobs(doc),job]},access.user.displayName);
 }
 let committed=false;
 try{
  if(version&&bytes)await uploadStaffPhoto(STAFF_PROPERTY_ID,personId,bytes,version);
  await recheckStaffPhotoUpload(access,personId,surface,context);
  const pending=jobs(doc).filter(row=>row.id!==version);
  if(previous)pending.push({id:previous,propertyId:STAFF_PROPERTY_ID,personId,phase:'CLEANUP',createdAt:now,actorUserId:access.user.id});
  await save(doc,{...doc.state,staffPhotoJobs:pending,people:doc.state.people.map(row=>row.id===personId?{...row,photo:version?photoReference(version):undefined,photoAudit:[...(row.photoAudit||[]),{action:bytes?(person.photo?'REPLACE':'UPLOAD'):'REMOVE',actorUserId:access.user.id,at:now,revision:doc.revision+1,...(submission&&version?{submission:{...submission,version}}:{})}]}:row)},access.user.displayName);
  committed=true;
  // Retain previous private versions and their intents; replacement does not
  // authorize Storage deletion or discard any existing recovery/history jobs.
  const fresh=await staffTools(true);
  if(photoVersion(fresh.state.people.find(row=>row.id===personId)?.photo)!==version)throw new StaffIdentityError('The saved photo changed again before confirmation. Refresh before retrying.',409);
  return {ok:true,revision:fresh.revision,version,hasPhoto:true,cleanupPending:jobs(fresh).some(row=>row.personId===personId),uploadPending:jobs(fresh).some(row=>row.personId===personId&&row.phase==='UPLOAD')};
 }catch(error){
  if(committed)throw new StaffIdentityError('The photo change was persisted, but fresh verification is unavailable. Refresh before retrying.',503);
  if(version){const cleaned=await cleanStaffPhotoJob(version,access.user.displayName,true);if(!cleaned)throw new StaffIdentityError(error instanceof StaffIdentityError&&error.status===409?`${error.message} Photo was not saved; existing photo data is preserved. Private-file recovery is pending.`:'Photo was not saved. Existing photo data is preserved; private-file recovery is pending. Refresh before retrying.',error instanceof StaffIdentityError&&error.status===409?409:503);}
  throw error;
 }
}
async function cleanPersonJobs(_personId:string,actor:string){const doc=await staffTools();for(const job of jobs(doc).filter(row=>row.propertyId===STAFF_PROPERTY_ID&&(row.phase==='CLEANUP'||Date.now()-Date.parse(row.createdAt)>=60*60*1000)).slice(0,10))await cleanStaffPhotoJob(job.id,actor);}
