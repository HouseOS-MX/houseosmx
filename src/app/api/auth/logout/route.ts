import {NextResponse} from "next/server";
import {destroySession} from "@/server/house-db";
export const runtime="nodejs";
export async function POST(request:Request){
  const cookie=request.headers.get("cookie")||"";const token=cookie.match(/(?:^|;\s*)houseos_session=([^;]+)/)?.[1];
  destroySession(token);
  const response=NextResponse.json({ok:true});response.cookies.set("houseos_session","",{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",path:"/",maxAge:0});return response;
}
