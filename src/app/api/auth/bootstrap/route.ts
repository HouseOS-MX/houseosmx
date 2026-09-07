import {NextResponse} from "next/server";
import {listAllUsers} from "@/server/house-store";
import {administerUser} from "@/server/user-administration-command";
import {authenticateSession} from "@/server/user-command-store";
export const runtime="nodejs";
export async function POST(request:Request){
  if((await listAllUsers()).length>0)return NextResponse.json({error:"House OS already has users."},{status:409});
  if(process.env.NODE_ENV==="production"&&(process.env.HOUSEOS_E2E!=="1"||Boolean(process.env.VERCEL))){
    const expected=process.env.HOUSEOS_BOOTSTRAP_TOKEN;
    if(!expected||request.headers.get("x-houseos-bootstrap-token")!==expected)return NextResponse.json({error:"Initial administrator setup requires the deployment bootstrap token."},{status:403});
  }
  const body=await request.json().catch(()=>({})) as {displayName?:string;pin?:string};
  try{
    // The first authenticated account is the build-stage master administrator.
    // Create it as Owner so server authorization and the owner UI agree.
    const {user}=await administerUser("BOOTSTRAP",null,{displayName:body.displayName,pin:body.pin});
    const authenticated=await authenticateSession(user.userCode,body.pin||"");if(!authenticated)throw new Error("Administrator was created but login must be retried.");
    const {session}=authenticated;const response=NextResponse.json({user});
    response.cookies.set("houseos_session",session.token,{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",path:"/",expires:session.expiresAt,priority:"high"});
    return response;
  }catch(error){return NextResponse.json({error:error instanceof Error?error.message:"Could not create owner administrator."},{status:400});}
}
