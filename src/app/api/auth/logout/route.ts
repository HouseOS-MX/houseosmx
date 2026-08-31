import {NextResponse} from "next/server";
import {destroySession} from "@/server/house-store";
export const runtime="nodejs";
export async function POST(request:Request){
  const cookie=request.headers.get("cookie")||"";const token=cookie.match(/(?:^|;\s*)houseos_session=([^;]+)/)?.[1];
  await destroySession(token);
  const response=NextResponse.json({ok:true});response.cookies.set("houseos_session","",{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",path:"/",maxAge:0,priority:"high"});return response;
}
