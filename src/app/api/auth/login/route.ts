import {NextResponse} from "next/server";
import {authenticateUser,createSession} from "@/server/house-store";
import {providerUnavailableResponse} from "@/server/provider-errors";
import {SessionIssuanceError} from '@/server/session-token';
import {LOGIN_FAILURE,loginSource} from '@/server/login-protection';
export const runtime="nodejs";
const denied=()=>NextResponse.json({error:LOGIN_FAILURE},{status:401,headers:{'cache-control':'no-store'}});
export async function POST(request:Request){
 try{
  const body:unknown=await request.json().catch(()=>null);
  const input=body&&typeof body==='object'?body as Record<string,unknown>:{};
  const user=await authenticateUser(typeof input.userCode==='string'?input.userCode:'',typeof input.pin==='string'?input.pin:'',loginSource(request.headers));
  if(!user)return denied();
  const session=await createSession(user.id,user),response=NextResponse.json({user});
  response.cookies.set("houseos_session",session.token,{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",path:"/",expires:session.expiresAt,priority:"high"});
  return response;
 }catch(error){
  if(error instanceof SessionIssuanceError)return denied();
  return providerUnavailableResponse(error,"AUTH_PROVIDER_UNAVAILABLE");
 }
}
