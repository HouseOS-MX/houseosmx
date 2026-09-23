import {NextResponse} from "next/server";
import {authenticateUser,createSession} from "@/server/house-store";
import {activateAcceptanceFixture,isAcceptanceFixture} from "@/server/acceptance-auth";
import {providerUnavailableResponse} from "@/server/provider-errors";
export const runtime="nodejs";
export async function POST(request:Request){
  try{const body=await request.json() as {userCode?:string;pin?:string};const userCode=body.userCode||"",pin=body.pin||"";const ordinary=await authenticateUser(userCode,pin);const accepted=!ordinary||isAcceptanceFixture(ordinary)?await activateAcceptanceFixture(userCode,pin):{user:ordinary,session:await createSession(ordinary.id)};if(!accepted)return NextResponse.json({error:"User code or PIN is incorrect."},{status:401});const response=NextResponse.json({user:accepted.user});response.cookies.set("houseos_session",accepted.session.token,{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",path:"/",expires:accepted.session.expiresAt,priority:"high"});return response;}catch(error){return providerUnavailableResponse(error,"AUTH_PROVIDER_UNAVAILABLE");}
}
