import {cookies,headers} from "next/headers";
import {hasPermission,hasPropertyAccess} from "@/config/access/permissions";
import {validatePhysicsNewDescriptors} from "@/domain/house-physics-materialization";
import {resolvedAccessProfileForUser} from "@/server/access-control";
import {sessionUser} from "@/server/house-store";
import {materializePhysicsLearningCandidate} from "@/server/house-physics-materialization";

const PROPERTY_ID=process.env.CLOUDBEDS_PROPERTY_ID||"8335835769864192",noStore={"cache-control":"no-store"};
export async function POST(request:Request){
 const requestHeaders=await headers(),origin=requestHeaders.get("origin");
 if(origin&&new URL(origin).host!==requestHeaders.get("host"))return Response.json({ok:false,error:"Cross-origin request denied."},{status:403,headers:noStore});
 const token=(await cookies()).get("houseos_session")?.value,user=await sessionUser(token);
 if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:noStore});
 const profile=await resolvedAccessProfileForUser(user);
 if(!profile||!hasPropertyAccess(profile,PROPERTY_ID)||!hasPermission(profile,"PHYSICS_GOVERN")||!hasPermission(profile,"PHYSICS_PROPOSE"))return Response.json({ok:false,error:"Property access, PHYSICS_GOVERN and PHYSICS_PROPOSE required."},{status:403,headers:noStore});
 try{
  const body=await request.json() as Record<string,unknown>;
  if(!body||typeof body!=="object"||Array.isArray(body)||Object.keys(body).some(key=>!["candidateId","newDescriptors"].includes(key)))throw new Error("Only candidateId and optional NEW descriptors are accepted.");
  if(typeof body.candidateId!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.candidateId))throw new Error("Canonical candidate UUID required.");
  const descriptors=body.newDescriptors===undefined?undefined:validatePhysicsNewDescriptors(body.newDescriptors);
  const data=await materializePhysicsLearningCandidate(PROPERTY_ID,body.candidateId,token,descriptors);
  return Response.json({ok:true,data},{status:201,headers:noStore});
 }catch(error){const message=error instanceof Error?error.message:"Physics materialization failed.";return Response.json({ok:false,error:message},{status:/already materialized|pending draft|stale|precondition|source changed/i.test(message)?409:400,headers:noStore})}
}
