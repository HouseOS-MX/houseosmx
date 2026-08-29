import {cookies} from "next/headers";
import {countUsers,listUsers,sessionUser} from "@/server/house-db";

export const runtime="nodejs";
const COOKIE="houseos_session";

export async function GET(){
  const store=await cookies();
  const user=sessionUser(store.get(COOKIE)?.value);
  return Response.json({authenticated:Boolean(user),user,needsBootstrap:countUsers()===0,users:user?listUsers():listUsers().map(({id,displayName,role})=>({id,displayName,role}))});
}
