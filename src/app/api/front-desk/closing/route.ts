import {after} from 'next/server';
import {withHumanAttribution} from '@/server/human-attribution-context';
import {cloudbedsFailureResponse} from "@/server/cloudbeds-request";
import {cookies} from "next/headers";
import {permissionDenied,userHasPermissionResolved} from "@/server/access-control";
import {getFrontDeskClosingState,submitFrontDeskClosing} from "@/server/front-desk-closing";
import {runFrontDeskAutomation} from "@/server/front-desk-automation";
import {sessionUser} from "@/server/house-store";

export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
async function actor(){const store=await cookies();return sessionUser(store.get(COOKIE)?.value)}

export async function GET(){
 const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});
 if(!await userHasPermissionResolved(user,"FRONT_DESK_VIEW"))return permissionDenied("FRONT_DESK_VIEW");
 try{return Response.json({ok:true,...await getFrontDeskClosingState()},{headers:{"cache-control":"no-store"}})}catch(error){const unavailable=cloudbedsFailureResponse(error);if(unavailable)return unavailable;return Response.json({ok:false,error:error instanceof Error?error.message:"Closing source unavailable."},{status:502,headers:{"cache-control":"no-store"}})}
}

async function postHandler(request:Request){
 const user=await actor();if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401});
 if(!await userHasPermissionResolved(user,"FRONT_DESK_VIEW"))return permissionDenied("FRONT_DESK_VIEW");
 try{
  const form=await request.formData(),file=form.get("file"),terminalTotal=form.get("terminalTotal"),countedCash=form.get("countedCash");
  if(!(file instanceof File)||terminalTotal===null||countedCash===null)return Response.json({ok:false,error:"terminalTotal, countedCash and closing photo are required."},{status:400});
  const result=await submitFrontDeskClosing({terminalTotal,countedCash,file,actor:user.displayName,actorId:user.id,requestId:String(form.get("requestId")||"")||undefined,expectedDate:String(form.get("expectedDate")||"")||undefined});
  // The financial record, photo, audit and closing task already have receipts here.
  // An unrelated source read cannot invalidate the completed submission.
  const refresh=async()=>{try{const result=await runFrontDeskAutomation();if(!result.ok)console.warn('Closing follow-up refresh pending');}catch{console.warn('Closing follow-up refresh pending');}};
  let automation:{pending:true}|Awaited<ReturnType<typeof runFrontDeskAutomation>>|{ok:false};
  try{after(refresh);automation={pending:true}}catch{automation=await runFrontDeskAutomation().catch(()=>({ok:false as const}))}
  return Response.json({ok:true,...result,automation},{status:201,headers:{"cache-control":"no-store"}});
 }catch(error){const unavailable=cloudbedsFailureResponse(error);if(unavailable)return unavailable;const message=error instanceof Error?error.message:"Closing submission failed.";const status=/source truth is not LIVE|photo|valid non-negative|required|already used|operating day changed|Invalid closing request/i.test(message)?409:500;return Response.json({ok:false,error:message},{status,headers:{"cache-control":"no-store"}})}
}

export const POST=withHumanAttribution(postHandler);
