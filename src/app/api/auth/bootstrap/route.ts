import {NextResponse} from "next/server";
import {listAllUsers,createSession,createUser} from "@/server/house-store";
export const runtime="nodejs";
export async function POST(request:Request){
  // Build-stage first-owner setup is never a public hosted provisioning path.
  if(process.env.VERCEL)return new NextResponse(null,{status:404});
  if((await listAllUsers()).length>0)return NextResponse.json({error:"House OS already has users."},{status:409});
  const body=await request.json() as {displayName?:string;pin?:string};
  try{
    // The first authenticated account is the build-stage master administrator.
    // Create it as Owner so server authorization and the owner UI agree.
    const user=await createUser(body.displayName||"","Owner",body.pin||"");
    const session=await createSession(user.id);const response=NextResponse.json({user});
    response.cookies.set("houseos_session",session.token,{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",path:"/",expires:session.expiresAt,priority:"high"});
    return response;
  }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Could not create owner administrator."},{status:400});}
}
