import {inspectStaffPhotoStorage} from '@/server/staff-photo-storage';
import {privatePhotoHeaders,requireStaffPhotoOwner,staffAccess,staffError} from '@/server/staff-identity-access';
export const runtime='nodejs';export const dynamic='force-dynamic';
export async function GET(){try{
 const access=await staffAccess();requireStaffPhotoOwner(access);
 return Response.json(await inspectStaffPhotoStorage(),{headers:privatePhotoHeaders});
}catch(error){return staffError(error);}}
