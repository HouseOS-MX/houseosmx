import {NextResponse} from "next/server";
import {authenticateSession} from "@/server/user-command-store";
import {consumeLoginAttempt} from "@/server/login-throttle";
export const runtime="nodejs";
export async function POST(request:Request){
 const body=await request.json().catch(()=>null);
 if(!body||typeof body.userCode!=="string"||typeof body.pin!=="string"||!/^\d{2}$/.test(body.userCode)||!/^\d{4}$/.test(body.pin))return NextResponse.json({error:"A two-digit user code and four-digit PIN are required."},{status:400});
 try{
  const budget=await consumeLoginAttempt(body.userCode);
  if(!budget.allowed)return NextResponse.json({error:"Too many login attempts. Retry after the indicated interval."},{status:429,headers:{"retry-after":String(budget.retryAfter),"cache-control":"no-store"}});
  const authenticated=await authenticateSession(body.userCode,body.pin);
  if(!authenticated)return NextResponse.json({error:"User code or PIN is incorrect."},{status:401,headers:{"cache-control":"no-store"}});
  const {user,session}=authenticated;const response=NextResponse.json({user},{headers:{"cache-control":"no-store"}});
  response.cookies.set("houseos_session",session.token,{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",path:"/",expires:session.expiresAt,priority:"high"});
  return response;
 }catch{return NextResponse.json({error:"Authentication is temporarily unavailable."},{status:503,headers:{"cache-control":"no-store"}});}
}
