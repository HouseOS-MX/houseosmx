import {withHumanAttribution} from '@/server/human-attribution-context';
import {cookies} from "next/headers";
import {readEvidence,storeEvidence,validEvidencePath} from "@/server/evidence-store";
import {sessionUser} from "@/server/house-store";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {authorizeEvidenceRead,authorizeEvidenceUpload,evidencePropertyAllowed,retainEvidenceGrant} from "@/server/evidence-authorization";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const COOKIE="houseos_session";
async function actor(){const store=await cookies();return sessionUser(store.get(COOKIE)?.value)}

async function postHandler(request:Request){
  const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});
  const profile=await resolvedAccessProfileForUser(user);if(!evidencePropertyAllowed(profile))return Response.json({ok:false,error:"Property access required."},{status:403});
  try{
    const form=await request.formData();const file=form.get("file");const date=String(form.get("date")||"");const workId=String(form.get("workId")||"");
    if(!(file instanceof File)||!date||!workId)return Response.json({ok:false,error:"file, date and workId are required."},{status:400});
    const grant=await authorizeEvidenceUpload(date,workId,user,profile);if(!grant)return Response.json({ok:false,error:"Evidence upload requires an authorized, assigned canonical Cleaning turnover. Closing evidence must use /api/front-desk/closing."},{status:403});
    const evidence=await storeEvidence({date,workId,name:file.name||"evidence",contentType:file.type||"application/octet-stream",bytes:await file.arrayBuffer(),uploadedBy:user.displayName});
    await retainEvidenceGrant(evidence.path!,grant);
    return Response.json({ok:true,evidence},{status:201,headers:{"cache-control":"no-store"}});
  }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Evidence upload failed."},{status:500,headers:{"cache-control":"no-store"}})}
}

export async function GET(request:Request){
  const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});
  const profile=await resolvedAccessProfileForUser(user);if(!evidencePropertyAllowed(profile))return Response.json({ok:false,error:"Property access required."},{status:403});
  const objectPath=new URL(request.url).searchParams.get("path")||"";if(!validEvidencePath(objectPath))return Response.json({ok:false,error:"Invalid evidence path."},{status:400});
  try{
    if(!await authorizeEvidenceRead(objectPath,user,profile))return Response.json({ok:false,error:"Evidence is not authorized for this user and canonical work."},{status:403,headers:{"cache-control":"no-store"}});
    const evidence=await readEvidence(objectPath);const filename=objectPath.split("/").pop()||"evidence";const body=evidence.bytes.buffer.slice(evidence.bytes.byteOffset,evidence.bytes.byteOffset+evidence.bytes.byteLength) as ArrayBuffer;
    return new Response(body,{status:200,headers:{"content-type":evidence.contentType,"content-disposition":`inline; filename*=UTF-8''${encodeURIComponent(filename)}`,"cache-control":"private, no-store"}});
  }catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Evidence unavailable."},{status:404,headers:{"cache-control":"no-store"}})}
}

export const POST=withHumanAttribution(postHandler);
