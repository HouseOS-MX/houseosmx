import {cloudbedsFailureResponse} from "@/server/cloudbeds-request";
import {cookies} from "next/headers";
import {sessionUser} from "@/server/house-store";
import {runFrontDeskAutomation} from "@/server/front-desk-automation";
export const runtime="nodejs";export const dynamic="force-dynamic";const COOKIE="houseos_session";
export async function POST(){const store=await cookies();const user=await sessionUser(store.get(COOKIE)?.value);if(!user)return Response.json({ok:false,error:"Authentication required."},{status:401,headers:{"cache-control":"no-store"}});try{return Response.json(await runFrontDeskAutomation(),{status:200,headers:{"cache-control":"no-store"}})}catch(error){const unavailable=cloudbedsFailureResponse(error);if(unavailable)return unavailable;return Response.json({ok:false,error:error instanceof Error?error.message:"Front Desk automation failed."},{status:502,headers:{"cache-control":"no-store"}})}}
