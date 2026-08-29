import {NextResponse} from "next/server";
import {countUsers,createSession,createUser} from "@/server/house-db";
export const runtime="nodejs";
export async function POST(request:Request){
  if(countUsers()>0)return NextResponse.json({error:"House OS already has users."},{status:409});
  const body=await request.json() as {displayName?:string;pin?:string};
  try{
    const user=createUser(body.displayName||"","General Manager",body.pin||"");
    const session=createSession(user.id);const response=NextResponse.json({user});
    response.cookies.set("houseos_session",session.token,{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",path:"/",expires:session.expiresAt});
    return response;
  }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Could not create manager."},{status:400});}
}
