import {withHumanAttribution} from '@/server/human-attribution-context';
import {authorizeDataAccess} from '@/server/data-access';
import {addBathroomPhoto,readBathroomPhoto,BathroomFollowupError} from '@/server/bathroom-condition-followup';

export const runtime='nodejs';export const dynamic='force-dynamic';
const failure=(e:unknown)=>Response.json({ok:false,error:e instanceof Error?e.message:'Photo persistence could not be confirmed. Check the report before retrying.'},{status:e instanceof BathroomFollowupError?e.status:503,headers:{'cache-control':'no-store'}});
async function post(request:Request){
 const auth=await authorizeDataAccess(['HOUSEKEEPING_VIEW']);if('response'in auth)return auth.response;
 try{const form=await request.formData(),file=form.get('file');if(!(file instanceof File))throw new BathroomFollowupError('Choose a photo file.',400);
  const result=await addBathroomPhoto({requirementId:String(form.get('requirementId')||''),uploadId:String(form.get('uploadId')||''),file,profile:auth.profile,actor:{id:auth.user.id,name:auth.user.displayName}});
  return Response.json({ok:true,...result},{status:201,headers:{'cache-control':'no-store'}});
 }catch(e){return failure(e)}
}
export const POST=withHumanAttribution(post);
export async function GET(request:Request){
 const auth=await authorizeDataAccess(['HOUSEKEEPING_VIEW']);if('response'in auth)return auth.response;
 try{const q=new URL(request.url).searchParams,{photo,bytes}=await readBathroomPhoto(q.get('requirementId')||'',q.get('uploadId')||'',auth.profile);
  return new Response(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer,{headers:{'content-type':photo.contentType!,'content-disposition':`inline; filename*=UTF-8''${encodeURIComponent(photo.name)}`,'cache-control':'private, no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; sandbox"}});
 }catch(e){return failure(e)}
}
