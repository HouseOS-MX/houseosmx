import {NextResponse} from "next/server";
import {authenticateUser,createSession} from "@/server/house-db";
export const runtime="nodejs";
export async function POST(request:Request){
  const body=await request.json() as {displayName?:string;pin?:string};
  const user=authenticateUser(body.displayName||"",body.pin||"");
  if(!user)return NextResponse.json({error:"Name or PIN is incorrect."},{status:401});
  const session=createSession(user.id);const response=NextResponse.json({user});
  response.cookies.set("houseos_session",session.token,{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",path:"/",expires:session.expiresAt});
  return response;
}
