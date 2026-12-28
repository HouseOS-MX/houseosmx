import {sessionScope} from '@/server/session-scope';
import {NextResponse} from "next/server";
import {destroySession} from "@/server/house-store";
export const runtime="nodejs";
export async function POST(request:Request){
  const cookie=request.headers.get("cookie")||"";const token=cookie.match(/(?:^|;\s*)houseos_session=([^;]+)/)?.[1];
  // An old sleeping tab must never destroy the new login in a different tab.
  const expected=request.headers.get('X-HouseOS-Idle-Scope');
  if(expected&&(!token||sessionScope(token)!==expected))return NextResponse.json({ok:true,sessionChanged:true});
  await destroySession(token);
  const response=NextResponse.json({ok:true});response.cookies.set("houseos_session","",{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",path:"/",maxAge:0,priority:"high"});return response;
}
