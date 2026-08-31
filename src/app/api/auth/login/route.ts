import {NextResponse} from "next/server";
import {authenticateUser,createSession} from "@/server/house-store";
export const runtime="nodejs";
export async function POST(request:Request){
  const body=await request.json() as {userCode?:string;pin?:string};
  const user=await authenticateUser(body.userCode||"",body.pin||"");
  if(!user)return NextResponse.json({error:"User code or PIN is incorrect."},{status:401});
  const session=await createSession(user.id);const response=NextResponse.json({user});
  response.cookies.set("houseos_session",session.token,{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",path:"/",expires:session.expiresAt,priority:"high"});
  return response;
}
