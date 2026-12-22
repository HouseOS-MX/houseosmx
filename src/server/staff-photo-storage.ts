import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {photoVersion,STAFF_PHOTO_MAX_BYTES,STAFF_PHOTO_MAX_PIXELS,STAFF_PHOTO_UPLOAD_ONLY,validStaffIdentifier} from '@/domain/staff-identity';

export const STAFF_PHOTO_BUCKET='houseos-staff-photos';
export function staffPhotoObjectKey(propertyId:string,personId:string,version:string){
 if(!validStaffIdentifier(propertyId)||!validStaffIdentifier(personId)||!photoVersion(`staff-photo:${version}`))throw new Error('Invalid staff photo identity.');
 return `staff-photos/${propertyId}/${personId}/${version}.webp`;
}
/** Reject animated containers even when a decoder can silently choose frame one. */
function animatedContainer(bytes:Buffer){
 if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))){
  for(let offset=8;offset+12<=bytes.length;){const size=bytes.readUInt32BE(offset);if(size>bytes.length-offset-12)throw new Error('Malformed PNG image.');if(bytes.toString('ascii',offset+4,offset+8)==='acTL')return true;offset+=size+12;}
 }
 if(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'){
  for(let offset=12;offset+8<=bytes.length;){const size=bytes.readUInt32LE(offset+4),kind=bytes.toString('ascii',offset,offset+4);if(size>bytes.length-offset-8)throw new Error('Malformed WebP image.');if(kind==='ANIM'||kind==='ANMF'||kind==='VP8X'&&Boolean(bytes[offset+8]&2))return true;offset+=8+size+(size%2);}
 }
 return false;
}
export async function normalizeStaffPhoto(bytes:Uint8Array,mime:string,document=false){
 if(!bytes.byteLength||bytes.byteLength>STAFF_PHOTO_MAX_BYTES)throw new Error('Choose an image no larger than 2 MiB.');
 const formats:Record<string,string>={'image/jpeg':'jpeg','image/png':'png','image/webp':'webp'};
 if(!formats[mime])throw new Error('Use a JPEG, PNG or WebP image.');
 try{
  const input=Buffer.from(bytes);if(animatedContainer(input))throw new Error('Animated images are not supported.');
  const image=sharp(input,{limitInputPixels:STAFF_PHOTO_MAX_PIXELS,failOn:'warning'}),meta=await image.metadata();
  if(meta.format!==formats[mime]||!meta.width||!meta.height||meta.width*meta.height>STAFF_PHOTO_MAX_PIXELS||(meta.pages||1)!==1)throw new Error('Image format, dimensions or animation is not supported.');
  // Sharp strips EXIF and other metadata unless explicitly retained.
  if(document)return await image.rotate().resize(1800,1800,{fit:'inside',withoutEnlargement:true}).webp({quality:88}).toBuffer();
  return await image.rotate().resize(256,256,{fit:'cover'}).webp({quality:82,effort:4}).toBuffer();
 }catch(error){throw new Error(error instanceof Error?`Photo rejected: ${error.message}`:'Photo could not be decoded.');}
}
function config(){
 const url=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||'').trim().replace(/\/$/,''),key=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||'').trim();
 if(!url||!key)throw new Error('Private staff photo storage is unavailable.');
 const headers:Record<string,string>={apikey:key};if(!key.startsWith('sb_secret_'))headers.Authorization=`Bearer ${key}`;
 return {url,headers};
}
async function storageRequest(path:string,init:RequestInit={}){const c=config();return fetch(`${c.url}/storage/v1/${path}`,{...init,cache:'no-store',signal:AbortSignal.timeout(15000),headers:{...c.headers,...init.headers}});}
const encodedKey=(propertyId:string,personId:string,version:string)=>staffPhotoObjectKey(propertyId,personId,version).split('/').map(encodeURIComponent).join('/');
/** The provisioned bucket is required. Runtime code never creates or changes it. */
export async function uploadStaffPhoto(propertyId:string,personId:string,bytes:Uint8Array,version:string=randomUUID()){
 const response=await storageRequest(`object/${STAFF_PHOTO_BUCKET}/${encodedKey(propertyId,personId,version)}`,{method:'POST',headers:{'content-type':'image/webp','x-upsert':'false'},body:Buffer.from(bytes)});
 if(!response.ok)throw new Error(`Private photo upload failed (${response.status}).`);return version;
}
export async function readStaffPhoto(propertyId:string,personId:string,version:string){
 const response=await storageRequest(`object/authenticated/${STAFF_PHOTO_BUCKET}/${encodedKey(propertyId,personId,version)}`);
 if(!response.ok)throw new Error(`Private photo is unavailable (${response.status}).`);
 const bytes=new Uint8Array(await response.arrayBuffer());if(!bytes.byteLength||bytes.byteLength>STAFF_PHOTO_MAX_BYTES)throw new Error('Private photo response is invalid.');return bytes;
}
export async function removeStaffPhoto(propertyId:string,personId:string,version:string){
 if(STAFF_PHOTO_UPLOAD_ONLY)throw new Error('Private photo deletion is disabled during the upload-only pilot.');
 const response=await storageRequest(`object/${STAFF_PHOTO_BUCKET}`,{method:'DELETE',headers:{'content-type':'application/json'},body:JSON.stringify({prefixes:[staffPhotoObjectKey(propertyId,personId,version)]})});
 if(!response.ok&&response.status!==404)throw new Error(`Private photo cleanup failed (${response.status}).`);
}
/** Owner feature-readiness check: normal server credentials, one metadata GET, no object writes. */
export async function inspectStaffPhotoStorage(){
 const c=config(),url=new URL(c.url),project='ovpcjlrafcvqiholopfd';
 if(url.protocol!=='https:'||url.hostname!==`${project}.supabase.co`||url.port||url.pathname!=='/'||url.search||url.hash||url.username||url.password)throw new Error('Private staff photo project binding does not match the approved Production project.');
 const response=await storageRequest(`bucket/${STAFF_PHOTO_BUCKET}`,{method:'GET',redirect:'error'});
 if(!response.ok)throw new Error(`Private staff photo storage check failed (${response.status}).`);
 const row=await response.json() as Record<string,unknown>;
 if(row.id!==STAFF_PHOTO_BUCKET||row.name!==STAFF_PHOTO_BUCKET||row.public!==false||Number(row.file_size_limit)!==STAFF_PHOTO_MAX_BYTES||!Array.isArray(row.allowed_mime_types)||row.allowed_mime_types.length!==1||row.allowed_mime_types[0]!=='image/webp')throw new Error('Private staff photo bucket configuration does not match the approved pilot.');
 return {ok:true,project,bucket:STAFF_PHOTO_BUCKET,private:true,webpOnly:true,maximumBytes:STAFF_PHOTO_MAX_BYTES,authenticatedMetadataRead:true};
}
