import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";

export const runtime="nodejs";
export const dynamic="force-dynamic";

const COOKIE="houseos_session";
const FUNCTION_NAME="houseos-music-sense";

function functionUrl(){
 const base=(process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL||"").trim().replace(/\/$/,"");
 if(!base)throw new Error("Supabase URL is not configured.");
 return `${base}/functions/v1/${FUNCTION_NAME}`;
}

async function forward(request:Request,sessionToken:string){
 const contentType=request.headers.get("content-type")||"";
 const headers:Record<string,string>={"x-houseos-session":sessionToken};
 let body:BodyInit;
 if(contentType.includes("multipart/form-data")){
  body=await request.formData();
 }else if(contentType.includes("application/json")){
  headers["content-type"]="application/json";
  body=JSON.stringify(await request.json());
 }else{
  return Response.json({ok:false,error:"JSON or multipart form data required."},{status:400,headers:{"cache-control":"no-store"}});
 }
 const upstream=await fetch(functionUrl(),{method:"POST",headers,body,cache:"no-store"});
 const text=await upstream.text();
 return new Response(text,{status:upstream.status,headers:{"content-type":upstream.headers.get("content-type")||"application/json","cache-control":"no-store"}});
}

export async function POST(request:Request){
 const store=await cookies();
 const sessionToken=store.get(COOKIE)?.value;
 const user=await sessionUser(sessionToken);
 if(!user||!sessionToken)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});
 if(!await userHasPermissionResolved(user,"BAR_VIEW"))return permissionDenied("BAR_VIEW");
 try{return await forward(request,sessionToken)}catch(error){return Response.json({ok:false,error:error instanceof Error?error.message:"Music Sense unavailable."},{status:502,headers:{"cache-control":"no-store"}})}
}
