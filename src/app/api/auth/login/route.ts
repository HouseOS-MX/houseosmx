import {ownerSettings,mailReady} from '@/server/owner-email';
import {after,NextResponse} from "next/server";
import {authenticateOwnerEmail,requestOwnerLink,setOwnerPassword,authenticateUser,createSession} from "@/server/house-store";
import {providerUnavailableResponse} from "@/server/provider-errors";
import {SessionIssuanceError} from '@/server/session-token';
import {LOGIN_FAILURE,loginSource} from '@/server/login-protection';
export const runtime="nodejs";
const denied=()=>NextResponse.json({error:LOGIN_FAILURE},{status:401,headers:{'cache-control':'no-store'}});
export async function POST(request:Request){
 try{
  const body:unknown=await request.json().catch(()=>null);
  const input=body&&typeof body==='object'?body as Record<string,unknown>:{};
  const emailMode=input.method==='email';
  const email=typeof input.email==='string'&&input.email.length<=254?input.email:'';
  const password=typeof input.password==='string'?input.password:'';
  if(emailMode){
   if(!ownerSettings()||request.headers.get('content-type')?.split(';')[0]!=='application/json'
     ||request.headers.get('origin')!==new URL(request.url).origin)return denied();
   if(input.action==='link'){
    if(!mailReady())return denied();
    after(async()=>{try{await requestOwnerLink(email);}catch{console.error('Owner password email unavailable.');}});
    return NextResponse.json({accepted:true},{status:202,headers:{'cache-control':'no-store'}});
   }
   if(input.action==='set'){
    const token=typeof input.token==='string'?input.token:'';
    const ok=token.length===78&&await setOwnerPassword(token,password);
    return NextResponse.json(ok?{saved:true}:{error:'Check the password or request a new link. This link may have expired or been used.'},{status:ok?200:400,headers:{'cache-control':'no-store'}});
   }
   if(input.action!=='login')return denied();
  }
  const user=emailMode?await authenticateOwnerEmail(email,password,loginSource(request.headers)):await authenticateUser(typeof input.userCode==='string'?input.userCode:'',typeof input.pin==='string'?input.pin:'',loginSource(request.headers));
  if(!user&&emailMode)return NextResponse.json({error:'Check your email and password or wait before trying again.'},{status:401,headers:{'cache-control':'no-store'}});
  if(!user)return denied();
  const session=await createSession(user.id,user),response=NextResponse.json({user});
  response.cookies.set("houseos_session",session.token,{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",path:"/",expires:session.expiresAt,priority:"high"});
  return response;
 }catch(error){
  if(error instanceof SessionIssuanceError)return denied();
  return providerUnavailableResponse(error,"AUTH_PROVIDER_UNAVAILABLE");
 }
}
