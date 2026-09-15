import {NextResponse} from "next/server";
import {authenticateSession,consumeLoginAttempt} from "@/server/house-store";
import {loginSource} from "@/server/login-throttle";
import {isProviderUnavailableError,providerUnavailableResponse} from "@/server/provider-errors";
export const runtime="nodejs";
export async function POST(request:Request){
  let body:unknown;
  try{body=await request.json();}catch{return NextResponse.json({error:"Invalid login request."},{status:400});}
  if(!body||typeof body!=="object"||Array.isArray(body))return NextResponse.json({error:"Invalid login request."},{status:400});
  const {userCode,pin}=body as Record<string,unknown>;
  if(typeof userCode!=="string"||!/^\d{2}$/.test(userCode)||typeof pin!=="string"||!/^\d{4}$/.test(pin))return NextResponse.json({error:"User code or PIN is incorrect."},{status:401});
  try{
    // Reserve before account lookup/PIN work. Success never resets a concurrent attempt's budget.
    const budget=await consumeLoginAttempt(loginSource(request),userCode);
    if(!budget.allowed)return NextResponse.json({error:"Too many sign-in attempts from this connection. Wait before trying again."},{status:429,headers:{"retry-after":String(budget.retryAfterSeconds),"cache-control":"no-store"}});
    const authenticated=await authenticateSession(userCode,pin);if(!authenticated)return NextResponse.json({error:"User code or PIN is incorrect."},{status:401});const {user,session}=authenticated;const response=NextResponse.json({user});response.cookies.set("houseos_session",session.token,{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",path:"/",expires:session.expiresAt,priority:"high"});return response;
  }catch(error){
    if(isProviderUnavailableError(error))return providerUnavailableResponse(error,"AUTH_PROVIDER_UNAVAILABLE");
    return NextResponse.json({ok:false,code:"AUTH_PROVIDER_UNAVAILABLE",error:"Sign-in protection is unavailable. Access was not granted. Try again later."},{status:503,headers:{"cache-control":"no-store","retry-after":"10"}});
  }
}
